import { engine, storeCar, readCar } from './public/js/engine.js';
import { STEP, makeCar, botInput, drive, contact, BOT_NAMES, COLORS } from './public/js/physics.js';
import { makePickups, makePool, collect, tickPowers, tickProjectiles } from './public/js/powers.js';

export function createRace(profiles,bots) {
  const cars=profiles.map(makeCar);
  if (bots) while (cars.length<8) {
    const i=cars.length;
    const color=COLORS.find(hex=>!cars.some(c=>c.color===hex)) || COLORS[i];
    cars.push(makeCar({id:'cpu'+i,name:BOT_NAMES[i-1],color,bot:true},i));
  }
  return {
    time:-3, tick:-180, cars, order:cars.slice(), pool:makePool(), pickups:makePickups(), endAt:420, done:false,
    events:[], emit(kind,car,power,other) { this.events.push({kind,car,power,other}); }
  };
}

function checkpoint(r,c) {
  storeCar(c);
  const result=engine.checkpoint(r.time);
  if (!result) return;
  readCar(c);
  if (result===1) r.emit('gate',c.index,'',c.checkpoint);
  if (result===2) r.emit('lap',c.index,'',c.lastLap);
  if (result===3) {
    r.endAt=Math.min(r.endAt,r.time+50);
    r.emit('finish',c.index);
  }
}
function compare(a,b) {
  if (a.finish && b.finish) return a.finish-b.finish || a.index-b.index;
  if (a.finish || b.finish) return a.finish?-1:1;
  if (a.disconnected!==b.disconnected) return a.disconnected?1:-1;
  return b.s-a.s;
}
export function simulate(r) {
  if (r.done) return;
  r.time=++r.tick*STEP;
  if (r.time<=0) return;
  let humansDone=true,allDone=true;
  for (let i=0;i<r.cars.length;i++) {
    const c=r.cars[i];
    if (c.disconnected || c.finish) continue;
    allDone=false;
    if (!c.bot) humansDone=false;
    tickPowers(r,c,STEP);
    if (c.bot) c.input=botInput(c,r);
    drive(c,c.input);
    if (c.wreck) continue;
    collect(r,c);
    checkpoint(r,c);
    for (let j=0;j<i;j++) contact(c,r.cars[j]);
  }
  tickProjectiles(r,STEP);
  r.order.sort(compare);
  for (let i=0;i<r.order.length;i++) r.order[i].rank=i+1;
  // After the last human finishes, the server accelerates the rest of
  // the AI race so the results show real times for the whole field.
  r.coasting=humansDone;
  r.done=allDone || r.time>=r.endAt;
}

const round=n=>Math.round(n*1000)/1000;
function serialize(c) {
  return {s:round(c.s),x:round(c.x),v:round(c.v),lateral:round(c.lateral),steer:round(c.steer),
    slip:round(c.slip),charge:round(c.charge),drifting:c.drifting,driftBoost:round(c.driftBoost),
    boost:round(c.boost),spin:round(c.spin),stun:round(c.stun),wall:round(c.wall),
    shield:round(c.shield),invincible:round(c.invincible),wreck:round(c.wreck),
    hp:c.hp,startPick:c.startPick,items:c.items,slot:c.slot,checkpoint:c.checkpoint,lapStart:round(c.lapStart),
    lastLap:round(c.lastLap),best:round(c.best),finish:round(c.finish),rank:c.rank,kills:c.kills,
    disconnected:c.disconnected,input:c.input};
}
export function snapshot(r) {
  const shots=[];
  for (const p of r.pool) if (p.active) shots.push([p.id,p.type,round(p.s),round(p.x),p.dir,p.target,round(p.age),p.owner]);
  return {t:round(r.time),end:round(r.endAt),cars:r.cars.map(serialize),shots,
    ready:r.pickups.map(p=>p.ready>r.time?round(p.ready):0)};
}
