import { VelocityPass } from './velocity.js';
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js';
import * as T from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createScenery } from './scenery.js';
import { engine, rig, storeCar } from './engine.js';
import { CarModel, prepareCars } from './car.js';
import { Effects } from './effects.js';
import { gap, clamp } from './track.js';
import { COLORS } from './physics.js';

function choose(renderer) {
  const gl=renderer.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info');
  const driver=ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):'';
  if (/SwiftShader|llvmpipe|UHD|Intel.*HD Graphics|Mali|Adreno/i.test(driver) || navigator.hardwareConcurrency<=4) return 'low';
  if (/RTX|GTX 16|Radeon RX|Apple M[2345]/i.test(driver) && innerWidth*innerHeight*devicePixelRatio**2<=9000000) return 'high';
  return 'medium';
}

export class RaceView {
  constructor(canvas,quality) {
    this.renderer=new T.WebGLRenderer({canvas,alpha:false,powerPreference:'high-performance',antialias:false});
    this.renderer.setClearColor(0x111739);
    this.renderer.shadowMap.type=T.PCFSoftShadowMap;
    this.scene=new T.Scene();
    this.camera=new T.PerspectiveCamera(58,innerWidth/innerHeight,.11,850);
    this.look=new T.Vector3();this.temp=new T.Vector3();this.anchor={};this.ahead={};
    this.models=[];
    this.effects=new Effects(this.scene);
    this.scenery=createScenery(this.scene);
    this.key=new T.DirectionalLight(0xdce6ff,2.02);
    this.key.shadow.mapSize.set(1024,1024);
    Object.assign(this.key.shadow.camera,{left:-23,right:23,top:23,bottom:-23,near:1,far:92});
    this.key.shadow.bias=-.0005;this.key.shadow.normalBias=.028;
    this.scene.add(this.key,this.key.target,new T.HemisphereLight(0xaac6ff,0x9375db,1.42));
    this.pink=new T.PointLight(0xff177d,58,12);
    this.blue=new T.PointLight(0x1b8aff,69,14);
    this.scene.add(this.pink,this.blue);
    this.composer=null;
    this.setQuality(quality);
  }
  async prepare() {
    await Promise.all([this.effects.field.prepare(),prepareCars(this.scene)]);
    this.models=Array.from({length:8},(_,i)=>new CarModel(this.scene,i===0));
    // Compile the actual grid before acknowledging the server's loading barrier.
    for (let i=0;i<this.models.length;i++) {
      this.models[i].setColor(COLORS[i]);
      this.models[i].root.position.set(i%2?3:-3,0,Math.floor(i/2)*7);
      this.models[i].dome.visible=false;
    }
    this.camera.position.set(0,3,28);this.camera.lookAt(0,1,0);
    this.camera.updateMatrixWorld();
    this.effects.particles.geometry.setDrawRange(0,0);
    await this.renderer.compileAsync(this.scene,this.camera);
    this.render({x:0,y:0,z:0,yaw:0,slope:0});
  }
  setQuality(level) {
    this.quality=level==='auto'?choose(this.renderer):level;
    const high=this.quality==='high',low=this.quality==='low';
    this.renderer.toneMapping=low?T.NoToneMapping:T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure=.91;
    this.renderer.shadowMap.enabled=high;
    this.key.castShadow=high;
    this.pink.visible=this.blue.visible=!low;
    this.scenery.road.quality(high);
    this.effects.quality(this.quality);
    if (this.composer) {
      for (const pass of this.composer.passes) pass.dispose?.();
      this.composer.dispose();this.composer=null;
    }
    this.velocity=null;
    if (!low) {
      const composer=this.composer=new EffectComposer(this.renderer);
      composer.addPass(new RenderPass(this.scene,this.camera));
      this.bloom=new UnrealBloomPass(new T.Vector2(innerWidth,innerHeight),high?.31:.21,high?.27:.19,high?.92:.96);
      composer.addPass(this.bloom);
      composer.addPass(new OutputPass());
      if (high) this.velocity=new VelocityPass();
      composer.addPass(this.velocity || new FXAAPass());
    }
    this.resize();
  }
  resize() {
    const w=innerWidth,h=innerHeight,high=this.quality==='high',low=this.quality==='low';
    const ratio=high?devicePixelRatio:Math.min(devicePixelRatio,low?Math.min(1,Math.max(.75,1152/w)):1.25);
    this.renderer.setPixelRatio(ratio);this.renderer.setSize(w,h,false);
    this.camera.aspect=w/h;this.camera.updateProjectionMatrix();
    this.scenery.screen.value=this.effects.particles.screen.value=h*ratio;
    if (this.composer) {
      this.composer.setPixelRatio(ratio);this.composer.setSize(w,h);
      if (!high) this.bloom.setSize(Math.round(w*ratio*.58),Math.round(h*ratio*.58));
    }
  }
  start(n) {
    this.effects.reset();
    this.camera.fov=55;
    this.lean=0;
    for(let i=0;i<8;i++) {
      const car=n.cars[i],model=this.models[i];
      model.root.visible=!!car;model.local=i===n.index;
      if (car) model.setColor(car.color);
    }
  }
  event(event,n) {this.effects.event(event,n);}
  project(i,out) {
    const p=this.models[i].frame;
    this.temp.set(p.x,p.y+2.33,p.z).project(this.camera);
    if (this.temp.z<0 || this.temp.z>=1 || Math.abs(this.temp.x)>1 || Math.abs(this.temp.y)>1) return false;
    out.x=Math.round((this.temp.x+1)*innerWidth*.5);
    out.y=Math.round((1-this.temp.y)*innerHeight*.5);
    return true;
  }
  draw(n,dt) {
    const c=n.local,low=this.quality==='low',v=clamp(c.v/76,0,1.3);
    for(let i=0;i<n.cars.length;i++) {
      const other=n.cars[i],d=gap(other.s,c.s);
      this.models[i].update(other,dt,n.time,low,d>-6 && d<(low?128:242) && (i===n.index || !other.finish),d);
    }
    this.effects.update(n,this.models,dt);
    const p=this.models[n.index].frame;
    const shake=this.effects.shake;
    storeCar(c);
    engine.chase(n.time,v,shake,Math.random()-.5,Math.random());
    const dx=Math.cos(p.yaw),dz=Math.sin(p.yaw);
    const camera=this.camera;
    camera.fov+=((rig[7]+(camera.aspect<1?16:0))-camera.fov)*(1-Math.exp(-dt*5.8));
    camera.updateProjectionMatrix();
    camera.position.set(rig[0],rig[1],rig[2]);
    this.look.set(rig[3],rig[4],rig[5]);
    camera.lookAt(this.look);
    this.lean+=(rig[6]-this.lean)*(1-Math.exp(-dt*5));
    camera.rotateZ(this.lean);
    camera.updateMatrixWorld();
    this.scenery.dome.position.copy(camera.position);
    this.key.position.set(p.x-12,p.y+28,p.z+14);
    this.key.target.position.set(p.x,p.y,p.z);
    if (!low) {
      const x=Math.sin(p.yaw),z=-Math.cos(p.yaw);
      this.blue.position.set(p.x-3.5*dx-1.2*x,p.y+3.4,p.z-3.5*dz-1.2*z);
      this.pink.position.set(p.x+4.8*dx+2*x,p.y+3.8,p.z+4.8*dz+2*z);
    }
    if(this.velocity){
      const rush=clamp((v-.52)*.48+(c.boost?.57:c.driftBoost?.21:0),0,1);
      this.velocity.intensity.value+=(rush-this.velocity.intensity.value)*(1-Math.exp(-dt*8));
    }
    this.render(p);
  }
  render(p) {
    this.scenery.inst.cull(this.camera,this.quality==='low');
    if (this.quality==='high') this.scenery.road.reflect(this.renderer,this.camera,p);
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene,this.camera);
  }
}
