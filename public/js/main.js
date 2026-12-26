import { Network } from './network.js';
import { HostServer } from './host-server.js';
import { Synth } from './audio.js';
import { Hud, $, timeString } from './hud.js';
import { COLORS, BOT_NAMES } from './physics.js';
import { POWERS, svgIcon, TYPES } from './powers.js';

const settings={quality:'auto',downgrade:true,fps:false,volume:60,mute:false,color:COLORS[0],name:''};
try {Object.assign(settings,JSON.parse(localStorage.getItem('nightshift-v1')||'{}'));} catch {}
function save() {try {localStorage.setItem('nightshift-v1',JSON.stringify(settings));} catch {}}
const audio=new Synth(settings), net=new Network(), socket=net.socket;
const hud=new Hud(audio);
const hostServer=new HostServer({
  onStart(payload) {
    if (!room?.quick && socket.connected) socket.emit('host-race-started',payload);
    startRace(payload);
  },
  onState(state) {
    if (!room?.quick && socket.connected) socket.volatile.emit('host-state',state);
    net.receive(state);
  },
  onEvents(events) {
    if (!room?.quick && socket.connected) socket.emit('host-events',events);
    handleEvents(events);
  },
  onResults(state) {
    if (socket.connected) socket.emit('host-results',state);
    if (net.active) results(state);
  }
});
net.hostServer=hostServer;
let room=null, modal='', phase='home', view=null, loadId=0, toastTimer, focusReturn;
let frame=0, last=performance.now(), windowStart=last, slow=0, fps=0;
const graphicsInfo={
  auto:'Picks a preset for your GPU and display.',
  low:'Reduced resolution, lightweight glow and fewer particles.',
  medium:'Light bloom, medium particles and up to 1.25× resolution.',
  high:'Full resolution, rich bloom, shadows and wet reflections.'
};
const panels={settings:'Settings',controls:'Controls',guide:'Power-ups',join:'Join Room',race:'Race menu'};
const panelId={settings:'settingsPanel',controls:'controls',guide:'guide',join:'joinForm',race:'raceMenu'};
function toast(message) {
  clearTimeout(toastTimer);$('toast').textContent=message;$('toast').hidden=false;
  toastTimer=setTimeout(()=>$('toast').hidden=true,3200);
}
function page(next) {
  phase=next;
  for (const id of ['home','lobby','results','loading']) $(id).hidden=id!==phase;
  $('game').hidden=$('hud').hidden=phase!=='race';
  $('menu').hidden=phase==='race'||phase==='loading';
  $('menu').classList.toggle('inside',phase!=='home');
  dialog('');
  if (phase!=='race') {hostServer.stop();net.stop();audio.update(null,false);}
}
function dialog(next) {
  if (phase==='race' && room?.quick && !!next!==!!modal && !net.local?.finish) {
    net.paused=!!next;
    hostServer.pause(net.paused);
    if (net.paused) audio.update(null,false);
    else last=performance.now();
  }
  if (phase==='race' && next==='race') {
    $('raceHint').textContent=room.quick?'Quick Race is paused.':'The online race continues while this menu is open.';
  }
  if (next && !modal) focusReturn=document.activeElement;
  modal=next;$('overlay').hidden=!next;
  if (!next) {
    if (focusReturn && focusReturn.getClientRects().length && phase!=='race') focusReturn.focus({preventScroll:true});
    else document.activeElement.blur();
    focusReturn=null;
    return;
  }
  net.release();
  $('modalTitle').textContent=panels[next];
  for (const [key,id] of Object.entries(panelId)) $(id).hidden=key!==next;
  if (next==='settings') syncSettings();
  document.querySelector('#overlay .panel').scrollTop=0;
  if (next==='join') { $('roomCode').focus();$('roomCode').select(); }
  else document.querySelector('#overlay .close').focus({preventScroll:true});
}
function closeDialog() {dialog(phase==='race' && modal!=='race'?'race':'');}
function syncSettings() {
  for (const b of document.querySelectorAll('[data-q]')) {
    b.classList.toggle('chosen',b.dataset.q===settings.quality);
    b.setAttribute('aria-pressed',b.dataset.q===settings.quality);
  }
  $('qualityInfo').textContent=graphicsInfo[settings.quality]+(view?' Active preset: '+view.quality+'.':'');
  $('showFps').checked=settings.fps;$('fps').hidden=!settings.fps;
  $('autoDrop').checked=settings.downgrade;
  $('volume').value=settings.volume;$('level').textContent=settings.volume+'%';
  $('silent').checked=settings.mute;
  $('mute').firstElementChild.firstElementChild.setAttribute('href',settings.mute?'#i-mute':'#i-speaker');
  $('mute').title=settings.mute?'Unmute sound (M)':'Mute sound (M)';
  $('mute').setAttribute('aria-label',settings.mute?'Unmute sound':'Mute sound');
  $('paint').hidden=phase==='race';
  $('fullscreen').lastElementChild.textContent=document.fullscreenElement?'Windowed':'Fullscreen';
  markColor();audio.updateVolume();save();
}
function toggleSound() {settings.mute=!settings.mute;syncSettings();}
function markColor() {
  for(const b of document.querySelectorAll('[data-color]')) {
    b.classList.toggle('chosen',settings.color===b.dataset.color);
    b.setAttribute('aria-pressed',settings.color===b.dataset.color);
  }
}
function profile() {return {name:settings.name,color:settings.color};}
function paintButtons() {
  const names=['Pearl white','Acid yellow','Crimson','Sunset orange','Aqua','Cobalt','Violet','Magenta'];
  for (const group of document.querySelectorAll('.colors')) COLORS.forEach((color,i)=>{
    const btn=document.createElement('button');btn.dataset.color=color;
    btn.title=names[i];btn.setAttribute('aria-label',names[i]);btn.style.setProperty('--paint',color);
    btn.onclick=()=>{
      settings.color=color;markColor();save();
      if (phase==='lobby') socket.emit('profile',profile());
    };
    group.append(btn);
  });
}
function fillGuide() {
  for (const type of TYPES) {
    const row=document.createElement('div'),info=POWERS[type];
    row.className='power-row';row.style.setProperty('--power',info.color);
    row.innerHTML=svgIcon(type)+'<div><h3>'+info.label+'</h3><p>'+info.help+'</p></div>';
    $('guide').append(row);
  }
}

