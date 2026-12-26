import { engine, storeCar, readCar, storeGrid, advanceShot } from './engine.js';
import { gap, LANES, ROWS, rowDistance, nearestRow, clamp } from './track.js';

// Shared by the pickup textures, inventory, field guide and simulation.
export const POWERS = {
  shunt:{label:'Shunt',color:'#ff386b',icon:'<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5"/><path d="M12 1v5M12 18v5M1 12h5M18 12h5"/>',help:'Locks an energy orb onto the nearest rival in the firing direction. Deal 40 damage.'},
  nitro:{label:'Nitro',color:'#22ccff',icon:'<path d="M3 12l9-8 9 8M3 20l9-8 9 8" stroke-width="3.5"/>',help:'Surge to 378 km/h for 2.6 seconds. Use it on a straight or coming out of a turn.'},
  bolt:{label:'Bolt',color:'#ffdc38',icon:'<path d="M14 1L3.5 14h7L9 23 21 9.5h-8z" fill="currentColor" stroke-width="1"/>',help:'Fire three straight energy darts. Each hit deals 16 damage. Aim down a straight.'},
  mine:{label:'Mine',color:'#ff8532',icon:'<path d="M12 2l10 18H2zM12 8v5m0 3v.4"/>',help:'Drop a trap behind you. It arms after a moment and deals 36 damage to a nearby rival.'},
  shield:{label:'Shield',color:'#936bff',icon:'<path d="M12 2L3.5 5.5V11c0 5 4 9 8.5 11 4.5-2 8.5-6 8.5-11V5.5zM8 12l3 3 5-6"/>',help:'Surround your car with a protective dome. Absorb all attacks for 5 seconds.'},
  barge:{label:'Barge',color:'#ff56e9',icon:'<circle cx="12" cy="12" r="3"/><path d="M7 7a7 7 0 000 10m10-10a7 7 0 010 10M4 4a11 11 0 000 16M20 4a11 11 0 010 16"/>',help:'Send out a shockwave. Push rivals within 17 metres sideways and deal 28 damage.'},
  repair:{label:'Repair',color:'#37ffab',icon:'<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z" fill="currentColor" stroke-width="1"/>',help:'Restore 55 health instantly, up to full. A wreck costs time and clears your inventory.'}
};
export const TYPES=Object.keys(POWERS);
export const svgIcon=type=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+POWERS[type].icon+'</svg>';
export function makePickups() {
  return Array.from({length:ROWS*LANES.length},(_,i)=>{
    const row=Math.floor(i/LANES.length), lane=i%LANES.length;
    const type=row===0?['shield','shunt','nitro','mine'][lane]:TYPES[(row*4+lane*2+4)%7];
    return {s:rowDistance(row),x:LANES[lane],type,ready:0};
  });
}
export function makePool() {
  return Array.from({length:128},(_,id)=>({id,active:false,owner:0,target:-1,type:'',s:0,x:0,dir:1,v:0,angle:0,age:0,ttl:0}));
}
function advanceSlot(c) {
  if (!c.items[c.slot]) {
    const first=c.items.findIndex(Boolean);
    c.slot=first<0 ? 0 : first;
  }
}
export function collect(r,c) {
  const empty=c.items.indexOf(null);
  if (empty===-1 || c.wreck || c.finish || c.v<0) return;
  const first=nearestRow(c.s)*LANES.length;
  // The opening row grants a single pick to each driver as the grid spreads.
  // From the next row onward racers compete for shared, respawning items.
  const opening=first===0 && c.s<rowDistance(1);
  if (opening && c.startPick) return;
  for (let i=first;i<first+LANES.length;i++) {
    const pick=r.pickups[i];
    if (pick.ready>r.time || Math.abs(gap(pick.s,c.s))>2.4 || Math.abs(pick.x-c.x)>(opening?2.685:2.54)) continue;
    if (opening) c.startPick=true;
    else pick.ready=r.time+2.25;
    c.items[empty]=pick.type;
    advanceSlot(c);
    r.emit('pickup',c.index,pick.type,i);
    return;
  }
}
export function hit(r,c,attacker,type,amount,side) {
  storeCar(c);
  const result=engine.impact(TYPES.indexOf(type),amount,side);
  if (result===0) return;
  if (result===1) {r.emit('block',c.index,type,attacker.index);return;}
  readCar(c);
  if (result===3) {
    c.volley=0;c.items.fill(null);c.slot=0;attacker.kills++;
  }
  r.emit(result===3?'wreck':'hit',c.index,type,attacker.index);
}
function lock(r,c,dir) {
  storeGrid(r.cars);
  return engine.lockTarget(c.index,dir,r.cars.length);
}
function launch(r,c,type,dir) {
  const p=r.pool.find(available);
  if (!p) return;
  p.active=true; p.owner=c.index; p.type=type; p.dir=dir;
  p.target=type==='shunt'?lock(r,c,dir):-1;
  p.angle=type==='bolt'?clamp(c.slip,-.27,.27):0;
  p.v=type==='mine'?0:type==='bolt'?176:dir===1?122:88;
  p.s=c.s+dir*2.8; p.x=c.x;
  p.age=0; p.ttl=type==='mine'?29:type==='bolt'?1.55:5;
  if (p.target!==-1) r.emit('lock',p.target,type,c.index);
}
const available=p=>!p.active;
export function fire(r,c,back=false) {
  if (r.time<0 || c.wreck || c.finish || c.disconnected || c.cd>0 || c.stun>0) return false;
  const type=c.items[c.slot];
  if (!type) return false;
  const dir=back?-1:1;
  switch(type) {
    case 'shunt': launch(r,c,type,dir); break;
    case 'bolt':
      launch(r,c,type,dir); c.volley=2; c.volleyAt=r.time+.12; c.volleyDir=dir;
      break;
    case 'mine': launch(r,c,type,-1); break;
    case 'nitro':
    case 'shield':
    case 'repair':
      storeCar(c);engine.activate(TYPES.indexOf(type));readCar(c);
      break;
    case 'barge': {
      storeGrid(r.cars);
      const targets=engine.bargeTargets(c.index,r.cars.length);
      for (let i=0;i<r.cars.length;i++) {
        if (!(targets&(1<<i))) continue;
        const other=r.cars[i];
        hit(r,other,c,type,28,Math.sign(other.x-c.x)||1);
      }
      break;
    }
  }
  c.cd=.37; c.items[c.slot]=null; advanceSlot(c);
  r.emit('fire',c.index,type,dir);
  return true;
}

