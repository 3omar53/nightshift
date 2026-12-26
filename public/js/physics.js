import { engine, storeCar, readCar, storeGrid } from './engine.js';
import { HALF_WIDTH, gap, rowDistance, nearestRow, ROWS, LANES } from './track.js';

export const STEP = 1/60;
export const EDGE = HALF_WIDTH - 1.55;
export const THROTTLE=1, BRAKE=2, LEFT=4, RIGHT=8, DRIFT=16;
export const COLORS = ['#e9f2ff','#daff30','#ff4263','#ff982f','#1ff4db','#39a0ff','#a772ff','#ff55cf'];
export const BOT_NAMES = ['KAI','NOVA','RIFT','ECHO','ONYX','JIRO','ZETA','VEX'];

export function makeCar(profile, index) {
  return {
    ...profile,index,s:-5-7*Math.floor(index/2)-(index%2)*2,
    x:(index%2 ? 1:-1)*3.2, v:0, lateral:0, steer:0, slip:0,
    charge:0, drifting:false, driftBoost:0, boost:0, spin:0, stun:0,
    wall:0, shield:0, invincible:0, wreck:0, hp:100, input:0,
    items:[null,null,null], startPick:false, slot:0, cd:0, volley:0, volleyAt:0, volleyDir:1,
    checkpoint:0, lapStart:0, lastLap:0, best:0, finish:0, rank:index+1, kills:0,
    botTarget:0, think:0, fireAt:0, disconnected:false
  };
}

export function drive(c,key,dt=STEP) {
  storeCar(c);
  engine.drive(key,dt);
  readCar(c);
}
export function contact(a,b) {
  if (Math.abs(a.x-b.x)>2.2 || Math.abs(gap(a.s,b.s))>4.6) return;
  storeCar(a);storeCar(b,1);
  if (engine.contact()) {readCar(a);readCar(b,1);}
}
export function botInput(c,r) {
  if (r.time<.16+c.index*.076) return 0;
  if (r.time>=c.think) {
    c.think=r.time+.16;
    let row=nearestRow(c.s);
    if (gap(rowDistance(row),c.s)<-3) row=(row+1)%ROWS;
    let mask=0;
    for (let lane=0;lane<LANES.length;lane++) if(r.pickups[row*LANES.length+lane].ready<=r.time) mask|=1<<lane;
    storeGrid(r.cars);
    engine.chooseLane(c.index,r.cars.length,row,mask);
    readCar(c,c.index);
  } else storeCar(c,c.index);
  return engine.botInput(c.index,r.order[0].s);
}