function renderLobby() {
  const isHost=room.host===socket.id, people=room.players;
  const me=people.find(p=>p.id===socket.id);
  if (!me) return;
  if (document.activeElement!==$('nickname')) $('nickname').value=me.name;
  $('code').textContent=room.code;
  $('botToggle').checked=room.bots;$('botToggle').disabled=!isHost;
  $('playersCount').textContent=people.length+' / 8';
  $('drivers').replaceChildren();
  const used=people.map(p=>p.color);
  for (let i=0;i<8;i++) {
    const p=people[i],bot=!p&&room.bots;
    const row=document.createElement('li'),tag=document.createElement('small');
    if (!p) row.className='bot';
    if (p===me) row.dataset.me='';
    const color=p?.color || (bot?COLORS.find(c=>!used.includes(c)):'#364365');
    used.push(color);
    row.style.setProperty('--paint',color);
    row.append(document.createTextNode(p?p.name:bot?BOT_NAMES[i-1]:'Open slot'));
    tag.textContent=!p ? (bot?'AI':'') : [(p===me?'You':''),(p.id===room.host?'Host (Server)':''),(p.ready?'Ready':p.id===room.host?'':'Waiting')].filter(Boolean).join(' · ');
    if (p?.ready) tag.className='ok';
    row.append(tag);$('drivers').append(row);
  }
  $('ready').classList.toggle('checked',me.ready);
  $('ready').firstElementChild.textContent=me.ready?'✓ Ready':'Ready';
  $('ready').classList.toggle('primary',!isHost && !me.ready);
  $('start').hidden=!isHost;
  $('start').disabled=!people.every(p=>p.id===socket.id || p.ready);
  $('start').title=$('start').disabled?'Waiting for drivers to ready up':'Start race';
}
function results(packet) {
  const body=$('ranks');body.replaceChildren();
  const order=packet.cars.map((c,i)=>({...net.cars[i],...c})).sort((a,b)=>a.rank-b.rank);
  for(const c of order) {
    const tr=document.createElement('tr');
    if (c.index===net.index) tr.className='me';
    [c.rank,c.name,c.kills,c.best?timeString(c.best):'—',c.finish?timeString(c.finish):c.disconnected?'Left':'DNF'].forEach((value,i)=>{
      const td=document.createElement('td');
      if (i===1) {const swatch=document.createElement('span');swatch.style.background=c.color;td.append(swatch);}
      td.append(document.createTextNode(value));tr.append(td);
    });
    body.append(tr);
  }
  page('results');resultActions();
  audio.chord();
}
function resultActions() {
  $('again').hidden=room.host!==socket.id;$('waitingHost').hidden=room.host===socket.id;
  $('again').firstElementChild.textContent=room.quick?'Race again':'Back to lobby';
}
function leave() {
  loadId++;
  hostServer.stop();
  if (socket.connected && room) socket.emit('leave');
  room=null;page('home');
  if (location.search) history.replaceState({},'',location.pathname);
}
function enter(mode) {
  if (!socket.connected) return toast('Connecting to the race server. Try again in a moment.');
  socket.emit('enter',{mode,...profile(),code:$('roomCode').value});
}
async function copy(text) {
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
    else {
      const input=document.createElement('input');
      input.value=text;document.body.append(input);input.select();
      const ok=document.execCommand('copy');input.remove();
      if (!ok) throw Error();
    }
    toast(text.length===4?'Room code copied':'Invite link copied');
  } catch {toast(text);}
}