export function tickPowers(r,c,dt) {
  c.cd=Math.max(0,c.cd-dt);
  if (c.invincible || c.shield || c.wreck) {
    storeCar(c);
    const status=engine.updateProtection(dt);
    readCar(c);
    if (status===2) r.emit('respawn',c.index,'repair');
    if (status) return;
  }
  if (c.volley && r.time>=c.volleyAt) {
    launch(r,c,'bolt',c.volleyDir); c.volley--; c.volleyAt+=.12;
  }
  if (c.bot && r.time>=c.fireAt && c.items[c.slot]) {
    const type=c.items[c.slot], front=lock(r,c,1), rear=lock(r,c,-1);
    const close=front>=0 && gap(r.cars[front].s,c.s)<17 || rear>=0 && gap(c.s,r.cars[rear].s)<17;
    if (type==='repair' && c.hp>80 || type==='barge' && !close || type==='shunt' && front<0 && rear<0) {
      const next=c.items.findIndex((item,i)=>item&&i!==c.slot);
      if (next!==-1) c.slot=next;
      else if (type!=='repair' && type!=='barge') fire(r,c);
      c.fireAt=r.time+.6;
    } else {
      fire(r,c,front<0 && rear>=0);
      c.fireAt=r.time+1.25+(c.index%4)*.39;
    }
  }
}
export function tickProjectiles(r,dt) {
  for (let i=0; i<r.pool.length; i++) {
    const p=r.pool[i];
    if (!p.active) continue;
    storeGrid(r.cars);
    const result=advanceShot(p,TYPES.indexOf(p.type),r.cars.length,dt);
    if (result===-1) continue;
    p.active=false;
    if (result<0) continue;
    const victim=r.cars[result];
    hit(r,victim,r.cars[p.owner],p.type,p.type==='mine'?36:p.type==='bolt'?16:40,Math.sign(victim.x-p.x)||1);
  }
}
