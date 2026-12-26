import { exhaust } from './exhaust.js';
import { distanceKit } from './distance-kit.js';
import { makeAero } from './aero.js';
import * as T from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { glow, puddle, texture, lightColor } from './art.js';
import { pointAt } from './track.js';
import { BRAKE } from './physics.js';
import { storeCar, engine, rig } from './engine.js';

// See CREDITS.md. All cars share the same three geometry sets, lighting probe
// and trim. An independent clear-coat material carries each driver's paint.
const geometry=[{},{},{}];
const shared={};
export async function prepareCars(scene) {
  const [binary,hdr]=await Promise.all([
    fetch('/assets/apex.bin').then(r=>r.arrayBuffer()),
    new HDRLoader().loadAsync('/assets/shanghai.hdr')
  ]);
  const size=new DataView(binary).getUint32(0,true);
  const entries=JSON.parse(new TextDecoder().decode(new Uint8Array(binary,4,size)));
  const base=4+size;
  for(const [key,level,count,start,indexStart,indexCount] of entries) {
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.BufferAttribute(new Float32Array(binary,base+start,count*3),3));
    geo.setAttribute('normal',new T.BufferAttribute(new Int16Array(binary,base+start+count*12,count*3),3,true));
    geo.setIndex(new T.BufferAttribute(new Uint32Array(binary,base+indexStart,indexCount),1));
    geo.computeBoundingSphere();
    geometry[level][key]=geo;
  }
  hdr.mapping=T.EquirectangularReflectionMapping;
  scene.environment=hdr;
  scene.environmentIntensity=.27;
  shared.kit=makeAero();
  shared.distance=distanceKit(geometry[2],shared.kit);
  const finish=(color,metalness,roughness,clearcoat=0)=>new T.MeshPhysicalMaterial({
    color,metalness,roughness,clearcoat,clearcoatRoughness:.115
  });
  shared.trim=finish(0x131420,.52,.34);
  shared.glass=finish(0x192447,.63,.106,.95);
  shared.carbon=finish(0x202637,.5,.23,.56);
  shared.head=new T.MeshBasicMaterial({color:lightColor(0xb2e9ff,4.1)});
  shared.tail=new T.MeshBasicMaterial({color:lightColor(0xff153a,5.4)});
  shared.wheelRim=finish(0xbfc4d2,.88,.2);
  shared.wheelTire=finish(0x0e0f16,.02,.64);
  shared.wheelCaliper=finish(0xf33117,.3,.26);
  shared.plate=new T.MeshBasicMaterial({map:texture(416,115,ctx=>{
    ctx.fillStyle='#0c0d19';ctx.fillRect(0,0,416,115);ctx.strokeStyle='#bfcaff';ctx.lineWidth=7;ctx.strokeRect(1,1,414,113);
    ctx.fillStyle='white';ctx.font='italic 800 74px Kanit,sans-serif';ctx.textAlign='center';ctx.fillText('NIGHTSHIFT',208,81,373);
  })});
  shared.paint=finish(0xffffff,.58,.235,.85);
  // Long reflected strips travel across the clear coat under the light rails.
  for (const material of [shared.paint,shared.glass,shared.carbon]) {
    material.onBeforeCompile=shader=>{
      shader.vertexShader='varying vec3 worldPaint;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        worldPaint=(modelMatrix*vec4(position,1.)).xyz;
      `);
      shader.fragmentShader='varying vec3 worldPaint;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
        vec3 ray=reflect(-normalize(vViewPosition),normal);
        float horizon=pow(max(.0,1.-abs(ray.y+.12)),9.);
        float beams=pow(max(.0,1.-abs(ray.y-.35)),34.)*.78;
        float side=pow(1.-max(.0,dot(normal,normalize(vViewPosition))),2.2);
        vec3 neon=mix(vec3(.005,.26,.72),vec3(.73,.009,.32),smoothstep(-.6,.6,ray.x));
        outgoingLight+=neon*(horizon*.16+beams*.63+side*.18);
        vec3 worldRay=inverseTransformDirection(ray,viewMatrix);
        vec2 reflected=worldPaint.xz+worldRay.xz*(5.8/max(.17,worldRay.y));
        vec2 cell=abs(fract(reflected/vec2(19.,23.))-.5);
        float crossing=max(1.-smoothstep(.018,.062,cell.x),1.-smoothstep(.018,.062,cell.y));
        float fresnel=.035+.22*side;
        outgoingLight+=vec3(.54,.77,1.)*crossing*smoothstep(.02,.68,worldRay.y)*fresnel;
        #include <opaque_fragment>
      `);
    };
  }
  shared.shadowMap=texture(128,128,ctx=>{
    const g=ctx.createRadialGradient(64,64,15,64,64,64);
    g.addColorStop(0,'white');g.addColorStop(.53,'#ffffffdd');g.addColorStop(1,'#ffffff00');
    ctx.fillStyle=g;ctx.fillRect(0,0,128,128);
  });
}

