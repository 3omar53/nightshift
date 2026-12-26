import * as T from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { LENGTH, HALF_WIDTH, pointAt } from './track.js';
import { texture, seeded } from './art.js';

function asphalt() {
  const rng=seeded(219);
  const map=texture(1024,2048,(ctx,w,h)=>{
    const pixels=ctx.createImageData(w,h);
    for(let i=0;i<pixels.data.length;i+=4) {
      const n=(rng()+rng()+rng())*18;
      pixels.data[i]=n+1;pixels.data[i+1]=n+5;pixels.data[i+2]=n+16;pixels.data[i+3]=255;
    }
    ctx.putImageData(pixels,0,0);
    for (let i=0;i<950;i++) {
      ctx.fillStyle=rng()>.3?'#04091b12':'#44568d16';
      ctx.fillRect(rng()*w,rng()*h,1+rng()*8,rng()*420);
    }
    // Lane seams, patched asphalt, tyre scuffs and painted markings.
    for (let i=0;i<70;i++) {
      ctx.fillStyle='#070e1c21';ctx.fillRect(rng()*w,rng()*h,rng()*96,rng()*160);
    }
    for(let i=1;i<3;i++) {
      const x=Math.round(i*w/3);
      ctx.fillStyle='#09091c80';ctx.fillRect(x+13,0,1,h);
      ctx.fillStyle='#cdd6f4';
      for (let y=0;y<h;y+=512) ctx.fillRect(x-4,y+52,8,174);
    }
    for (let i=0;i<2;i++) {
      ctx.fillStyle='#ebeaff';ctx.fillRect(i?w-46:38,0,8,h);
      ctx.fillStyle='#9fa8be';ctx.fillRect(i?w-60:57,0,3,h);
      for (let j=0;j<32;j++) {
        ctx.fillStyle=j%2?'#111735':'#62708b';
        ctx.fillRect(i?w-30:0,j*64,30,64);
      }
    }
    for(let i=0;i<16000;i++){
      ctx.fillStyle='#04071773';ctx.fillRect(rng()*w,rng()*h,1+rng()*3,1+rng()*3);
    }
  });
  map.wrapT=map.wrapS=T.RepeatWrapping;
  map.anisotropy=8;
  return map;
}
function ribbon() {
  const points=[],uvs=[],indices=[],n=Math.ceil(LENGTH/1.95);
  for(let i=0;i<=n;i++) {
    for (const side of [-1,1]) {
      const p=pointAt(i/n*LENGTH,side*(HALF_WIDTH+.16));
      points.push(p.x,p.y,p.z);
      uvs.push((side+1)*.5,i/n*48);
    }
    const k=i*2;
    if (i<n) indices.push(k,k+1,k+2,k+1,k+3,k+2);
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(points,3));
  geo.setAttribute('uv',new T.Float32BufferAttribute(uvs,2));
  geo.setIndex(indices);geo.computeVertexNormals();
  return geo;
}

