import { LENGTH, GATES, SECTORS, pointAt, clamp, mod, gap } from './track.js';
import { POWERS, svgIcon } from './powers.js';

export const $=id=>document.getElementById(id);
export const ordinal=n=>['th','st','nd','rd'][n]||'th';
export function timeString(t) {
  const ms=Math.round(Math.max(0,t)*1000);
  return Math.floor(ms/60000)+':'+String(Math.floor(ms/1000)%60).padStart(2,'0')+'.'+String(ms%1000).padStart(3,'0');
}
const byDistance=(a,b)=>a.dist-b.dist;
function set(node,text) { if (node.textContent!==String(text)) node.textContent=text; }

class CircuitMap {
  constructor() {
    this.ctx=$('map').getContext('2d');
    this.base=document.createElement('canvas');
    this.base.width=520;this.base.height=480;
    const b=this.base.getContext('2d'), path=new Path2D();
    for(let s=0;s<LENGTH;s+=4) {
      const p=pointAt(s);
      const x=this.x(p),y=this.y(p);
      if (!s) path.moveTo(x,y);else path.lineTo(x,y);
    }
    path.closePath();
    b.lineJoin='round';
    b.fillStyle='#07122a60';b.fill(path);
    b.strokeStyle='#0e1735ed';b.lineWidth=25;b.stroke(path);
    b.strokeStyle='#b5c7e7';b.lineWidth=10;b.stroke(path);
    for (let gate=0;gate<GATES;gate++) {
      const p=pointAt(gate*LENGTH/GATES);
      b.save();b.translate(this.x(p),this.y(p));b.rotate(p.yaw);
      b.fillStyle=gate?'#31ebff':'white';b.fillRect(-15,-5,30,10);
      if (!gate) {b.fillStyle='#010614';b.fillRect(-15,-5,10,5);b.fillRect(-5,0,10,5);b.fillRect(5,-5,10,5);}
      b.restore();
    }
    this.point={};
  }
  x(p) {return p.x*.64+40;}
  y(p) {return p.z*.64+202;}
  draw(n) {
    const ctx=this.ctx;
    ctx.clearRect(0,0,520,480);ctx.drawImage(this.base,0,0);
    for (let i=0;i<n.cars.length+1;i++) {
      if (i===n.index) continue;
      const own=i===n.cars.length;
      const c=own?n.local:n.cars[i];
      if (c.disconnected) continue;
      const p=pointAt(c.s,c.x,this.point);
      ctx.save();ctx.translate(this.x(p),this.y(p));ctx.rotate(p.yaw+c.slip);
      ctx.beginPath();
      if (own) {
        ctx.moveTo(0,-25);ctx.lineTo(17,16);ctx.lineTo(0,10);ctx.lineTo(-17,16);ctx.closePath();
      } else ctx.arc(0,0,10,0,Math.PI*2);
      ctx.strokeStyle='#010918';ctx.lineWidth=own?10:6;ctx.stroke();
      ctx.fillStyle=own?'#dcff31':c.color;ctx.fill();ctx.restore();
    }
  }
}

