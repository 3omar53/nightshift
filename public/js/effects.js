import { engine, storeCar } from './engine.js';
import * as T from 'three';
import { gap, pointAt, LANES, rowDistance } from './track.js';
import { POWERS, TYPES, svgIcon, makePickups } from './powers.js';
import { glow, lightColor, puddle, softLight, texture } from './art.js';

// Billboard textures and the HUD use the exact same icon paths.
async function emblem(type) {
  const color=POWERS[type].color;
  const image=new Image();
  image.src='data:image/svg+xml;charset=utf8,'+encodeURIComponent(svgIcon(type).replace('<svg ','<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" color="white" '));
  await image.decode();
  const map=texture(256,256,ctx=>{
    ctx.translate(128,128);
    function hex(radius) {
      ctx.beginPath();
      for(let i=0;i<6;i++) {
        const angle=i*Math.PI/3;
        ctx.lineTo(Math.sin(angle)*radius,Math.cos(angle)*radius);
      }
      ctx.closePath();
    }
    ctx.lineJoin='round';
    ctx.fillStyle='#06102cde';ctx.strokeStyle=color;
    ctx.shadowBlur=18;ctx.shadowColor=color;
    hex(113);ctx.fill();ctx.lineWidth=10;ctx.stroke();
    hex(98);ctx.lineWidth=2;ctx.stroke();
    ctx.globalAlpha=.34;ctx.fillStyle=color;ctx.fill();ctx.globalAlpha=1;
    ctx.drawImage(image,-66,-66,132,132);
  });
  return new T.SpriteMaterial({map,color:lightColor(0xffffff,1.08),transparent:true,depthWrite:false,fog:false});
}

class PickupField {
  constructor(scene) {
    this.scene=scene;
    this.pickups=makePickups();
  }
  async prepare() {
    const icons=await Promise.all(TYPES.map(emblem));
    const base=new T.RingGeometry(.99,1.09,6);
    for (const item of this.pickups) {
      const pos=pointAt(item.s,item.x);
      item.root=new T.Group();item.root.position.set(pos.x,pos.y,pos.z);
      const color=POWERS[item.type].color;
      item.halo=glow(color,5.2,5.2,.81);
      item.sprite=new T.Sprite(icons[TYPES.indexOf(item.type)]);
      item.sprite.scale.setScalar(2.42);item.sprite.renderOrder=5;
      item.halo.renderOrder=3;
      const pool=puddle(color,5.8,6.8,.83);pool.position.y=.082;
      const ring=new T.Mesh(base,new T.MeshBasicMaterial({color:lightColor(color,2),transparent:true,opacity:.75,depthWrite:false,side:T.DoubleSide}));
      ring.rotation.x=-Math.PI/2;ring.position.y=.095;
      item.root.rotation.set(pos.slope,-pos.yaw,0,'YXZ');
      item.root.add(item.halo,pool,item.sprite,ring);item.ring=ring;
      this.scene.add(item.root);
    }
  }
  update(net,low) {
    const t=net.time;
    for (let i=0;i<this.pickups.length;i++) {
      const item=this.pickups[i], dist=gap(item.s,net.local.s);
      item.root.visible=!(i<LANES.length && net.local.startPick && net.local.s<rowDistance(1)) && dist>-7 && dist<(low?166:223) && net.latest.ready[i]<=Math.max(0,t);
      if (!item.root.visible) continue;
      const pulse=Math.sin(t*3.7+i*.67);
      item.sprite.position.y=item.halo.position.y=1.52+pulse*.16;
      item.ring.rotation.z=t*1.25;
      item.ring.scale.setScalar(1+pulse*.06);
    }
  }
}

