import express from 'express';
import { createServer } from 'node:http';
import { randomInt } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { Server } from 'socket.io';
import { COLORS } from './public/js/physics.js';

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
  const io=new Server(http,{maxHttpBufferSize:65536,perMessageDeflate:false});
  const rooms=new Map();
  app.get('/health',(_,res)=>res.json({ok:true}));
  app.get('/credits',(_,res)=>res.type('text/plain').sendFile(dir('CREDITS.md'),{dotfiles:'allow'}));
  app.use('/three/build',express.static(dir('node_modules/three/build'),{dotfiles:'allow'}));
  app.use('/three/addons',express.static(dir('node_modules/three/examples/jsm'),{dotfiles:'allow'}));
  for (const family of ['barlow','orbitron','kanit']) {
    app.use('/fonts/'+family,express.static(dir('node_modules/@fontsource/'+family+'/files'),{dotfiles:'allow'}));
  }
  app.use(express.static(dir('public'),{dotfiles:'allow'}));

  function lobby(room) {
    const players=Array.from(room.players.values());
    io.to(room.code).emit('room',{code:room.code,host:room.host,bots:room.bots,players,quick:room.quick});
  }
  function reset(room) {
    room.stage=stages.lobby;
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
    room.stage=stages.race;
    // The first player who created the room (room.host) runs the authoritative race server.
    io.to(room.host).emit('host-start',{profiles,bots:room.bots,quick:room.quick});
  }
  function leave(socket) {
    const room=rooms.get(socket.data.code);
    if (!room) return;
    socket.leave(room.code);
    socket.data.code=null;
    room.players.delete(socket.id);
    if (!room.players.size) { rooms.delete(room.code);return; }
    const wasHost=room.host===socket.id;
    if (wasHost) room.host=room.players.keys().next().value;
    if (room.stage===stages.lobby) lobby(room);
    else if (room.stage===stages.race) {
      if (wasHost) {
        io.to(room.code).emit('notice','Host disconnected. Returning to lobby.');
        reset(room);
      } else {
        io.to(room.host).emit('client-leave',{id:socket.id});
      }
    } else {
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
        room={code,host:socket.id,players:new Map(),stage:stages.lobby,bots:true,quick};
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
    // Guest inputs/actions are relayed directly to the room creator (host server).
    socket.on('input',bits=>{
      const room=getRoom();
      if (!room || room.stage!==stages.race || socket.id===room.host || !Number.isInteger(bits)) return;
      io.to(room.host).volatile.emit('client-input',{id:socket.id,bits:bits&31});
    });
    socket.on('action',key=>{
      const room=getRoom();
      if (!room || room.stage!==stages.race || socket.id===room.host || typeof key!=='string') return;
      io.to(room.host).emit('client-action',{id:socket.id,key});
    });
    // Host-authoritative simulation broadcasts relayed to guests in the room.
    socket.on('host-race-started',payload=>{
      const room=getRoom();
      if (!room || room.stage!==stages.race || room.host!==socket.id || !payload) return;
      socket.to(room.code).emit('start',payload);
    });
    socket.on('host-state',state=>{
      const room=getRoom();
      if (!room || room.stage!==stages.race || room.host!==socket.id || !state) return;
      socket.to(room.code).volatile.emit('state',state);
    });
    socket.on('host-events',events=>{
      const room=getRoom();
      if (!room || room.stage!==stages.race || room.host!==socket.id || !Array.isArray(events)) return;
      socket.to(room.code).emit('events',events);
    });
    socket.on('host-results',state=>{
      const room=getRoom();
      if (!room || room.stage!==stages.race || room.host!==socket.id || !state) return;
      room.stage=stages.results;
      socket.to(room.code).emit('results',state);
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

  // Loading timeout monitor (simulation runs on each room creator's client).
  const interval=setInterval(()=>{
    const now=performance.now();
    for (const room of rooms.values()) {
      if (room.stage===stages.loading && now>room.loadBy) {
        io.to(room.code).emit('notice','Loading timed out. Start again when all drivers are connected.');
        reset(room);
      }
    }
  },1000);
  http.once('close',()=>clearInterval(interval));
  return {http,io,rooms,close:()=>new Promise(resolve=>io.close(resolve))};
}

if (process.argv[1]===fileURLToPath(import.meta.url)) {
  const port=Number(process.env.PORT)||3000;
  const {http}=createGameServer();
  http.listen(port,'0.0.0.0',()=>console.log('Nightshift listening on http://localhost:'+port));
}
