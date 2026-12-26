import { once } from 'node:events';
import test from 'node:test';
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import { createGameServer } from '../server.js';
import { HostServer } from '../public/js/host-server.js';
import { COLORS, THROTTLE } from '../public/js/physics.js';
import { LENGTH, LAPS, GATES } from '../public/js/track.js';

function until(socket,name,predicate=()=>true,timeout=3500) {
  return new Promise((resolve,reject)=>{
    const stop=setTimeout(()=>{socket.off(name,check);reject(Error('Timed out waiting for '+name));},timeout);
    function check(payload) {
      if (!predicate(payload)) return;
      clearTimeout(stop);
      socket.off(name,check);
      resolve(payload);
    }
    socket.on(name,check);
  });
}
function attachHost(socket) {
  let lastStart=null,lastResults=null;
  const host=new HostServer({
    onStart(payload) {
      lastStart=payload;
      socket.emit('host-race-started',payload);
    },
    onState(state) {
      socket.volatile.emit('host-state',state);
    },
    onEvents(events) {
      socket.emit('host-events',events);
    },
    onResults(state) {
      lastResults=state;
      socket.emit('host-results',state);
    }
  });
  socket.on('host-start',payload=>host.start(payload));
  socket.on('client-input',({id,bits})=>host.input(id,bits));
  socket.on('client-action',({id,key})=>host.action(id,key));
  socket.on('client-leave',({id})=>host.disconnect(id));
  socket.on('disconnect',()=>host.stop());
  return {
    host,
    get lastStart() { return lastStart; },
    get lastResults() { return lastResults; }
  };
}
async function fixture(t) {
  const game=createGameServer(),clients=[],hosts=[];
  game.http.listen(0,'127.0.0.1');
  await once(game.http,'listening');
  const base='http://127.0.0.1:'+game.http.address().port;
  t.after(async()=>{for(const h of hosts)h.host.stop();for(const c of clients)c.disconnect();await game.close();});
  async function connect(transports=['websocket']) {
    const socket=io(base,{transports,forceNew:true,reconnection:false});
    clients.push(socket);
    await until(socket,'connect');return socket;
  }
  function withHost(socket) {
    const h=attachHost(socket);
    hosts.push(h);
    return h;
  }
  async function enter(c,mode='create',code,name='Driver') {
    const lobby=until(c,'room',room=>room.players.some(p=>p.id===c.id));
    c.emit('enter',{mode,code,name,color:COLORS[0]});
    return lobby;
  }
  return {base,game,connect,withHost,enter};
}
test('Express serves the game, local Three modules, host-server code and font without a CDN',async t=>{
  const {base}=await fixture(t);
  for(const path of ['/','/health','/socket.io/socket.io.js','/three/build/three.module.js',
    '/three/addons/postprocessing/UnrealBloomPass.js','/js/main.js','/js/audio.js','/js/race.js','/js/host-server.js',
    '/fonts/barlow/barlow-latin-700-normal.woff2','/assets/midnight.png','/wasm/racer.wasm','/credits']) {
    const res=await fetch(base+path);
    assert.equal(res.status,200,path);
    assert.ok((await res.arrayBuffer()).byteLength>0);
  }
  assert.equal((await fetch(base+'/server.js')).status,404);
});
test('rooms accept four letters, reject unknown or full codes, and transfer host on disconnect',async t=>{
  const {game,connect,enter}=await fixture(t);
  const a=await connect(),b=await connect(['polling','websocket']);
  const {code}=await enter(a);
  assert.match(code,/^[A-Z]{4}$/);
  b.emit('enter',{mode:'join',code:'xxxxxx'});
  assert.match(await until(b,'notice'),/not found/i);
  const joined=await enter(b,'join',code.toLowerCase(),'<b> Guest!');
  assert.equal(joined.players[1].name,'b Guest');
  for(let i=0;i<6;i++) await enter(await connect(),'join',code);
  const extra=await connect();extra.emit('enter',{mode:'join',code});
  assert.match(await until(extra,'notice'),/full/i);
  const host=until(b,'room',r=>r.host===b.id);
  a.disconnect();assert.equal((await host).players.length,7);
  assert.equal(game.rooms.get(code).host,b.id);
});
test('room creator runs authoritative race server, receives guest inputs, and broadcasts state/events/results',async t=>{
  const {game,connect,withHost,enter}=await fixture(t);
  const a=await connect(),b=await connect(),extra=await connect();
  const hostA=withHost(a);
  const {code}=await enter(a);
  await enter(b,'join',code);
  const room=game.rooms.get(code);
  b.emit('bots',false);b.emit('start');
  b.emit('profile',{name:'Nova',color:COLORS[4]});
  const profile=await until(a,'room',r=>r.players[1]?.name==='Nova');
  assert.equal(profile.players[1].color,COLORS[4]);assert.equal(profile.bots,true);
  assert.equal(room.stage,'lobby');
  a.emit('start');assert.match(await until(a,'notice'),/waiting/i);
  a.emit('bots',false);await until(b,'room',r=>!r.bots);
  b.emit('ready',true);await until(a,'room',r=>r.players[1].ready);
  a.emit('start');await Promise.all([until(b,'load'),until(a,'load')]);
  a.emit('loaded');
  extra.emit('enter',{mode:'join',code});assert.match(await until(extra,'notice'),/progress/i);
  assert.equal(room.stage,'loading');
  const guestStart=until(b,'start');
  b.emit('loaded');
  const two=await guestStart;
  assert.deepEqual(hostA.lastStart,two);assert.equal(two.roster.length,2);
  assert.equal(two.state.t,-3);
  // Host applies own input locally; guest sends input over relay to host.
  hostA.host.input(a.id,THROTTLE);
  b.emit('input',THROTTLE);
  const r=hostA.host.race;
  r.tick=-6;
  const snapshots=[];
  b.on('state',packet=>snapshots.push(packet));
  const moving=await until(b,'state',p=>p.t>.5);
  assert.ok(moving.cars[0].v>0 && moving.cars[1].v>0);
  assert.ok(snapshots.length>=9);
  const last=snapshots.at(-1),prev=snapshots.at(-2);
  assert.ok(Math.abs(last.t-prev.t-.05)<.001);
  r.cars[0].items=['shield','bolt','shunt'];
  hostA.host.action(a.id,'prev');
  await until(b,'state',p=>p.cars[0].slot===2);
  hostA.host.action(a.id,'next');hostA.host.action(a.id,'fire');
  const fired=await until(b,'events',ev=>ev.some(e=>e.kind==='fire'));
  assert.ok(fired.some(e=>e.power==='shield'));
  assert.ok((await until(b,'state',p=>p.cars[0].shield>0)).cars[0].items[0]===null);
  r.cars[0].s=200;r.cars[1].s=226;r.cars[0].x=r.cars[1].x=0;
  r.cars[0].cd=0;r.cars[0].slot=2;
  hostA.host.action(a.id,'fire');
  await until(b,'events',ev=>ev.some(e=>e.kind==='lock' && e.car===1));
  const hit=await until(b,'events',ev=>ev.some(e=>e.kind==='hit' && e.car===1));
  assert.ok(hit.some(e=>e.other===0));
  await until(b,'state',p=>p.cars[1].hp===60);
  for(const c of r.cars) Object.assign(c,{s:LENGTH*LAPS-.03,checkpoint:LAPS*GATES-1,v:30});
  const second=await until(b,'results');
  assert.deepEqual(hostA.lastResults,second);
  assert.ok(second.cars.every(c=>c.finish>0));
  a.emit('again');const lobby=await until(b,'room');
  assert.equal(lobby.code,code);assert.ok(lobby.players.every(p=>!p.ready));
  a.emit('leave');await until(b,'room',r=>r.host===b.id);
  b.emit('leave');await new Promise(resolve=>b.emit('latency',resolve));
  assert.equal(game.rooms.size,0);
});
test('quick race runs on creator client with local pause and replay',async t=>{
  const {game,connect,withHost}=await fixture(t);
  const a=await connect(),b=await connect();
  const hostA=withHost(a);
  a.emit('enter',{mode:'quick',color:COLORS[6]});
  await until(a,'load');
  const hostStartP=until(a,'host-start');
  a.emit('loaded');
  await hostStartP;
  const first=hostA.lastStart;
  assert.equal(first.roster.length,8);
  assert.equal(first.roster[0].color,COLORS[6]);
  assert.equal(first.roster.filter(p=>p.bot).length,7);
  const room=game.rooms.values().next().value;
  b.emit('enter',{mode:'join',code:room.code});
  assert.match(await until(b,'notice'),/not found/i);
  hostA.host.pause(true);
  assert.equal(hostA.host.paused,true);
  const tick=hostA.host.race.tick;
  await new Promise(resolve=>setTimeout(resolve,100));
  assert.equal(hostA.host.race.tick,tick);
  hostA.host.pause(false);
  await new Promise(resolve=>setTimeout(resolve,80));
  assert.ok(hostA.host.race.tick>tick);
  hostA.host.race.tick=2;hostA.host.race.endAt=.05;
  await new Promise(resolve=>setTimeout(resolve,80));
  assert.ok(hostA.lastResults);
  a.emit('again');await until(a,'load');
  const hostStart2=until(a,'host-start');
  a.emit('loaded');await hostStart2;
  assert.equal(hostA.lastStart.state.t,-3);
  assert.equal(hostA.lastStart.state.cars[0].hp,100);
});