// Dense structure-of-arrays pool. Dead particles are replaced by the last
// live entry. Updating or spawning sparks, exhaust and debris creates no objects.
class Particles {
  constructor(scene) {
    this.capacity=engine.particleCapacity();this.count=0;this.limit=this.capacity;
    const pool=engine.particlePool();
    const view=(at,n)=>new Float32Array(engine.memory.buffer,pool+at*this.capacity*4,n*this.capacity);
    this.vertices=view(0,3);this.velocity=view(3,3);this.tint=view(6,3);
    this.sizes=view(9,1);this.life=view(10,1);this.fall=view(11,1);
    const g=this.geometry=new T.BufferGeometry();
    g.setAttribute('position',new T.BufferAttribute(this.vertices,3).setUsage(T.DynamicDrawUsage));
    g.setAttribute('tint',new T.BufferAttribute(this.tint,3).setUsage(T.DynamicDrawUsage));
    g.setAttribute('diam',new T.BufferAttribute(this.sizes,1).setUsage(T.DynamicDrawUsage));
    g.setAttribute('life',new T.BufferAttribute(this.life,1).setUsage(T.DynamicDrawUsage));
    this.screen={value:innerHeight};
    const mat=new T.ShaderMaterial({
      transparent:true,blending:T.AdditiveBlending,depthWrite:false,
      uniforms:{screen:this.screen,disc:{value:softLight}},
      vertexShader:`
        attribute vec3 tint;attribute float diam;attribute float life;
        varying vec3 col;varying float fade;
        uniform float screen;
        void main(){
          vec4 p=modelViewMatrix*vec4(position,1.);
          gl_Position=projectionMatrix*p;
          gl_PointSize=clamp(screen*diam/max(1.,-p.z),1.,155.);
          col=tint;fade=smoothstep(0.,.23,life);
        }`,
      fragmentShader:`
        varying vec3 col;varying float fade;uniform sampler2D disc;
        void main(){
          float a=texture2D(disc,gl_PointCoord).a;
          gl_FragColor=vec4(col,min(1.,a*1.87)*fade);
          #include <colorspace_fragment>
        }`
    });
    const cloud=new T.Points(g,mat);
    cloud.frustumCulled=false;cloud.renderOrder=7;
    scene.add(cloud);
  }
  add(x,y,z,vx,vy,vz,color,size,life,gravity) {
    if (this.count>=this.limit) return;
    const i=this.count++,j=i*3;
    this.vertices[j]=x;this.vertices[j+1]=y;this.vertices[j+2]=z;
    this.velocity[j]=vx;this.velocity[j+1]=vy;this.velocity[j+2]=vz;
    this.tint[j]=color.r;this.tint[j+1]=color.g;this.tint[j+2]=color.b;
    this.sizes[i]=size;this.life[i]=life;this.fall[i]=gravity;
  }
  burst(p,color,count,size=1) {
    for(let i=0;i<count;i++) {
      const angle=Math.random()*6.283,speed=Math.random()*8.4*size;
      this.add(p.x,p.y+.54,p.z,Math.cos(angle)*speed,Math.random()*9*size,Math.sin(angle)*speed,
        color,(.11+Math.random()*.5)*size,.15+Math.random()*.67,16);
    }
  }
  commit() {
    this.geometry.setDrawRange(0,this.count);
    const a=this.geometry.attributes;
    a.position.needsUpdate=a.tint.needsUpdate=a.diam.needsUpdate=a.life.needsUpdate=true;
  }
}
const flame=lightColor(0xff6721,3.4),spark=lightColor(0xffda69,3.9),jet=lightColor(0x055aff,1.85), mist=lightColor(0x9bafff,.6);
const colors=Object.fromEntries(TYPES.map(type=>[type,lightColor(POWERS[type].color,2.5)]));

class Projectiles {
  constructor(scene) {
    this.frame={};this.vector=new T.Vector3();
    const orb=new T.IcosahedronGeometry(.44,1);
    const ring=new T.TorusGeometry(.79,.061,5,20);
    const mat=new T.MeshBasicMaterial({color:lightColor(0xffbbc2,2)});
    this.pool=Array.from({length:128},()=>{
      const root=new T.Group(),body=new T.Mesh(orb,mat.clone()),rim=new T.Mesh(ring,mat.clone()),halo=glow(0xffffff,4.8);
      rim.rotation.x=-Math.PI/2;
      root.visible=false;root.add(body,rim,halo);scene.add(root);
      return {root,body,rim,halo,kind:''};
    });
  }
  update(net,particles,factor) {
    for(let i=0;i<this.pool.length;i++) this.pool[i].root.visible=false;
    const shots=net.latest.shots;
    for(let i=0;i<shots.length;i++) {
      const shot=shots[i],entry=this.pool[shot[0]],type=shot[1];
      const mine=type==='mine',bolt=type==='bolt';
      const elapsed=net.time-net.latest.t;
      const d=shot[2]+shot[4]*elapsed*(mine?0:bolt?176:shot[4]===1?122:90);
      const dist=gap(d,net.local.s);
      if (dist<-18 || dist>210) continue;
      const p=pointAt(d,shot[3],this.frame),root=entry.root;
      root.visible=true;
      root.position.set(p.x,p.y+(mine?.33:.88),p.z);
      root.rotation.set(p.slope,-p.yaw,0,'YXZ');
      if (entry.kind!==type) {
        entry.kind=type;
        entry.body.material.color.copy(colors[type]).lerp(matWhite,.42);
        entry.halo.material.color.copy(colors[type]);
        entry.rim.material.color.copy(colors[type]);entry.rim.visible=!bolt;
        entry.body.scale.set(bolt?.3:1,mine?.61:bolt?.28:1,bolt?3.5:1);
        entry.halo.scale.setScalar(mine?4:bolt?2.9:5);
      }
      entry.rim.rotation.y=net.time*4;
      entry.rim.scale.setScalar(1+Math.sin(net.time*11)*.16);
      if (!mine) {
        for(let k=0;k<factor*4;k++) {
          const trail=Math.random()*4*shot[4];
          particles.add(p.x-Math.sin(p.yaw)*trail,p.y+.9+Math.random()*.21,p.z+Math.cos(p.yaw)*trail,
            Math.random()*2-1,Math.random()*2-1,Math.random()*2-1,colors[type],.64,.19,0);
        }
      }
    }
  }
}
const matWhite=new T.Color(2,2,2);