socket.on('connect',()=>{
  $('status').className='online';$('connection').textContent='Online';
});
function offline() {
  $('status').className='offline';$('connection').textContent='Reconnecting';$('latency').textContent='— ms';
}
socket.on('connect_error',offline);
socket.on('disconnect',()=>{
  offline();
  if (room) {leave();toast('Lost connection to the race server. Reconnecting…');}
});
net.onPing=ping=>$('latency').textContent=ping+' ms';
socket.on('notice',toast);
socket.on('room',value=>{
  room=value;
  if (!value.quick) {
    if (phase==='loading') loadId++;
    if (phase!=='lobby') page('lobby');
    renderLobby();
  } else if (phase==='loading') leave();
});
socket.on('host',id=>{
  if (room) {room.host=id;if (phase==='results') resultActions();}
});
socket.on('load',async()=>{
  const id=++loadId;
  page('loading');$('loadMessage').textContent='Preparing Shinra Circuit';
  try {
    const {RaceView}=await import('./renderer.js');
    if (id!==loadId) return;
    if (!view) {
      const candidate=new RaceView($('world'),settings.quality);
      await candidate.prepare();
      view=candidate;
    }
    if (id!==loadId) return;
    $('loadMessage').textContent='Waiting for drivers';
    socket.emit('loaded');
  } catch(err) {
    if(id!==loadId) return;
    console.error(err);leave();
    toast('Could not load the 3D race. Enable WebGL 2 and hardware acceleration, then reload.');
  }
});
function startRace({roster,state}) {
  if (!room || !view) return;
  page('race');
  net.start(roster,state);
  view.start(net);hud.start(net);slow=0;
  last=windowStart=performance.now();frame=0;
}
function handleEvents(events) {
  if (!net.active) return;
  for (const e of events) {hud.event(e,net);view.event(e,net);}
}
socket.on('host-start',payload=>hostServer.start(payload));
socket.on('client-input',({id,bits})=>hostServer.input(id,bits));
socket.on('client-action',({id,key})=>hostServer.action(id,key));
socket.on('client-leave',({id})=>hostServer.disconnect(id));
socket.on('start',startRace);
socket.on('events',handleEvents);
socket.on('results',packet=>{if (net.active) results(packet);});