export class CarModel {
  constructor(scene,local=false) {
    this.root=new T.Group();this.body=new T.Group();this.root.add(this.body);
    this.frame={};this.local=local;this.wheels=[];this.level=-1;
    this.parts=[];this.paint=shared.paint.clone();this.paint.onBeforeCompile=shared.paint.onBeforeCompile;
    this.rear=shared.tail.clone();
    this.kit=shared.kit.clone();this.body.add(this.kit);
    this.distance=shared.distance.clone();this.distance.visible=false;this.body.add(this.distance);
    this.fineParts=[];this.pools=[];
    const part=(group,kind,mat=shared[kind])=>{
      const mesh=new T.Mesh(geometry[1][kind],mat);
      mesh.castShadow=kind==='shell'||kind==='carbon';
      this.parts.push({kind,mesh});group.add(mesh);
      if (kind==='glass'||kind==='carbon'||kind==='trim') this.fineParts.push(mesh);
    };
    part(this.body,'shell',this.paint);
    part(this.body,'tail',this.rear);
    for(const kind of ['glass','trim','carbon','head']) part(this.body,kind);
    for (const side of [-1,1]) for (const z of [-1.25,1.548]) {
      const wheel=new T.Group();
      wheel.position.set(side*.983,.368,z);wheel.rotation.order='YXZ';
      wheel.scale.x=-side;
      for(const key of ['wheelRim','wheelTire','wheelCaliper']) part(wheel,key);
      this.root.add(wheel);this.wheels.push(wheel);
    }
    const plate=new T.Mesh(new T.PlaneGeometry(.55,.151),shared.plate);
    plate.position.set(0,.248,2.157);plate.rotation.x=-.08;this.body.add(plate);this.fineParts.push(plate);
    const shade=puddle(0x000000,3.95,6.5,1.13,false);
    shade.material.map=shared.shadowMap;
    shade.position.y=.047;shade.renderOrder=2;this.root.add(shade);
    this.under=puddle(0x159fff,3.87,6.18,.42);
    this.under.material.map=shared.shadowMap;this.under.position.y=.065;this.under.renderOrder=1;
    this.root.add(this.under);
    this.tails=[];this.flames=[];
    for (const side of [-1,1]) {
      const tail=glow(0xff072f,2.36,.44,.71);tail.position.set(side*.741,.649,2.224);
      this.body.add(tail);this.tails.push(tail);
      const beam=puddle(0x8cc8ff,3.9,16,.39);beam.position.set(side*.88,.12,-6.55);this.root.add(beam);
      const red=puddle(0xff053e,1.95,8.4,.64);
      red.position.set(side*.58,.074,2.55);red.renderOrder=3;this.root.add(red);this.pools.push(red,beam);
      const flame=new T.Group();
      flame.add(exhaust(side));
      const flare=glow(0x1268ff,1.86,1.33,.9);flare.position.z=.21;flame.add(flare);
      flame.position.set(side*.742,.265,2.21);this.body.add(flame);this.flames.push(flame);
    }
    this.dome=new T.Mesh(new T.SphereGeometry(1,28,18),new T.ShaderMaterial({
      transparent:true,blending:T.AdditiveBlending,depthWrite:false,side:T.DoubleSide,
      uniforms:{tick:{value:0},tint:{value:new T.Color(0x935cff)}},
      vertexShader:`
        varying vec3 n; varying vec3 v; varying vec2 coord;
        void main() {
          vec4 p=modelViewMatrix*vec4(position,1.);
          n=normalize(normalMatrix*normal);v=-p.xyz;coord=uv;
          gl_Position=projectionMatrix*p;
        }`,
      fragmentShader:`
        uniform float tick; uniform vec3 tint;
        varying vec3 n; varying vec3 v; varying vec2 coord;
        void main() {
          float rim=pow(1.-abs(dot(normalize(n),normalize(v))),2.7);
          float sweep=smoothstep(.91,1.,sin(coord.y*58.+tick*6.));
          gl_FragColor=vec4(tint,.045+rim*.69+.046*sweep);
          #include <colorspace_fragment>
        }`
    }));
    this.dome.scale.set(1.86,1.75,3.16);this.dome.position.y=.48;this.root.add(this.dome);
    scene.add(this.root);
  }
  setColor(color) {
    this.paint.color.set(color);
    this.under.material.color.set(color==='#e9f2ff'?0x079dff:color);
  }
  update(c,dt,t,low,near,distance) {
    const p=pointAt(c.s,c.x,this.frame);
    this.root.visible=!c.wreck && !c.disconnected && near;
    if (!this.root.visible) return;
    const lod=this.local?(low?1:0):distance<12 && !low?1:2;
    if (this.level!==lod) {
      this.level=lod;
      for (const part of this.parts) part.mesh.geometry=geometry[lod][part.kind];
    }
    storeCar(c);
    engine.chassis(t,c.input);
    this.root.position.set(p.x,p.y+.035,p.z);
    this.root.rotation.set(p.slope,-p.yaw+rig[8],0,'YXZ');
    this.body.rotation.z=rig[9];
    this.body.rotation.x=rig[10];
    this.rear.color.copy(shared.tail.color).multiplyScalar(c.input&BRAKE?1.73:1);
    const simplified=!this.local && distance>(low?8:22);
    this.distance.visible=simplified;
    this.kit.children[0].visible=!simplified;
    this.kit.children[1].visible=this.kit.children[3].visible=lod!==2;
    for (let k=0;k<this.fineParts.length;k++) this.fineParts[k].visible=!simplified;
    for (let k=0;k<this.pools.length;k++) this.pools[k].visible=distance<(low?23:65);
    this.under.visible=distance<55;
    this.paint.emissive.setHex(c.spin && Math.floor(t*18)%2?0x651123:0x01030a);
    this.dome.visible=!!(c.shield||c.invincible);
    if (this.dome.visible) {
      this.dome.material.uniforms.tick.value=t;
      this.dome.material.uniforms.tint.value.setHex(c.shield?0x9152ff:0x27fcff);
    }
    for (let i=0;i<4;i++) {
      const wheel=this.wheels[i];
      wheel.visible=!simplified;wheel.rotation.x-=c.v*dt/.38;
      if(i%2===0) wheel.rotation.y=rig[11];
    }
    for(let i=0;i<2;i++) {
      this.tails[i].material.opacity=c.input&BRAKE?1.28:low?.9:.55;
      const flame=this.flames[i];
      flame.visible=!!(c.boost || c.driftBoost);
      if (flame.visible) {
        flame.scale.z=(c.boost?1.93:.88)*(.96+.13*Math.sin(t*71+i));
        flame.children[0].material.uniforms.clock.value=t;
      }
    }
  }
}
