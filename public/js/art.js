import * as T from 'three';

export function seeded(value) {
  return ()=>{value=(Math.imul(value,1664525)+1013904223)>>>0;return value/4294967296;};
}

export function texture(w,h,draw,srgb=true) {
  const c=document.createElement('canvas');
  c.width=w;c.height=h;
  draw(c.getContext('2d'),w,h);
  const map=new T.CanvasTexture(c);
  if (srgb) map.colorSpace=T.SRGBColorSpace;
  map.anisotropy=4;
  return map;
}

export const softLight=texture(128,128,ctx=>{
  const g=ctx.createRadialGradient(64,64,0,64,64,64);
  for (const [stop,a] of [[0,1],[.055,.87],[.16,.51],[.32,.24],[.63,.065],[1,0]]) g.addColorStop(stop,'rgba(255,255,255,'+a+')');
  ctx.fillStyle=g;ctx.fillRect(0,0,128,128);
});
export function glow(color,width,height=width,alpha=.85) {
  const sprite=new T.Sprite(new T.SpriteMaterial({map:softLight,color,opacity:alpha,transparent:true,blending:T.AdditiveBlending,depthWrite:false,fog:false}));
  sprite.scale.set(width,height,1);
  return sprite;
}
export function puddle(color,width,length,alpha=.5,add=true) {
  const m=new T.MeshBasicMaterial({map:softLight,color,opacity:alpha,transparent:true,depthWrite:false,blending:add?T.AdditiveBlending:T.NormalBlending});
  const mesh=new T.Mesh(new T.PlaneGeometry(width,length),m);
  mesh.rotation.x=-Math.PI/2;
  return mesh;
}
export function lightColor(hex,intensity=1) {
  return new T.Color(hex).multiplyScalar(intensity);
}

// Collect transforms by geometry/material pair. Flush once after scenery is built.
const unit=new T.BoxGeometry(1,1,1);
export class Instances {
  constructor(scene) {
    this.scene=scene;
    this.dummy=new T.Object3D();
    this.dummy.rotation.order='YXZ';
    this.groups=new Map();
    this.batches=[];
    this.cameraPos=new T.Vector3(Infinity,0,Infinity);
    this.forward=new T.Vector3();
    this.previous=new T.Vector3();
  }
  put(material,x,y,z,w,h,d,yaw=0,slope=0,roll=0,color=0xffffff,geometry=unit) {
    if (!this.groups.has(material)) this.groups.set(material,new Map());
    const group=this.groups.get(material);
    if (!group.has(geometry)) group.set(geometry,[]);
    const o=this.dummy;o.position.set(x,y,z);o.rotation.set(slope,-yaw,roll,'YXZ');o.scale.set(w,h,d);
    o.updateMatrix();
    group.get(geometry).push([o.matrix.clone(),color]);
  }
  bar(mat,a,b,width,depth,color) {
    const dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z;
    this.put(mat,(a.x+b.x)*.5,(a.y+b.y)*.5,(a.z+b.z)*.5,width,depth,Math.hypot(dx,dy,dz)+.024,Math.atan2(dx,-dz),Math.atan2(dy,Math.hypot(dx,dz)),0,color);
  }
  flush() {
    for (const [material,group] of this.groups) for (const [geometry,entries] of group) {
      const mesh=new T.InstancedMesh(geometry,material,entries.length);
      for (let i=0;i<entries.length;i++) {
        const [matrix,col]=entries[i];
        mesh.setMatrixAt(i,matrix);
        mesh.setColorAt(i,col.isColor?col:new T.Color(col));
      }
      // Keep immutable source arrays, then pack only the visible portion
      // into each GPU buffer when the camera leaves its current neighbourhood.
      mesh.frustumCulled=false;
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      mesh.instanceColor.setUsage(T.DynamicDrawUsage);
      const src=mesh.instanceMatrix.array.slice(),rgb=mesh.instanceColor.array.slice();
      const radius=new Float32Array(entries.length);
      for (let i=0;i<entries.length;i++) {
        const j=i*16;
        radius[i]=.55*Math.hypot(src[j],src[j+2],src[j+4],src[j+6],src[j+8],src[j+10]);
      }
      this.batches.push({mesh,src,rgb,radius});
      this.scene.add(mesh);
    }
    this.groups.clear();
  }
  cull(camera,low) {
    camera.getWorldDirection(this.forward);
    this.forward.y=0;this.forward.normalize();
    if (this.previous.dot(this.forward)>.997 && this.cameraPos.distanceToSquared(camera.position)<36 &&
        this.lastLow===low && this.aspect===camera.aspect) return;
    this.previous.copy(this.forward);
    this.cameraPos.copy(camera.position);
    this.lastLow=low;
    this.aspect=camera.aspect;
    const range=low?280:415;
    const fov=Math.tan((camera.fov+10)*Math.PI/360)*camera.aspect;
    const fx=this.forward.x,fz=this.forward.z;
    for (let b=0;b<this.batches.length;b++) {
      const {mesh,src,rgb,radius}=this.batches[b];
      const matrix=mesh.instanceMatrix.array,color=mesh.instanceColor.array;
      let count=0;
      for(let i=0;i<radius.length;i++) {
        const j=i*16;
        const dx=src[j+12]-camera.position.x,dz=src[j+14]-camera.position.z;
        const depth=fx*dx+fz*dz;
        const padding=radius[i]+12;
        if (depth < -padding || depth>range+padding || Math.abs(fz*dx-fx*dz)>fov*(depth+padding)+padding) continue;
        for(let k=0;k<16;k++) matrix[count*16+k]=src[j+k];
        color[count*3]=rgb[i*3];color[count*3+1]=rgb[i*3+1];color[count*3+2]=rgb[i*3+2];
        count++;
      }
      mesh.count=count;mesh.visible=count>0;
      mesh.instanceMatrix.needsUpdate=mesh.instanceColor.needsUpdate=true;
    }
  }
}