paintButtons();fillGuide();syncSettings();
$('mute').onclick=toggleSound;
$('settings').onclick=()=>dialog('settings');
$('quick').onclick=()=>enter('quick');
$('create').onclick=()=>enter('create');
$('join').onclick=()=>dialog('join');
$('roomCode').oninput=()=>{$('roomCode').value=$('roomCode').value.toUpperCase().replace(/[^A-Z]/g,'');};
$('joinForm').onsubmit=e=>{e.preventDefault();enter('join');};
$('ready').onclick=()=>socket.emit('ready',!room.players.find(p=>p.id===socket.id)?.ready);
$('start').onclick=()=>socket.emit('start');
$('botToggle').onchange=e=>socket.emit('bots',e.target.checked);
$('nickname').oninput=e=>{
  settings.name=e.target.value.trim();save();socket.emit('profile',profile());
};
$('nickname').onblur=()=>{if (phase==='lobby') renderLobby();};
$('nickname').onkeydown=e=>{if(e.key==='Enter') e.target.blur();};
$('copyCode').onclick=()=>copy(room.code);
$('invite').onclick=()=>copy(location.origin+'/?room='+room.code);
$('leave').onclick=$('quit').onclick=$('homeBtn').onclick=leave;
$('again').onclick=()=>socket.emit('again');
$('pause').onclick=()=>dialog('race');
$('resume').onclick=()=>dialog('');
$('done').onclick=document.querySelector('.close').onclick=closeDialog;
$('overlay').onclick=e=>{if(e.target===$('overlay')) closeDialog();};
for (const b of document.querySelectorAll('[data-open]')) b.onclick=()=>dialog(b.dataset.open);
for (const b of document.querySelectorAll('[data-q]')) b.onclick=()=>{
  settings.quality=b.dataset.q;
  if (view) view.setQuality(settings.quality);
  slow=0;syncSettings();
};
$('autoDrop').onchange=e=>{settings.downgrade=e.target.checked;slow=0;save();};
$('showFps').onchange=e=>{settings.fps=e.target.checked;syncSettings();};
$('silent').onchange=toggleSound;
$('volume').oninput=e=>{settings.volume=Number(e.target.value);settings.mute=false;syncSettings();};
$('volume').onchange=()=>audio.click();
$('fullscreen').onclick=async()=>{
  try {if (document.fullscreenElement) await document.exitFullscreen();else await document.documentElement.requestFullscreen();}
  catch {toast('Fullscreen unavailable here. Try F11 in a desktop browser.');}
};
document.addEventListener('fullscreenchange',syncSettings);
window.addEventListener('pointerdown',e=>{
  audio.unlock();
  if (e.target.closest('button') && !e.target.closest('#mute')) audio.click();
});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden) {
    net.release();
    if (net.active && room?.quick && !modal && !net.local.finish) dialog('race');
  }
  audio.updateVolume();
});
window.addEventListener('blur',()=>net.release());
window.addEventListener('resize',()=>{view?.resize();hud.resize();});
window.addEventListener('keydown',e=>{
  audio.unlock();
  if (e.repeat) {
    if (net.active && !modal) e.preventDefault();
    return;
  }
  if (e.key==='Escape') {
    if (e.target===$('nickname')) {e.target.blur();return;}
    if (modal) closeDialog();
    else if (phase==='race') dialog('race');
    else if (phase==='lobby') leave();
    return;
  }
  if (e.target instanceof HTMLInputElement && e.key!=='Tab') return;
  if (e.code==='KeyM') {toggleSound();return;}
  if (modal) {
    if (e.key==='Tab') {
      const focusable=Array.from($('overlay').querySelectorAll('button,input,a[href]')).filter(node=>node.getClientRects().length);
      if (e.shiftKey && e.target===focusable[0]) {focusable.at(-1).focus();e.preventDefault();}
      else if (!e.shiftKey && e.target===focusable.at(-1)) {focusable[0].focus();e.preventDefault();}
    }
    return;
  }
  if (phase==='race' && net.key(e.code,true)) e.preventDefault();
  if (phase==='home') {
    if (['ArrowDown','ArrowUp','KeyW','KeyS'].includes(e.code)) {
      const buttons=Array.from($('actions').children),index=buttons.indexOf(document.activeElement);
      const delta=e.code==='ArrowUp'||e.code==='KeyW'?-1:1;
      buttons[index<0?0:(index+delta+buttons.length)%buttons.length].focus();e.preventDefault();
    }
    if (e.code==='Enter' && e.target===document.body) enter('quick');
  }
});
window.addEventListener('keyup',e=>{if(net.active && net.key(e.code,false) && !modal) e.preventDefault();});
const invite=new URLSearchParams(location.search).get('room');
if (/^[a-z]{4}$/i.test(invite||'')) {$('roomCode').value=invite.toUpperCase();dialog('join');}

function animate(now) {
  const dt=Math.min(.18,Math.max(0,(now-last)/1000));last=now;
  frame++;
  if (now-windowStart>=1000) {
    fps=Math.round(frame*1000/(now-windowStart));
    if (settings.fps) $('fps').textContent=fps+' FPS'+(net.active?'  '+view.quality.toUpperCase():'');
    frame=0;windowStart=now;
    if (net.active && settings.downgrade && !document.hidden && !modal) {
      slow=fps<30?slow+1:0;
      if (slow>=5 && view.quality!=='low') {
        view.setQuality(view.quality==='high'?'medium':'low');
        toast('Graphics adjusted to '+view.quality+' for smoother racing.');slow=0;
      }
    }
  }
  if (net.active && !document.hidden && !net.paused) {
    net.update(dt);
    view.draw(net,dt);
    hud.update(net,view,dt);
  }
  requestAnimationFrame(animate);
}
requestAnimationFrame(animate);
