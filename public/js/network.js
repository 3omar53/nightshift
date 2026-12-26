import { drive, STEP, EDGE, makeCar, THROTTLE, BRAKE, LEFT, RIGHT, DRIFT } from './physics.js';
import { clamp, bendAt } from './track.js';

const bindings={KeyW:THROTTLE,ArrowUp:THROTTLE,KeyS:BRAKE,ArrowDown:BRAKE,
  KeyA:LEFT,ArrowLeft:LEFT,KeyD:RIGHT,ArrowRight:RIGHT,Space:DRIFT};
const actions={ShiftLeft:'fire',ShiftRight:'fire',Enter:'fire',NumpadEnter:'fire',KeyQ:'prev',KeyE:'next',KeyX:'back'};

export class Network {
  constructor() {
    this.socket=window.io({timeout:10000});
    this.hostServer=null;
    this.ping=0; this.bits=0; this.down=new Set();
    this.active=false;
    this.socket.on('connect',()=>this.measure());
    this.socket.on('state',packet=>this.receive(packet));
    setInterval(()=>this.measure(),3500);
    setInterval(()=>{
      if (!this.active) return;
      if (this.hostServer?.active) this.hostServer.input(this.socket.id,this.bits);
      else if (this.socket.connected) this.socket.volatile.emit('input',this.bits);
    },40);
  }
  measure() {
    if (!this.socket.connected) return;
    const start=performance.now();
    this.socket.timeout(3000).emit('latency',err=>{
      if (!err) {
        this.ping=Math.round(performance.now()-start);
        this.onPing?.(this.ping);
      }
    });
  }
  start(roster,packet) {
    this.cars=roster.map(makeCar);
    this.index=roster.findIndex(p=>p.id===this.socket.id);
    this.local=this.cars[this.index];
    this.time=packet.t;this.remainder=0;this.poseTime=packet.t;this.paused=false;
    this.buffer=[];this.correctS=0;this.correctX=0;this.correctV=0;
    this.active=true;
    this.receive(packet,true);
  }
  stop() {
    this.release();
    this.active=false;
    this.buffer=null;
  }
  key(code,pressed) {
    if (!this.active) return;
    if (actions[code]) {
      if (pressed) {
        if (this.hostServer?.active) this.hostServer.action(this.socket.id,actions[code]);
        else if (this.socket.connected) this.socket.emit('action',actions[code]);
      }
      return true;
    }
    if (!bindings[code]) return false;
    if (pressed) this.down.add(code);else this.down.delete(code);
    let bits=0;
    for (const key of this.down) bits|=bindings[key];
    if (this.bits!==bits) {
      if (this.hostServer?.active) this.hostServer.input(this.socket.id,bits);
      else if (this.socket.connected) this.socket.emit('input',bits);
    }
    this.bits=bits;
    return true;
  }
  release() {
    this.down.clear();this.bits=0;
    if (!this.active) return;
    if (this.hostServer?.active) this.hostServer.input(this.socket.id,0);
    else if (this.socket.connected) this.socket.emit('input',0);
  }

  // Predict the local pose at arrival, then blend small corrections over the next
  // network interval. Damage, laps, inventory and hits are always authoritative.
  receive(packet,initial=false) {
    if (!this.active) return;
    this.received=performance.now();
    this.latest=packet;
    this.buffer.push(packet);
    if (this.buffer.length>12) this.buffer.shift();
    for (let i=0; i<this.cars.length; i++) {
      const c=this.cars[i],state=packet.cars[i];
      if (initial) {Object.assign(c,state);continue;}
      const s=c.s,x=c.x,v=c.v,slip=c.slip,steer=c.steer,lateral=c.lateral;
      const snap=state.wreck || state.finish || state.disconnected || c.wreck || Math.abs(s-state.s)>24;
      Object.assign(c,state);
      if (snap) {
        if (i===this.index) this.correctS=this.correctX=this.correctV=0;
        continue;
      }
      if (i===this.index) {
        const lead=clamp(this.poseTime-packet.t,-.18,.16);
        const steps=Math.round(lead/STEP);
        if (packet.t>0) for (let j=0;j<steps;j++) drive(c,this.bits);
        // This state can arrive between animation frames. Match the predicted
        // car's simulation timestamp before applying the correction.
        this.correctS=c.s-s+c.v*Math.min(0,lead);
        this.correctX=c.x-x+c.lateral*Math.min(0,lead);
        this.correctV=c.v-v;
        c.s=s;c.x=x;
        if (!state.stun && !state.wall && packet.t>0) {
          c.v=v;
          c.lateral=lateral*.74+c.lateral*.26;
          c.slip=slip;c.steer=steer;
        } else this.correctV=0;
      } else {
        c.s=s;c.x=x;c.slip=slip;
      }
    }
    this.time=packet.t+Math.min(.15,this.ping/2000);
  }
  update(dt) {
    if (this.paused) return;
    const latest=this.latest;
    const elapsed=Math.min(.22,(performance.now()-this.received)/1000);
    this.time=latest.t+Math.min(.15,this.ping/2000)+elapsed;
    const local=this.local;
    if (this.time>0 && !local.finish && elapsed<.22) {
      this.remainder=Math.min(this.remainder+dt,.18);
      while(this.remainder>=STEP) {
        drive(local,this.bits);
        this.remainder-=STEP;
      }
      const mix=1-Math.exp(-dt*18);
      local.s+=this.correctS*mix;
      local.x=clamp(local.x+this.correctX*mix,-EDGE,EDGE);
      // Reconciliation can arrive just as the predicted car reaches a limit.
      local.v=clamp(local.v+this.correctV*mix,-15,105);
      this.correctS*=1-mix;this.correctX*=1-mix;this.correctV*=1-mix;
    }
    this.poseTime=this.time-this.remainder;
    // Interpolate remote cars 80ms behind the stream, using the same spline as
    // the server. This also avoids discontinuities across the start/finish line.
    const renderTime=latest.t+elapsed-.08;
    const buffer=this.buffer;
    while(buffer.length>2 && buffer[1].t<renderTime) buffer.shift();
    const a=buffer[0],b=buffer[1]||a;
    const alpha=clamp((renderTime-a.t)/Math.max(.001,b.t-a.t),0,1);
    // Advance the interpolated pose a bounded distance toward the local
    // clock. At racing speeds 80ms of uncorrected delay is a whole car length.
    const ahead=clamp(this.time-(a.t+(b.t-a.t)*alpha),0,.18);
    for (let i=0;i<this.cars.length;i++) {
      if (i===this.index) continue;
      const c=this.cars[i],start=a.cars[i],end=b.cars[i];
      if(c.wreck || c.finish || c.disconnected) continue;
      const v=start.v+(end.v-start.v)*alpha;
      const x=start.x+(end.x-start.x)*alpha;
      const s=start.s+(end.s-start.s)*alpha;
      c.s=s+v*ahead/(1-clamp(bendAt(s+4)*x,-.16,.16));
      c.x=clamp(x+(start.lateral+(end.lateral-start.lateral)*alpha)*ahead,-EDGE,EDGE);
      c.slip=start.slip+(end.slip-start.slip)*alpha;
    }
  }
  get locked() {
    const shots=this.latest.shots;
    for (let i=0;i<shots.length;i++) if (shots[i][5]===this.index) return true;
    return false;
  }
}