// One draw for all stationary additive streetlight coronas, even on Low.
export class Lamps {
  constructor() {this.coords=[];this.colors=[];this.radii=[];}
  add(x,y,z,color,size) {
    const col=color.isColor?color:new T.Color(color);
    this.coords.push(x,y,z);this.colors.push(col.r,col.g,col.b);this.radii.push(size);
  }
  build(scene) {
    const geom=new T.BufferGeometry();
    geom.setAttribute('position',new T.Float32BufferAttribute(this.coords,3));
    geom.setAttribute('tint',new T.Float32BufferAttribute(this.colors,3));
    geom.setAttribute('radius',new T.Float32BufferAttribute(this.radii,1));
    const mat=new T.ShaderMaterial({
      transparent:true,depthWrite:false,blending:T.AdditiveBlending,
      uniforms:{screen:{value:innerHeight},disc:{value:softLight}},
      vertexShader:`
        attribute vec3 tint;
        attribute float radius;
        varying vec3 col;
        uniform float screen;
        void main(){
          vec4 p=modelViewMatrix*vec4(position,1.);
          col=tint*(1.-smoothstep(55.,270.,-p.z));
          gl_Position=projectionMatrix*p;
          gl_PointSize=clamp(screen*radius/max(1.,-p.z),1.,230.);
        }`,
      fragmentShader:`
        varying vec3 col;
        uniform sampler2D disc;
        void main(){
          gl_FragColor=vec4(col,texture2D(disc,gl_PointCoord).a*.56);
          #include <colorspace_fragment>
        }`
    });
    const points=new T.Points(geom,mat);points.renderOrder=1;scene.add(points);
    return mat.uniforms.screen;
  }
}

export function sky(scene) {
  const rng=seeded(27);
  const panorama=new T.TextureLoader().load('/assets/skyline.png');
  panorama.colorSpace=T.SRGBColorSpace;
  panorama.wrapS=T.MirroredRepeatWrapping;
  panorama.anisotropy=4;
  const mat=new T.ShaderMaterial({
    uniforms:{skyline:{value:panorama}},side:T.BackSide,depthWrite:false,
    vertexShader:`
      varying vec3 vRay;
      void main(){
        vRay=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      uniform sampler2D skyline;
      varying vec3 vRay;
      void main(){
        vec3 ray=normalize(vRay);
        float azimuth=atan(ray.x,-ray.z);
        vec2 uv=vec2(azimuth*.63662+.343,asin(clamp(ray.y,-1.,1.))*1.77+.229);
        vec3 city=texture2D(skyline,uv).rgb*1.36;
        float power=1.-smoothstep(.84,1.2,uv.y);
        vec3 tint=mix(vec3(.002,.006,.037),city,power);
        tint=mix(vec3(.005,.008,.033),tint,smoothstep(-.15,.03,uv.y));
        gl_FragColor=vec4(tint,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const dome=new T.Mesh(new T.SphereGeometry(640,36,20),mat);dome.renderOrder=-20;
  const stars=new Float32Array(1600*3);
  for(let i=0;i<stars.length;i+=3) {
    const a=rng()*Math.PI*2, lat=rng()*1.4+.1;
    stars[i]=Math.cos(a)*Math.cos(lat)*510;
    stars[i+1]=Math.sin(lat)*510;
    stars[i+2]=Math.sin(a)*Math.cos(lat)*510;
  }
  const starField=new T.BufferGeometry();
  starField.setAttribute('position',new T.BufferAttribute(stars,3));
  dome.add(new T.Points(starField,new T.PointsMaterial({color:0xb8d2ff,size:.78,sizeAttenuation:false,transparent:true,opacity:.62,fog:false,depthWrite:false})));
  scene.add(dome);
  return dome;
}