export class Effects {
  constructor(scene) {
    this.particles=new Particles(scene);
    this.shots=new Projectiles(scene);
    this.field=new PickupField(scene);
    this.temp={};
    this.flashes=Array.from({length:16},()=>{
      const sprite=glow(0xff9922,4);
      sprite.visible=false;scene.add(sprite);
      return {sprite,time:0,duration:1,size:0};
    });
    const geo=new T.TorusGeometry(1,.035,7,72);
    this.rings=Array.from({length:12},()=>{
      const mesh=new T.Mesh(geo,new T.MeshBasicMaterial({color:0xff3afa,transparent:true,depthWrite:false,blending:T.AdditiveBlending}));
      mesh.visible=false;scene.add(mesh);return {mesh,time:0};
    });
    this.shake=0;
  }
  reset() {
    this.particles.count=0;this.shake=0;
    for (const flash of this.flashes) flash.time=0;
    for (const wave of this.rings) wave.time=0;
  }
  event(e,n) {
    const c=n.cars[e.car];
    if (!c || Math.abs(gap(c.s,n.local.s))>140) return;
    const p=pointAt(c.s,c.x,this.temp),type=e.power;
    const wreck=e.kind==='wreck',impact=wreck||e.kind==='hit'||e.kind==='block';
    if (e.kind==='fire' && type==='barge') {
      for(const wave of this.rings) if (wave.time<=0) {
        wave.time=.52;wave.mesh.position.set(p.x,p.y+.56,p.z);
        wave.mesh.rotation.set(p.slope-Math.PI*.5,-p.yaw,0,'YXZ');break;
      }
      if (e.car===n.index) this.shake=.14;
    }
    if (!colors[type]) return;
    if (impact || e.kind==='pickup' || e.kind==='fire' && (type==='repair' || type==='barge')) {
      const color=wreck?flame:colors[type];
      this.particles.burst(p,color,(wreck?205:impact?65:32)*this.factor,wreck?1.65:1);
      if (wreck) this.particles.burst(p,spark,130*this.factor,1.52);
      if (impact && e.car===n.index) this.shake=wreck?.52:.28;
      for(const f of this.flashes) if(f.time<=0) {
        f.time=f.duration=wreck?.85:impact?.27:.25;f.size=wreck?18:impact?7:4;
        f.sprite.position.set(p.x,p.y+1,p.z);f.sprite.material.color.copy(color);break;
      }
    }
  }
  quality(level) {
    this.factor=level==='low'?.31:level==='medium'?.64:1;
    this.particles.limit=Math.ceil(this.factor*this.particles.capacity);
  }
  update(n,models,dt) {
    this.particles.count=engine.stepParticles(Math.min(this.particles.count,this.particles.limit),dt);
    this.field.update(n,this.factor<.5);
    this.shots.update(n,this.particles,this.factor);
    this.shake=Math.max(0,this.shake-dt);
    for(let i=0;i<this.flashes.length;i++) {
      const f=this.flashes[i];
      f.time-=dt;f.sprite.visible=f.time>0;
      if (f.sprite.visible) {
        f.sprite.scale.setScalar(f.size*(1.4-f.time/f.duration));f.sprite.material.opacity=f.time/f.duration;
      }
    }
    for(let i=0;i<this.rings.length;i++) {
      const wave=this.rings[i];wave.time-=dt;
      wave.mesh.visible=wave.time>0;
      if (wave.mesh.visible) {wave.mesh.scale.setScalar(.3+(.52-wave.time)*34);wave.mesh.material.opacity=wave.time*2;}
    }
    for(let i=0;i<n.cars.length;i++) {
      const model=models[i],c=n.cars[i];
      if (!model.root.visible || c.finish) continue;
      const p=model.frame;
      const yaw=p.yaw+c.slip,sin=Math.sin(yaw),cos=Math.cos(yaw);
      const rush=c.boost||c.driftBoost;
      if (this.factor>=.5 && c.v>26 && (model.local || gap(c.s,n.local.s)<56)) {
        storeCar(c);
        this.particles.count=engine.spray(this.particles.count,this.particles.limit,dt,this.factor);
      }
      if (c.drifting || c.wall || rush || c.hp<32) {
        for (let j=0;j<this.factor*Math.min(dt*60,2)*(rush?6:7);j++) {
          const side=c.wall?Math.sign(c.x):Math.random()<.5?1:-1;
          const offset=side*(rush?.74:1.03);
          const d=rush?2.63+Math.random()*1.27:1.57;
          const x=p.x+cos*offset-sin*d,z=p.z+sin*offset+cos*d;
          const speed=(rush?11:6)+Math.random()*8;
          const color=rush?jet:c.wall||c.drifting?Math.random()<.5?flame:spark:mist;
          this.particles.add(x,p.y+(rush?.27:.12),z,-sin*speed+side*(Math.random()*2),Math.random()*(rush?1:4),cos*speed,
            color,(rush?.155:color===mist?.74:.135)+Math.random()*.12,(rush?.23:.32)+Math.random()*.21,rush?2:10);
        }
      }
    }
    this.particles.commit();
  }
}