export class Road {
  constructor(scene,skyline) {
    this.scene=scene;
    const loader=new T.TextureLoader();
    const maps=['diff','nor_gl','rough'].map(name=>{
      const map=loader.load('/assets/asphalt-'+name+'.jpg');
      map.wrapS=map.wrapT=T.RepeatWrapping;
      map.repeat.set(4.55,9.8);
      map.anisotropy=4;
      return map;
    });
    this.material=new T.MeshPhongMaterial({map:asphalt(),normalMap:maps[1],normalScale:new T.Vector2(.31,.31),
      color:0x929fc1,specular:0x364568,shininess:68});
    this.mesh=new T.Mesh(ribbon(),this.material);
    this.mesh.receiveShadow=true;scene.add(this.mesh);
    this.uniforms={
      surfaceColor:{value:maps[0]},surfaceRough:{value:maps[2]},urban:{value:skyline},
      reflection:{value:null},wetness:{value:0},mirrorProjection:{value:new T.Matrix4()},
      noiseTile:{value:texture(256,256,(ctx,w,h)=>{
        const rng=seeded(4035);
        const pixels=ctx.createImageData(w,h);
        for(let i=0;i<pixels.data.length;i+=4) {
          pixels.data[i]=rng()*255;pixels.data[i+1]=rng()*255;
          pixels.data[i+2]=rng()*255;pixels.data[i+3]=255;
        }
        ctx.putImageData(pixels,0,0);
      },false)}
    };
    this.uniforms.noiseTile.value.wrapS=this.uniforms.noiseTile.value.wrapT=T.RepeatWrapping;
    this.inverse=new T.Matrix4();
    this.material.onBeforeCompile=shader=>{
      Object.assign(shader.uniforms,this.uniforms);
      shader.vertexShader='varying vec4 mirrored; uniform mat4 mirrorProjection;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        mirrored=mirrorProjection*vec4(position,1.);
      `);
      shader.fragmentShader=`
        varying vec4 mirrored;
        uniform sampler2D noiseTile;
        uniform sampler2D surfaceColor;
        uniform sampler2D surfaceRough;
        uniform sampler2D urban;
        uniform sampler2D reflection;
        uniform float wetness;
        `+shader.fragmentShader.replace('#include <emissivemap_fragment>',`
        #include <emissivemap_fragment>
        vec2 u=vMapUv;
        vec2 roadUV=u*vec2(4.55,9.8);
        vec3 asphalt=texture2D(surfaceColor,roadUV).rgb;
        float rough=texture2D(surfaceRough,roadUV).r;
        diffuseColor.rgb*=.56+asphalt*1.06;
        vec3 speck=texture2D(noiseTile,u*vec2(2.45,8.)).rgb;
        vec3 patchy=texture2D(noiseTile,u*vec2(.055,.12)).rgb;
        vec2 perturb=(speck.rg-.5)*vec2(.003,.022)+(patchy.rg-.5)*vec2(.004,.041);
        perturb+=vec2(normal.x,normal.y-1.)*vec2(.09,.28);
        float across=(u.x-.5)*2.+perturb.x*5.;
        float edge=abs(across);
        float lum=clamp(.81+(asphalt.r-rough)*.72+speck.x*.46,.32,1.21);
        vec3 roadside=mix(vec3(.008,.23,.52),vec3(.54,.012,.24),smoothstep(-.2,.2,across));
        float lamp=pow(.5+.5*cos((u.y*2.+.21)*6.283+perturb.y*9.),3.);
        float sheen=pow(edge,4.)*.41+pow(edge,1.6)*lamp*.17;
        vec3 spec=roadside*sheen+vec3(.057,.072,.165)*(1.-edge)*(.42+lamp*.85);
        vec3 ray=inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
        vec2 cityUV=vec2(atan(ray.x,-ray.z)*.63662+.343,ray.y*.48+.181);
        vec3 city=texture2D(urban,cityUV+perturb*vec2(.42,1.)).rgb;
        spec=spec*.86+vec3(.003,.008,.021)+city*(.145+.24*patchy.r);
        vec3 strip=mix(vec3(.017,.24,.73),vec3(.75,.008,.19),smoothstep(-.2,.2,across));
        spec+=strip*pow(max(0.,1.-abs(edge-.826+perturb.y)*3.3),6.)*.44;
        if (wetness>.1) {
          vec2 mirrorUv=mirrored.xy/mirrored.w+perturb;
          vec3 mirroredLight=texture2D(reflection,mirrorUv).rgb;
          mirroredLight+=texture2D(reflection,mirrorUv+vec2(.002,.014)).rgb;
          mirroredLight+=texture2D(reflection,mirrorUv-vec2(.002,.014)).rgb;
          spec=spec*.35+min(vec3(.92),mirroredLight*.104)*(.56+patchy.b);
        }
        totalEmissiveRadiance+=spec*lum;
      `);
    };
  }
  quality(high) {
    this.uniforms.wetness.value=high?1:0;
    if (high && !this.mirror) {
      // Only the tangent plane beneath the local car is mirrored. A roughness
      // texture breaks the projected image into rain-slick patches.
      this.mirror=new Reflector(new T.PlaneGeometry(1,1),{textureWidth:1024,textureHeight:576,multisample:0,clipBias:.001});
      this.uniforms.reflection.value=this.mirror.getRenderTarget().texture;
    } else if (!high && this.mirror) {
      this.mirror.dispose();this.mirror.geometry.dispose();this.mirror=null;
      this.uniforms.reflection.value=null;
    }
  }
  reflect(renderer,camera,p) {
    if (!this.mirror) return;
    const mirror=this.mirror;
    mirror.position.set(p.x,p.y-.04,p.z);
    mirror.rotation.set(p.slope-Math.PI/2,-p.yaw,0,'YXZ');
    mirror.updateMatrixWorld();
    this.mesh.visible=false;
    mirror.onBeforeRender(renderer,this.scene,camera);
    this.mesh.visible=true;
    this.inverse.copy(mirror.matrixWorld).invert();
    this.uniforms.mirrorProjection.value.copy(mirror.material.uniforms.textureMatrix.value).multiply(this.inverse);
  }
}
