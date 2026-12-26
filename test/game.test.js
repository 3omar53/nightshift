import test from 'node:test';
import assert from 'node:assert/strict';
import { createRace, simulate, snapshot } from '../race.js';
import { LAPS, LENGTH, GATES, gap, pointAt, LANES } from '../public/js/track.js';
import { drive, contact, botInput, STEP, EDGE, THROTTLE, BRAKE, RIGHT, LEFT, DRIFT, COLORS } from '../public/js/physics.js';
import { fire, collect, hit, tickPowers, tickProjectiles, TYPES } from '../public/js/powers.js';

function setup(count=2,bots=false) {
  const r=createRace(Array.from({length:count},(_,i)=>({name:'Pilot '+i,id:'P'+i,bot:false,color:COLORS[i]})),bots);
  r.time=r.tick=0;
  for (let i=0;i<r.cars.length;i++) Object.assign(r.cars[i],{s:35*i,x:0});
  return r;
}
function run(r,seconds) {
  for(let i=0;i<Math.round(seconds/STEP);i++) simulate(r);
}
function arm(r,type,back=false) {
  r.cars[0].items[0]=type;
  assert.equal(fire(r,r.cars[0],back),true);
}
test('track wraps continuously and supports signed distances at the line',()=>{
  assert.ok(LENGTH>2000);
  const a=pointAt(-.001),b=pointAt(.001);
  assert.ok(Math.hypot(a.x-b.x,a.z-b.z)<.0021);
  assert.ok(Math.abs(gap(1,LENGTH-2)-3)<1e-5);
  assert.equal(Math.round(gap(LENGTH-2,1)),-3);
  for (let s=0;s<LENGTH;s+=7) {
    const p=pointAt(s),q=pointAt(s,7);
    assert.ok(Math.abs(Math.hypot(p.x-q.x,p.z-q.z)-7)<1e-5);
  }
});
test('countdown gates throttle, and acceleration, drift release, brakes and walls work',()=>{
  const r=createRace([{name:'Dev',color:COLORS[0]}],false),c=r.cars[0];
  c.input=THROTTLE;
  const s=c.s;
  run(r,3);assert.equal(c.s,s);
  run(r,2);assert.ok(c.v>28);
  c.input=THROTTLE|RIGHT|DRIFT;run(r,.55);
  assert.ok(c.drifting && c.slip>.23 && c.charge>.36);
  c.input=THROTTLE;run(r,.1);
  assert.ok(c.driftBoost>0 && !c.drifting);
  for (let i=0;i<140;i++) drive(c,THROTTLE|RIGHT);
  assert.ok(c.wall>0 && c.x<=EDGE);
  for (let i=0;i<250;i++) drive(c,BRAKE|LEFT);
  assert.ok(c.v<0);
});
test('contact separates drivers, also across the circuit seam',()=>{
  const r=setup(),[a,b]=r.cars;
  Object.assign(a,{s:LENGTH-.3,x:.4});
  Object.assign(b,{s:.2,x:-.4});
  contact(a,b);
  assert.ok(a.x-b.x>=2.18 && a.lateral>0 && b.lateral<0);
});
test('opening pick is per driver, other rows are shared and respawn, three slots are enforced',()=>{
  const r=setup(),[a,b]=r.cars;
  assert.deepEqual(new Set(r.pickups.map(p=>p.type)),new Set(TYPES));
  function take(car,index) {
    const pick=r.pickups[index];
    car.s=pick.s;car.x=pick.x;collect(r,car);
  }
  take(a,1);take(a,2);take(b,1);
  assert.equal(a.items.filter(Boolean).length,1);assert.equal(a.items[0],b.items[0]);
  take(a,LANES.length);take(b,LANES.length);
  assert.equal(b.items[1],null);
  r.time+=2.5;take(b,LANES.length);assert.ok(b.items[1]);
  take(a,LANES.length*2);const full=a.items.slice();take(a,LANES.length*3);
  assert.deepEqual(a.items,full);
  a.slot=2;assert.ok(fire(r,a));assert.equal(a.slot,0);assert.equal(a.items[2],null);
  assert.ok(!fire(r,a),'prevents a double fire on the same tick');
});
for (const back of [false,true]) {
  test('shunt lock warns and homes '+(back?'backward':'forward'),()=>{
    const r=setup(),[a,b]=r.cars;
    b.s=(back?-1:1)*34;b.x=4.7;
    a.v=b.v=28;
    arm(r,'shunt',back);
    assert.ok(r.events.some(e=>e.kind==='lock' && e.car===1));
    assert.ok(snapshot(r).shots[0][5]===1);
    run(r,1.3);assert.equal(b.hp,60);
    assert.ok(!r.pool.some(p=>p.active));
  });
  test('bolt fires exactly three darts '+(back?'backward':'forward'),()=>{
    const r=setup(),b=r.cars[1];
    b.s=back?-23:23;
    arm(r,'bolt',back);
    let largest=0;
    for (let i=0;i<50;i++) {
      tickPowers(r,r.cars[0],STEP);r.time+=STEP;
      largest=Math.max(largest,r.pool.filter(p=>p.active).length);
    }
    assert.equal(largest,3);
    for (let i=0;i<50;i++) tickProjectiles(r,STEP);
    assert.equal(b.hp,52);
  });
}
test('nitro accelerates past maximum and expires',()=>{
  const r=setup(1),c=r.cars[0];c.v=70;c.input=THROTTLE;
  arm(r,'nitro');run(r,1.25);
  assert.ok(c.v>95 && c.boost>0);
  run(r,3.5);assert.equal(c.boost,0);assert.ok(c.v<=74.01);
});
test('mine arms behind its driver, triggers once and recycles the same object',()=>{
  const r=setup(),[a,b]=r.cars;
  a.s=75;b.s=72;
  arm(r,'mine');const mine=r.pool[0];
  assert.ok(mine.s<a.s);
  for(let i=0;i<14;i++) tickProjectiles(r,STEP);
  assert.equal(b.hp,100);
  for(let i=0;i<12;i++) tickProjectiles(r,STEP);
  assert.equal(b.hp,64);assert.equal(a.hp,100);
  a.cd=0;arm(r,'mine');assert.equal(mine,r.pool[0]);assert.ok(mine.active);
});
test('shield blocks damage, expires, and repair never overfills health',()=>{
  const r=setup(),[a,b]=r.cars;
  arm(r,'shield');hit(r,a,b,'barge',28,-1);
  assert.equal(a.hp,100);assert.ok(r.events.some(e=>e.kind==='block'));
  run(r,5.2);hit(r,a,b,'shunt',40,1);assert.equal(a.hp,60);
  run(r,.5);arm(r,'repair');assert.equal(a.hp,100);
});
test('barge has a radial limit, knocks sideways, and wreck leads to protected respawn',()=>{
  const r=setup(3),[a,b,c]=r.cars;
  b.s=6;b.x=4;b.v=42;
  arm(r,'barge');
  assert.ok(b.lateral>30 && b.v<42 && b.spin>0);
  assert.equal(b.hp,72);assert.equal(c.hp,100);
  hit(r,b,a,'mine',36,-1);hit(r,b,a,'shunt',40,-1);
  assert.equal(b.hp,0);assert.ok(b.wreck>0);assert.equal(a.kills,1);
  run(r,1.8);assert.ok(b.invincible>0 && b.wreck===0 && b.hp===100 && b.v>0);
  hit(r,b,a,'barge',28,1);assert.equal(b.hp,100);
});
test('reversing over a checkpoint cannot multiply credit',()=>{
  const r=setup(1),c=r.cars[0];c.s=LENGTH/GATES-.1;c.v=21;
  run(r,.1);assert.equal(c.checkpoint,1);
  c.v=-4;run(r,.5);c.v=18;run(r,.5);
  assert.equal(c.checkpoint,1);
});
test('eight-car three-lap race completes in order with correct timing and AI combat',()=>{
  const r=setup(1,true);
  const player=r.cars[0];
  for (let i=0;i<240*60 && !r.done;i++) {
    player.input=botInput(player,r)|THROTTLE;
    if (i%55===0) fire(r,player);
    simulate(r);
  }
  assert.ok(r.done);
  assert.equal(r.cars.length,8);
  for(let i=0;i<8;i++) {
    const c=r.order[i];
    assert.equal(c.checkpoint,GATES*LAPS);
    assert.equal(c.rank,i+1);
    assert.ok(c.finish>0 && c.best>0 && c.best<=c.lastLap);
    if (i) assert.ok(c.finish>=r.order[i-1].finish);
  }
  assert.ok(r.events.some(e=>e.kind==='wreck'));
  assert.equal(r.events.filter(e=>e.kind==='lap').length,16);
  assert.equal(r.events.filter(e=>e.kind==='gate').length,72);
  assert.equal(r.events.filter(e=>e.kind==='finish').length,8);
});
