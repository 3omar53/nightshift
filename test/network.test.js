import test from 'node:test';
import assert from 'node:assert/strict';
import { Network } from '../public/js/network.js';
import { createRace, snapshot } from '../race.js';
import { engine } from '../public/js/engine.js';
import { THROTTLE, STEP } from '../public/js/physics.js';
import { LENGTH } from '../public/js/track.js';

const roster=[{id:'local',name:'Orbit'},{id:'remote',name:'Jules'}];

function connection(rtt) {
  // Exercise the real prediction/interpolation code without a DOM or socket.
  const net=Object.assign(Object.create(Network.prototype),{
    socket:{id:'local'},ping:rtt,bits:THROTTLE
  });
  const r=createRace(roster,false);
  r.time=1;
  for (const car of r.cars) Object.assign(car,{x:0,v:70,s:LENGTH-9});
  net.start(roster,snapshot(r));
  return {net,r};
}

test('120 ms round trip with irregular 20 Hz packets keeps remote pose continuous across a lap',()=>{
  const {net,r}=connection(120);
  let previous=net.cars[1].s;
  for (let i=1;i<=8;i++) {
    // Drop one update to force interpolation over a 100 ms window.
    if(i===5) continue;
    r.time=1+i*.05;
    r.cars[1].s=LENGTH-9+i*3.5;
    r.cars[1].slip=.04*i;
    net.receive(snapshot(r));
    net.received=performance.now()-(i%2?11:21);
    net.update(STEP);
    const remote=net.cars[1];
    assert.ok(remote.s>previous && remote.s-previous<11);
    assert.ok(Math.abs(remote.s-(LENGTH-9+70*(net.time-1)))<.01);
    assert.ok(remote.slip>=0 && remote.slip<r.cars[1].slip);
    previous=remote.s;
  }
  assert.ok(net.cars[1].s>LENGTH);
  assert.ok(net.buffer.length<=4);
});

test('local prediction moves immediately, eases corrections and respects authoritative wrecks',()=>{
  const {net,r}=connection(90);
  const car=net.local,start=car.s;
  net.update(STEP);
  assert.ok(car.s>start+1);
  r.time=1.05;
  r.cars[0].s=start+4;
  const predicted=car.s;
  net.receive(snapshot(r));
  assert.equal(car.s,predicted);
  assert.ok(net.correctS>0);
  const residual=net.correctS;
  net.update(STEP);
  assert.ok(net.correctS<residual);
  Object.assign(r.cars[0],{s:start+7,wreck:1.65,v:0,hp:0});
  net.receive(snapshot(r));
  assert.equal(net.correctS,0);
  const wreck=car.s;
  net.update(STEP);
  assert.equal(car.s,wreck);
  assert.equal(car.hp,0);
});

test('C++ particle pool compacts dead entries and integrates survivors in place',()=>{
  const n=engine.particleCapacity();
  const pool=new Float32Array(engine.memory.buffer,engine.particlePool(),12*n);
  pool.fill(0);
  pool[10*n]=.001;pool[10*n+1]=1;
  pool[3]=4;pool[3*n+3]=5;pool[11*n+1]=10;
  assert.equal(engine.stepParticles(2,.1),1);
  assert.equal(pool[0],4.5);
  assert.equal(pool[3*n+1],-1);
  assert.equal(engine.stepParticles(1,1),0);
  assert.equal(engine.stepParticles(n+1,.1),0);
});

test('C++ wheel spray respects speed, quality and fixed particle limits',async()=>{
  const {storeCar}=await import('../public/js/engine.js');
  const {net}=connection(0);
  const c=net.local;
  c.v=0;storeCar(c);
  assert.equal(engine.spray(0,100,STEP,1),0);
  c.v=90;storeCar(c);
  assert.equal(engine.spray(0,100,STEP,0),0);
  assert.ok(engine.spray(0,100,STEP,1)>0);
  assert.equal(engine.spray(99,100,.04,1),100);
  const max=engine.particleCapacity();
  assert.equal(engine.spray(max-1,max+500,.04,1),max);
});

test('delayed corrections stay within speed and barrier limits during Nitro',()=>{
  const {net}=connection(150);
  Object.assign(net.local,{boost:2,v:105,x:9.4});
  net.correctV=14;net.correctX=2;
  net.update(STEP);
  assert.equal(net.local.v,105);
  assert.ok(net.local.x<=9.45);
});
