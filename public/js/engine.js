// The browser predicts with the same compiled C++ program as the server.
// Scratch views stay alive for the lifetime of the fixed WebAssembly memory.
const url=new URL('../wasm/racer.wasm',import.meta.url);
const bytes=url.protocol==='file:' ? await (await import('node:fs/promises')).readFile(url)
  : await (await fetch(url)).arrayBuffer();
const module=await WebAssembly.instantiate(bytes,{math:Math});
export const engine=module.instance.exports;
export const length=engine.initTrack();
const memory=engine.memory.buffer;
export const frame=new Float64Array(memory,engine.frameBuffer(),7);
const fields=['s','x','v','lateral','steer','slip','charge','drifting','driftBoost','boost','spin','stun','wall',
  'wreck','finish','disconnected','invincible','hp','shield','botTarget','index','checkpoint','lapStart','lastLap','best'];
const stride=engine.carStride();
if (stride!==fields.length) throw Error('Engine ABI mismatch. Rebuild the C++ core.');
const data=new Float64Array(memory,engine.buffer(),stride*8);
const shot=new Float64Array(memory,engine.shotBuffer(),8);
export const rig=new Float64Array(memory,engine.cameraBuffer(),12);

export function storeCar(c,i=0) {
  const j=i*stride;
  data[j]=c.s;data[j+1]=c.x;data[j+2]=c.v;data[j+3]=c.lateral;
  data[j+4]=c.steer;data[j+5]=c.slip;data[j+6]=c.charge;data[j+7]=+c.drifting;
  data[j+8]=c.driftBoost;data[j+9]=c.boost;data[j+10]=c.spin;data[j+11]=c.stun;
  data[j+12]=c.wall;data[j+13]=c.wreck;data[j+14]=c.finish;data[j+15]=+c.disconnected;
  data[j+16]=c.invincible;data[j+17]=c.hp;data[j+18]=c.shield;data[j+19]=c.botTarget;
  data[j+20]=c.index;data[j+21]=c.checkpoint;data[j+22]=c.lapStart;data[j+23]=c.lastLap;data[j+24]=c.best;
}
export function readCar(c,i=0) {
  const j=i*stride;
  c.s=data[j];c.x=data[j+1];c.v=data[j+2];c.lateral=data[j+3];
  c.steer=data[j+4];c.slip=data[j+5];c.charge=data[j+6];c.drifting=!!data[j+7];
  c.driftBoost=data[j+8];c.boost=data[j+9];c.spin=data[j+10];c.stun=data[j+11];
  c.wall=data[j+12];c.wreck=data[j+13];c.finish=data[j+14];c.disconnected=!!data[j+15];
  c.invincible=data[j+16];c.hp=data[j+17];c.shield=data[j+18];c.botTarget=data[j+19];
  c.checkpoint=data[j+21];c.lapStart=data[j+22];c.lastLap=data[j+23];c.best=data[j+24];
}
export function storeGrid(cars) {
  for(let i=0;i<cars.length;i++) storeCar(cars[i],i);
}
export function advanceShot(p,type,n,dt) {
  shot[0]=p.s;shot[1]=p.x;shot[2]=p.dir;shot[3]=p.v;shot[4]=p.angle;
  shot[5]=p.age;shot[6]=p.ttl;shot[7]=p.target;
  const result=engine.advanceShot(type,p.owner,n,dt);
  p.s=shot[0];p.x=shot[1];p.v=shot[3];p.angle=shot[4];p.age=shot[5];p.target=shot[7];
  return result;
}