export class Hud {
  constructor(audio) {
    this.audio=audio;
    this.map=new CircuitMap();
    this.slots=document.querySelectorAll('.slot');
    this.fx=$('effects').getContext('2d');
    this.lines=Array.from({length:92},()=>({angle:Math.random()*6.283,d:Math.random(),v:.8+Math.random()*2,length:.06+Math.random()*.18}));
    this.projected={};
    this.health=$('hp').firstElementChild;this.rpm=$('rpm').firstElementChild;
    this.resize();
  }
  resize() {
    $('effects').width=innerWidth;
    $('effects').height=innerHeight;
  }
  start(n) {
    $('feed').replaceChildren();$('floating').replaceChildren();
    this.tags=n.cars.map(car=>{
      const tag=document.createElement('div');tag.className='tag-car';tag.hidden=true;
      const rank=document.createElement('b'),life=document.createElement('i');
      tag.append(rank,document.createTextNode(car.name),life);
      tag.style.setProperty('--paint',car.color);$('floating').append(tag);
      return {tag,rank,life,index:car.index,dist:0,x:0,y:0,width:0};
    });
    this.priority=this.tags.slice();
    this.lastCount=4;this.announceUntil=0;this.damage=0;this.lastMessage='';
    this.lastDrift=0;this.lastWall=0;this.lastMap=0;
    this.end=0;this.speedLines=false;
    this.fx.clearRect(0,0,this.fx.canvas.width,this.fx.canvas.height);
    set($('total'),' / '+n.cars.length);
    $('message').replaceChildren();
    $('best').textContent='';
    $('hud').hidden=false;
  }
  announce(message,color='#dcff31',duration=1250) {
    $('callout').textContent=message;$('callout').style.color=color;
    this.announceUntil=performance.now()+duration;
  }
  event(e,n) {
    const {kind,car,power,other}=e;
    const own=car===n.index;
    if (own) {
      this.audio.event(kind,power);
      if (kind==='hit' || kind==='wreck') this.damage=1;
      if (kind==='pickup') this.announce('+ '+POWERS[power].label,POWERS[power].color,740);
      if (kind==='block') this.announce('Shield block','#c4a6ff');
      if (kind==='lap') this.announce('Lap  '+timeString(other || n.time-n.local.lapStart),'#dcff31',2200);
      if (kind==='gate') this.announce('Checkpoint  0'+(other%GATES),'#55ecff',850);
      if (kind==='respawn') this.announce('Back on track','#26ffff');
      if (kind==='fire') this.announce(POWERS[power].label,POWERS[power].color,560);
    }
    if (kind==='hit' || kind==='wreck' || kind==='block') {
      if (other===n.index && kind!=='block') {
        this.announce((kind==='wreck'?'Wrecked  ':'Hit  ')+n.cars[car].name,kind==='wreck'?'#ff5778':'#dcff31',1050);
      }
      const row=document.createElement('div');
      row.style.setProperty('--power',POWERS[power].color);
      row.innerHTML=svgIcon(power);
      row.prepend(document.createTextNode(other===n.index?'You':n.cars[other].name));
      row.append(document.createTextNode((kind==='wreck'?'Wrecked ':kind==='block'?'Blocked by ':'')+(own?'You':n.cars[car].name)));
      const feed=$('feed'); feed.prepend(row);
      if (feed.childElementCount>4) feed.lastElementChild.remove();
      setTimeout(()=>row.remove(),3900);
    }
  }
  inventory(c) {
    for (let i=0;i<3;i++) {
      const slot=this.slots[i],type=c.items[i]||'';
      if (slot.dataset.type!==type) {
        slot.dataset.type=type;
        slot.style.setProperty('--power',type?POWERS[type].color:'#9aaccc');
        slot.innerHTML=type?svgIcon(type):'';
      }
      slot.classList.toggle('active',i===c.slot);
    }
    const active=POWERS[c.items[c.slot]];
    set($('powerLabel'),active?active.label:c.shield?'Shield  '+c.shield.toFixed(1)+'s':c.drifting?'Drift  '+Math.round(c.charge*50)+'%':'');
    $('powerLabel').style.color=active?.color || '#dcff31';
    set($('fireHelp'),active?'Shift   Fire   /   X   Back':c.items.some(Boolean)?'Q / E    Switch slot':'');
  }
  labels(n,view) {
    const queue=this.priority;
    for (let i=0;i<queue.length;i++) {
      const entry=queue[i];
      entry.dist=gap(n.cars[entry.index].s,n.local.s);
    }
    queue.sort(byDistance);
    for(let j=0;j<queue.length;j++) {
      const item=queue[j],i=item.index,c=n.cars[i],{tag,rank,life,dist:d}=item;
      const screen=this.projected;
      if (n.time<.85 || i===n.index || c.finish || c.disconnected || c.wreck || d<1 || d>84 || !view.project(i,screen)) {
        tag.hidden=true;continue;
      }
      const scale=clamp(1.09-d/146,.68,1);
      const unit=clamp(Math.min(innerWidth*.0122,innerHeight*.0215),11,24);
      item.width=unit*scale*(3.8+c.name.length*.58);
      item.x=screen.x;item.y=screen.y;
      let overlap=false;
      for(let k=0;k<j;k++) {
        const other=queue[k];
        if (!other.tag.hidden && Math.abs(other.y-item.y)<unit*2.1 && Math.abs(other.x-item.x)<(other.width+item.width)*.55) {overlap=true;break;}
      }
      tag.hidden=overlap;
      if (overlap) continue;
      set(rank,c.rank+ordinal(c.rank));life.style.transform='scaleX('+c.hp*.01+')';
      tag.style.transform='translate('+item.x+'px,'+item.y+'px) translate(-50%,-100%) scale('+scale+')';
      tag.style.opacity=clamp((84-d)/18,0,1);
    }
  }
  streaks(c,dt) {
    const ctx=this.fx,w=ctx.canvas.width,h=ctx.canvas.height;
    if (this.speedLines) ctx.clearRect(0,0,w,h);
    const amount=clamp((Math.abs(c.v)-58)/55+(c.boost?.28:0)+(c.driftBoost?.18:0),0,1);
    this.speedLines=amount>0;
    if (!this.speedLines) return;
    ctx.lineWidth=1.35;
    const count=Math.round(this.lines.length*amount);
    for (let i=0;i<count;i++) {
      const line=this.lines[i];
      line.d=(line.d+dt*line.v)%1;
      const x=Math.cos(line.angle)*w*.72,y=Math.sin(line.angle)*h*.74,r=.41+line.d*.5;
      ctx.globalAlpha=(1-line.d)*amount*.54;
      ctx.strokeStyle=i%3?'#b4e8ff':'#52bfff';
      ctx.beginPath();ctx.moveTo(w*.5+x*r,h*.43+y*r);ctx.lineTo(w*.5+x*(r+line.length),h*.43+y*(r+line.length));ctx.stroke();
    }
    ctx.globalAlpha=1;
  }
  update(n,view,dt) {
    const c=n.local,t=n.time,now=performance.now();
    let message='';
    if (t<.84) {
      const count=Math.max(0,Math.ceil(-t));
      if (count!==this.lastCount) {this.lastCount=count;this.audio.countdown(count);}
      message=count?'<span class="starting">'+count+'</span><small>W / ↑ &nbsp; Accelerate</small>':'<span class="go">GO!</span>';
    } else if (c.wreck) message='<span class="big" style="color:#ff4c74">Wrecked</span><small>Respawning  '+c.wreck.toFixed(1)+'</small>';
    else if (c.finish) message='<span class="big go">'+c.rank+ordinal(c.rank)+' Place</span><small>Finished &nbsp; '+timeString(c.finish)+'</small>';
    else if (c.v<-4) message='<small>Wrong way</small>';
    if (message!==this.lastMessage) {$('message').innerHTML=message; this.lastMessage=message;}
    const remaining=n.latest.end-t;
    set($('clockWarning'),remaining<50?'Race ends in  '+Math.max(0,Math.ceil(remaining))+'s':'');
    if (c.driftBoost && !this.lastDrift) {this.announce('Drift boost','#69edff',665);this.audio.event('drift');}
    if (c.wall && !this.lastWall) {this.audio.event('wall');this.damage=Math.max(this.damage,.38);}
    this.lastWall=c.wall;this.lastDrift=c.driftBoost;
    $('callout').hidden=now>this.announceUntil || !!message;
    $('warning').hidden=!n.locked || !!c.wreck || !!c.finish;
    set($('place'),c.rank);set($('ordinal'),ordinal(c.rank));
    set($('lap'),Math.min(3,1+Math.floor(c.checkpoint/GATES)));
    set($('lapTime'),timeString(c.finish?c.lastLap:t-c.lapStart));
    if (c.best) set($('best'),'BEST  '+timeString(c.best));
    set($('kmh'),Math.round(Math.abs(c.v)*3.6));
    this.rpm.style.transform='scaleX('+clamp(Math.abs(c.v)/92,0,1)+')';
    this.health.style.transform='scaleX('+(c.hp/100)+')';
    $('telemetry').style.setProperty('--life',c.hp>50?'#dcff31':c.hp>25?'#ffab31':'#ff3655');
    set($('hpText'),c.hp);
    this.damage=Math.max(0,this.damage-dt*1.6);
    $('damage').style.opacity=Math.max(this.damage*.86,c.hp<26 && c.hp>0?.16:0);
    this.inventory(c);
    if (now-this.lastMap>40) {
      this.map.draw(n);this.lastMap=now;
      set($('sector'),SECTORS[Math.floor(mod(Math.max(0,c.s),LENGTH)/LENGTH*GATES)]);
    }
    this.labels(n,view);
    this.streaks(c,dt);
    this.audio.update(c,n.locked);
  }
}
