// Generated in the browser. Long-lived motor, wind and tyre voices use
// smoothed AudioParams, and each one-shot disconnects itself on completion.
export class Synth {
  constructor(settings) {this.settings=settings;this.ctx=null;this.lastLock=0;}
  unlock() {
    if (this.ctx) {
      if (this.ctx.state==='suspended') this.ctx.resume().catch(()=>{});
      return;
    }
    if (!window.AudioContext) return;
    const ctx=this.ctx=new AudioContext();
    this.master=ctx.createGain();
    const limiter=ctx.createDynamicsCompressor();
    limiter.threshold.value=-12; limiter.ratio.value=6;
    this.master.connect(limiter).connect(ctx.destination);
    this.noise=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate);
    const data=this.noise.getChannelData(0);
    for (let i=0;i<data.length;i++) data[i]=Math.random()*2-1;
    this.motor=this.voice('sawtooth',57,280,1.6);
    this.motor2=this.voice('triangle',115,900,.7);
    this.rumble=this.voice('noise',1,140,2);
    this.wind=this.voice('noise',1,820,.8);
    this.tires=this.voice('noise',1,1950,8);
    this.skid=this.voice('sine',908,2000,.2);
    this.hum=this.voice('sine',175,330,.5);
    this.updateVolume();
  }
  voice(type,freq,cutoff,q) {
    const ctx=this.ctx, noise=type==='noise';
    const src=noise?ctx.createBufferSource():ctx.createOscillator();
    if (noise) {src.buffer=this.noise;src.loop=true;}
    else {src.type=type;src.frequency.value=freq;}
    const filter=ctx.createBiquadFilter(),gain=ctx.createGain();
    filter.type=noise?'bandpass':'lowpass';
    filter.frequency.value=cutoff;filter.Q.value=q;
    gain.gain.value=0;
    src.connect(filter).connect(gain).connect(this.master);src.start();
    return {src,filter,gain:gain.gain};
  }
  updateVolume() {
    if (this.ctx) this.master.gain.setTargetAtTime(this.settings.mute || document.hidden ? 0:this.settings.volume/100,this.ctx.currentTime,.025);
  }
  tone(from,to,length,amount=.15,type='sine',delay=0) {
    const ctx=this.ctx;
    if (!ctx || this.settings.mute) return;
    const time=ctx.currentTime+delay, gain=ctx.createGain(),osc=ctx.createOscillator();
    osc.type=type;
    osc.frequency.setValueAtTime(from,time);
    osc.frequency.exponentialRampToValueAtTime(to,time+length);
    gain.gain.setValueAtTime(0,time);
    gain.gain.linearRampToValueAtTime(amount,time+.008);
    gain.gain.exponentialRampToValueAtTime(.0001,time+length);
    osc.connect(gain).connect(this.master);
    osc.start(time);osc.stop(time+length+.01);
    osc.onended=()=>{osc.disconnect();gain.disconnect();};
  }
  sweep(from,to,length,amount,delay=0) {
    const ctx=this.ctx;
    if (!ctx || this.settings.mute) return;
    const time=ctx.currentTime+delay,src=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();
    src.buffer=this.noise;src.loop=true;
    filter.type='bandpass';filter.Q.value=.9;
    filter.frequency.setValueAtTime(from,time);filter.frequency.exponentialRampToValueAtTime(to,time+length);
    gain.gain.setValueAtTime(0,time);gain.gain.linearRampToValueAtTime(amount,time+.03);
    gain.gain.exponentialRampToValueAtTime(.0001,time+length);
    src.connect(filter).connect(gain).connect(this.master);src.start(time);src.stop(time+length);
    src.onended=()=>{src.disconnect();filter.disconnect();gain.disconnect();};
  }
  click() {this.tone(450,760,.08,.065,'triangle');}
  countdown(n) {this.tone(n?520:1010,n?520:1240,n?.19:.64,.25,'triangle');}
  update(car,locked) {
    if (!this.ctx) return;
    const t=this.ctx.currentTime;
    const active=car && !car.finish && !car.wreck && !car.disconnected;
    const v=active?Math.abs(car.v):0;
    const speed=v/80, rev=42+v*1.4+(v%18)*2.6+Math.sin(t*38)*.7;
    this.motor.src.frequency.setTargetAtTime(rev,t,.08);
    this.motor2.src.frequency.setTargetAtTime(rev*2.008,t,.1);
    this.motor.filter.frequency.setTargetAtTime(150+speed*540,t,.07);
    this.motor.gain.setTargetAtTime(active?.048+speed*.042:0,t,.06);
    this.motor2.gain.setTargetAtTime(active?.032+speed*.011:0,t,.06);
    this.rumble.gain.setTargetAtTime(active?.21+speed*.12:0,t,.06);
    this.wind.gain.setTargetAtTime(speed*speed*.13,t,.14);
    const drift=active&&car.drifting;
    this.tires.gain.setTargetAtTime(drift?.57:0,t,.055);
    this.skid.src.frequency.setTargetAtTime(780+speed*220+Math.sin(t*40)*35,t,.02);
    this.skid.gain.setTargetAtTime(drift?.028:0,t,.055);
    this.hum.gain.setTargetAtTime(active&&car.shield?.08:0,t,.06);
    this.hum.src.frequency.setTargetAtTime(166+Math.sin(t*17)*9,t,.03);
    if (locked && t>this.lastLock+.26) {
      this.tone(1120,990,.12,.16,'square');
      this.lastLock=t;
    }
  }
  event(kind,type) {
    if (kind==='pickup') {
      this.tone(700,1050,.16,.17);this.tone(1180,1490,.22,.12,'sine',.06);
    } else if (kind==='hit' || kind==='wreck' || kind==='wall') {
      const size=kind==='wreck'?1.5:kind==='wall'?.28:.65;
      this.sweep(1300,46,size,1.2);
      this.tone(135,30,size,.65,'triangle');
      if (kind==='wreck') this.sweep(240,55,1.7,1.7,.12);
    } else if (kind==='fire') {
      switch(type) {
        case 'nitro':this.sweep(1700,100,1.75,.95);this.tone(100,450,.64,.19,'triangle');break;
        case 'shunt':this.tone(780,78,.58,.21,'sawtooth');this.sweep(600,2500,.48,.45);break;
        case 'bolt':for(let i=0;i<3;i++) this.tone(1300,78,.22,.18,'triangle',i*.12);break;
        case 'shield':this.tone(120,700,.64,.21);this.tone(174,868,.73,.13);break;
        case 'barge':this.tone(129,26,.86,.68,'triangle');this.sweep(200,1000,.57,.77);break;
        case 'mine':this.tone(650,120,.22,.15,'square');break;
        case 'repair':this.chord();break;
      }
    } else if (kind==='lap' || kind==='respawn' || kind==='finish') this.chord();
    else if (kind==='block') this.tone(1030,190,.3,.23);
    else if (kind==='drift') this.sweep(1000,160,.49,.49);
  }
  chord() {
    [523,659,784,1047].forEach((freq,i)=>this.tone(freq,freq*1.02,.4,.18,'triangle',i*.1));
  }
}
