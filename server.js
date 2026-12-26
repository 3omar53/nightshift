import express from 'express';
import { createServer } from 'node:http';
import { randomInt } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { Server } from 'socket.io';
import { createRace, simulate, snapshot } from './race.js';
import { STEP, COLORS } from './public/js/physics.js';
import { fire } from './public/js/powers.js';

const root=fileURLToPath(new URL('.',import.meta.url));
const dir=path=>resolve(root,path);
const letters='ABCDEFGHJKLMNPQRSTUVWXYZ';
const stages={lobby:'lobby',loading:'loading',race:'race',results:'results'};
function cleanName(value,fallback) {
  if (typeof value!=='string') return fallback;
  return value.replace(/[^\p{L}\p{N} ._-]/gu,'').trim().slice(0,14) || fallback;
}

export function createGameServer() {
  const app=express();
  app.disable('x-powered-by');
  const http=createServer(app);
  const io=new Server(http,{maxHttpBufferSize:8192,perMessageDeflate:false});
  const rooms=new Map();
  app.get('/health',(_,res)=>res.json({ok:true}));
  app.get('/credits',(_,res)=>res.type('text/plain').sendFile(dir('CREDITS.md')));
  app.use('/three/build',express.static(dir('node_modules/three/build')));
  app.use('/three/addons',express.static(dir('node_modules/three/examples/jsm')));
  for (const family of ['barlow','orbitron','kanit']) {
    app.use('/fonts/'+family,express.static(dir('node_modules/@fontsource/'+family+'/files')));
  }
  app.use(express.static(dir('public')));

  function lobby(room) {
    const players=Array.from(room.players.values());
    io.to(room.code).emit('room',{code:room.code,host:room.host,bots:room.bots,players,quick:room.quick});
  }
  function reset(room) {
    room.stage=stages.lobby;
    room.race=null;
    for (const p of room.players.values()) {p.ready=false;p.loaded=false;}
    lobby(room);
  }
  function load(room) {
    room.stage=stages.loading;
    room.loadBy=performance.now()+90000;
    for (const p of room.players.values()) p.loaded=false;
    io.to(room.code).emit('load');
  }
  function begin(room) {
    if (room.stage!==stages.loading || !Array.from(room.players.values()).every(p=>p.loaded)) return;
    const profiles=Array.from(room.players.values(),({id,name,color})=>({id,name,color,bot:false}));
    const r=room.race=createRace(profiles,room.bots);
    if (room.bots) {
      // Start the human drivers at the back of the pack for a rolling field of targets.
      for (const c of r.cars) {
        const grid=(c.index+r.cars.length-profiles.length)%r.cars.length;
        c.s=-5-7*Math.floor(grid/2)-(grid%2)*2;
        c.x=(grid%2?1:-1)*3.2; c.rank=grid+1;
      }
    }
    room.stage=stages.race;
    room.paused=false;
    room.next=performance.now()+STEP*1000;
    io.to(room.code).emit('start',{
      roster:r.cars.map(({id,name,color,bot})=>({id,name,color,bot})),
      state:snapshot(r)
    });
  }
  function leave(socket) {
    const room=rooms.get(socket.data.code);
    if (!room) return;
    socket.leave(room.code);
    socket.data.code=null;
    room.players.delete(socket.id);
    if (!room.players.size) { rooms.delete(room.code);return; }
    if (room.host===socket.id) room.host=room.players.keys().next().value;
    if (room.race) {
      const car=room.race.cars.find(c=>c.id===socket.id);
      if (car) {car.disconnected=true;car.input=0;}
    }
    if (room.stage===stages.lobby) lobby(room);
    else {
      io.to(room.code).emit('host',room.host);
      if (room.stage===stages.loading) begin(room);
    }
  }
  io.on('connection',socket=>{
    const getRoom=()=>rooms.get(socket.data.code);
    const reject=message=>socket.emit('notice',message);
    socket.on('latency',ack=>{ if (typeof ack==='function') ack(); });
    socket.on('enter',data=>{
      if (!data || getRoom()) return;
      const quick=data.mode==='quick';
      const joining=data.mode==='join';
      let room;
      if (joining) {
        const code=String(data.code).trim().toUpperCase();
        room=rooms.get(code);
        if (!room || room.quick) return reject('Room not found. Check the four letters and try again.');
        if (room.stage!==stages.lobby) return reject('This race is already in progress.');
        if (room.players.size>=8) return reject('This room is full.');
      } else {
        if (rooms.size>=500) return reject('Server full. Please try again later.');
        let code;
        do {code=Array.from({length:4},()=>letters[randomInt(letters.length)]).join('');} while (rooms.has(code));
        room={code,host:socket.id,players:new Map(),stage:stages.lobby,bots:true,race:null,quick};
        rooms.set(code,room);
      }
      const i=room.players.size;
      const player={id:socket.id,name:cleanName(data.name,quick?'You':'Driver '+(i+1)),
        color:COLORS.includes(data.color)?data.color:COLORS[i],ready:false,loaded:false};
      room.players.set(socket.id,player);
      socket.data.code=room.code;
      socket.join(room.code);
      lobby(room);
      if (quick) load(room);
    });
    socket.on('profile',profile=>{
      const room=getRoom();
      if (!room || room.stage!==stages.lobby || !profile) return;
      const p=room.players.get(socket.id);
      p.name=cleanName(profile.name,p.name);
      if (COLORS.includes(profile.color)) p.color=profile.color;
      lobby(room);
    });
    socket.on('bots',on=>{
      const room=getRoom();
      if (room?.stage!==stages.lobby || room.host!==socket.id) return;
      room.bots=on===true; lobby(room);
    });
    socket.on('ready',value=>{
      const room=getRoom();
      if (room?.stage!==stages.lobby) return;
      room.players.get(socket.id).ready=value===true;
      lobby(room);
    });
    socket.on('start',()=>{
      const room=getRoom();
      if (room?.stage!==stages.lobby || room.host!==socket.id) return;
      if (!Array.from(room.players.values()).every(p=>p.ready || p.id===room.host)) return reject('Waiting for all drivers to ready up.');
      load(room);
    });
    socket.on('loaded',()=>{
      const room=getRoom();
      if (room?.stage!==stages.loading) return;
      room.players.get(socket.id).loaded=true;
      begin(room);
    });
    socket.on('input',bits=>{
      const r=getRoom()?.race;
      if (!r || r.done || !Number.isInteger(bits)) return;
      const c=r.cars.find(c=>c.id===socket.id);
      if (c) c.input=bits&31;
    });
    socket.on('pause',paused=>{
      const room=getRoom();
      if (!room?.quick || room.stage!==stages.race || room.host!==socket.id || room.race.coasting) return;
      room.paused=paused===true;
      room.next=performance.now()+STEP*1000;
      socket.emit('state',snapshot(room.race));
    });
    socket.on('action',key=>{
      const room=getRoom(),r=room?.race;
      if (!r || r.done || room.paused) return;
      const c=r.cars.find(c=>c.id===socket.id);
      if (!c || c.finish || c.wreck) return;
      if (key==='prev' || key==='next') c.slot=(c.slot+(key==='prev'?2:1))%3;
      if (key==='fire' || key==='back') fire(r,c,key==='back');
    });
    socket.on('again',()=>{
      const room=getRoom();
      if (room?.stage!==stages.results || room.host!==socket.id) return;
      reset(room);
      if (room.quick) load(room);
    });
    socket.on('leave',()=>leave(socket));
    socket.on('disconnect',()=>leave(socket));
  });

  // Fixed 60 Hz authoritative simulation, independent 20 Hz state stream.
  const interval=setInterval(()=>{
    const now=performance.now();
    for (const room of rooms.values()) {
      if (room.stage===stages.loading && now>room.loadBy) {
        io.to(room.code).emit('notice','Loading timed out. Start again when all drivers are connected.');
        reset(room);
      }
      if (room.stage!==stages.race || room.paused) continue;
      const r=room.race;
      let publish=false;
      room.next=Math.max(now-250,room.next);
      while (room.next<=now && !r.done) {
        room.next+=STEP*1000;
        simulate(r);
        if (r.coasting) {
          for (let stride=1;stride<12 && !r.done;stride++) simulate(r);
        }
        if (r.coasting || r.tick%3===0) publish=true;
      }
      if (r.events.length) {
        io.to(room.code).emit('events',r.events);
        r.events.length=0;
      }
      if (r.done) {
        room.stage=stages.results;
        io.to(room.code).emit('results',snapshot(r));
      } else if (publish) io.to(room.code).volatile.emit('state',snapshot(r));
    }
  },8);
  http.once('close',()=>clearInterval(interval));
  return {http,io,rooms,close:()=>new Promise(resolve=>io.close(resolve))};
}

if (process.argv[1]===fileURLToPath(import.meta.url)) {
  const port=Number(process.env.PORT)||3000;
  const {http}=createGameServer();
  http.listen(port,'0.0.0.0',()=>console.log('Nightshift listening on http://localhost:'+port));
}
