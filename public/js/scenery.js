import * as T from 'three';
import { HALF_WIDTH, GATES, LENGTH, bendAt, pointAt } from './track.js';
import { Instances, Lamps, lightColor, seeded, sky, texture } from './art.js';
import { Road } from './road.js';

const blue=lightColor(0x14cfff,2.1),pink=lightColor(0xff197c,2.3);
const white=lightColor(0xbce9ff,1.85),purple=lightColor(0x8657ff,2),red=lightColor(0xff183e,3.5);
const plane=new T.PlaneGeometry(1,1);
const metal=new T.MeshPhongMaterial({color:0xb1b9e3,specular:0x425c99,shininess:22});
const lit=new T.MeshBasicMaterial({color:0xffffff});
const signCache=new Map();

function sign(label,style,accent='#42edff') {
  const key=label+style+accent;
  if (signCache.has(key)) return signCache.get(key);
  const flag=style==='gate',arrow=style==='arrow';
  const map=texture(flag?1024:512,flag?128:256,(ctx,w,h)=>{
    const gradient=ctx.createLinearGradient(0,0,w,h);
    gradient.addColorStop(0,'#090c25');gradient.addColorStop(.5,style==='ad'?accent:'#242456');gradient.addColorStop(1,'#060927');
    ctx.fillStyle=gradient;ctx.fillRect(0,0,w,h);
    ctx.fillStyle=accent;
    ctx.fillRect(0,0,w,5);ctx.fillRect(0,h-5,w,5);
    if (arrow) {
      if (label==='<') {ctx.translate(w,0);ctx.scale(-1,1);}
      ctx.fillStyle=accent;
      ctx.shadowBlur=20;ctx.shadowColor=accent;
      for (let x=-10;x<w;x+=175) {
        ctx.beginPath();ctx.moveTo(x,23);ctx.lineTo(x+88,23);ctx.lineTo(x+168,128);
        ctx.lineTo(x+88,233);ctx.lineTo(x,233);ctx.lineTo(x+82,128);ctx.fill();
      }
      return;
    }
    if (flag) {
      if (label==='FINISH') for (let j=0;j<4;j++) for(let k=0;k<7;k++) {
        ctx.fillStyle=(j+k)%2?'#ecf7ff':'#090a22';
        ctx.fillRect(22+31*k,j*30+4,31,30);ctx.fillRect(w-239+31*k,j*30+4,31,30);
      } else for(let i=0;i<5;i++) {
        ctx.save();ctx.transform(1,0,-.24,1,0,0);
        ctx.fillRect(52+i*30,24,16,80);ctx.fillRect(w-158+i*30,24,16,80);ctx.restore();
      }
    } else {
      ctx.save();ctx.globalAlpha=.33;ctx.fillStyle='#03071f';ctx.transform(1,0,-.28,1,0,0);
      for (let i=0;i<12;i++) ctx.fillRect(i*64,0,18,h);
      ctx.restore();
      ctx.fillStyle='#ffffff';ctx.fillRect(28,33,68,7);ctx.fillRect(w-96,h-40,68,7);
    }
    ctx.fillStyle='#ffffff';
    ctx.font='italic 800 '+(flag?109:103)+'px Kanit, sans-serif';
    ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.shadowBlur=12;ctx.shadowColor='#000030';
    ctx.fillText(label,w*.5,h*.54,w*(flag?.62:.9));
    ctx.fillStyle='#00011938';ctx.shadowBlur=0;
    for(let y=0;y<h;y+=5) ctx.fillRect(0,y,w,1);
  });
  const mat=new T.MeshBasicMaterial({map,color:lightColor(0xffffff,1.03),side:style==='ad'?T.FrontSide:T.DoubleSide});
  signCache.set(key,mat);return mat;
}

function facade() {
  const windows=new T.TextureLoader().load('/assets/facade.png');
  windows.colorSpace=T.SRGBColorSpace;
  windows.anisotropy=4;
  windows.wrapS=windows.wrapT=T.RepeatWrapping;
  const mat=new T.MeshBasicMaterial({map:windows});
  mat.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader.replace('#include <uv_vertex>',`
      #include <uv_vertex>
      vec3 dims=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
      float span=abs(normal.x)>.5?dims.z:dims.x;
      vMapUv=uv*vec2(span/43.,dims.y/57.)+instanceMatrix[3].xz*.2;
    `);
    shader.vertexShader=shader.vertexShader.replace('#include <color_vertex>',`
      #include <color_vertex>
      vColor.rgb*=normal.y>.5?.045:(.58+.37*abs(normal.z))*(.62+.58*uv.y);
    `);
  };
  return mat;
}

function skyline(inst,lamps) {
  const random=seeded(571);
  const glass=facade();
  const centre=[];
  for(let s=0;s<LENGTH;s+=11) centre.push(pointAt(s));
  const accents=[blue,purple,pink,white,lightColor(0xff643d,1.9)];
  const panels=[['NIGHTSHIFT','#6a13fa'],['NOVA  //','#d11175'],['SPEED','#0061ff'],['KAIRO','#fb275a'],['NX–8','#1259f2'],['DRIFT','#9026eb']];
  for(let gx=-340;gx<1040;gx+=36) for(let gz=-570;gz<690;gz+=36) {
    if (random()<.57) continue;
    const x=gx+random()*9,z=gz+random()*9;
    let closest=Infinity,at=0;
    for(let i=0;i<centre.length;i++) {
      const p=centre[i],d=(p.x-x)**2+(p.z-z)**2;
      if (d<closest) {closest=d;at=i*11;}
    }
    closest=Math.sqrt(closest);
    if (closest>136 || closest<35 || (at>570 && at<1150 && closest<112) || (at>1490 && at<1950 && closest<85)) continue;
    const tall=closest>86?.49:.29;
    const w=15+random()*14,d=14+random()*12,h=13+Math.pow(random(),1.72)*165*tall;
    const tint=lightColor([0x93b0ff,0xa1ddff,0xdacbff,0x7ecdff,0xffa7ff,0xffedf0][Math.floor(random()*6)],2.25);
    const neon=accents[Math.floor(random()*accents.length)];
    inst.put(glass,x,h/2-12,z,w,h+12,d,0,0,0,tint);
    if (random()<.72) {
      inst.put(glass,x,h+1,z,w*.68,15,d*.69,0,0,0,tint);
      inst.put(metal,x,h+9,z,w*.5,1,d*.5,0,0,0,0x333661);
    }
    if (random()<.54) {
      inst.put(lit,x,h-5.9,z,w+.2,.5,d+.2,0,0,0,neon);
      if (random()<.5) for(let i=1;i<=3;i++) inst.put(lit,x,h-5.9-i*1.5,z,w+.2,.2,d+.2,0,0,0,neon);
    }
    if (random()<.55) {
      for(const side of [-1,1]) {
        inst.put(lit,x+side*(w*.5-.18),h*.5-5,z+side*d*.4,w*.036,h-6,.88,0,0,0,neon);
        inst.put(lit,x+side*w*.412,h*.58-4,z+side*(d*.5-.18),w*.034,h*.63,.5,0,0,0,neon);
      }
    }
    if (h>75 && random()>.45) {
      inst.put(metal,x,h+17,z,.5,24,.5,0,0,0,0x293959);
      inst.put(lit,x,h+29,z,.7,1.35,.7,0,0,0,red);
      lamps.add(x,h+29,z,red,6);
    }
    if (closest<102 && random()<.64) {
      const p=pointAt(at),ad=panels[Math.floor(random()*panels.length)];
      const xside=Math.abs(x-p.x)>Math.abs(z-p.z);
      const nx=xside?Math.sign(p.x-x):0,nz=xside?0:Math.sign(p.z-z);
      const centerX=x+nx*(w*.5+.24),centerZ=z+nz*(d*.5+.24);
      const width=(xside?d:w)*.92;
      inst.put(sign(ad[0],'ad',ad[1]),centerX,17,centerZ,width,width*.56,1,Math.atan2(-nx,nz),0,0,0xffffff,plane);
    }
  }
}

// A lattice communications tower overlooks the back straight.
function tower(inst,lamps,x,z) {
  for (let i=0;i<13;i++) {
    const r=16*Math.pow(1-i/14,2)+1.15,next=16*Math.pow(1-(i+1)/14,2)+1.15,y=i*10;
    const col=i>8 && i%2?white:pink;
    for(let side=0;side<4;side++) {
      const a=(side+.5)*Math.PI/2,b=a+Math.PI/2;
      const start={x:x+Math.sin(a)*r,y,z:z+Math.cos(a)*r};
      inst.bar(lit,start,{x:x+Math.sin(a)*next,y:y+10,z:z+Math.cos(a)*next},.76,.76,col);
      inst.bar(lit,start,{x:x+Math.sin(b)*next,y:y+10,z:z+Math.cos(b)*next},.26,.26,col);
    }
    if (i===6||i===10) {
      inst.put(lit,x,y,z,r*2.7,3.5,r*2.7,0,0,0,white);
      inst.put(metal,x,y,z,r*2.85,2.2,r*2.85,0,0,0,0x4b3f82);
    }
  }
  inst.put(lit,x,140,z,.84,22,.84,0,0,0,white);
  lamps.add(x,151,z,red,12);
}

function gate(inst,lamps,index) {
  const s=index*LENGTH/GATES;
  const p=pointAt(s),neon=index?blue:pink;
  for(const side of [-1,1]) {
    const a=pointAt(s,side*11.75);
    inst.put(metal,a.x,a.y+4.4,a.z,1.16,10,1.3,a.yaw,0,0,0x343960);
    inst.put(lit,a.x,a.y+4.2,a.z,1.24,8.4,.8,a.yaw,0,0,neon);
    lamps.add(a.x,a.y+6.8,a.z,neon,6.7);
  }
  const y=p.y+8.55;
  inst.put(metal,p.x,y,p.z,25.2,3.37,1.16,p.yaw,0,0,0x282c53);
  for(const up of [-1.55,1.55]) inst.put(lit,p.x,y+up,p.z,25.6,.16,1.3,p.yaw,0,0,neon);
  const front=pointAt(s-.69);
  const name=index?'CHECKPOINT  0'+index:'FINISH';
  inst.put(sign(name,'gate',index?'#24ddff':'#ff3687'),front.x,y,front.z,24.8,2.84,1,p.yaw,0,0,0xffffff,plane);
  if (!index) {
    for(let j=0;j<3;j++) for(let i=0;i<32;i++) {
      const a=pointAt((j-1)*.67,(i-15.5)*.67);
      inst.put(lit,a.x,a.y+.018,a.z,.68,.023,.68,a.yaw,a.slope,0,(i+j)%2?0xe2e7ff:0x080a19);
    }
    for (let k=0;k<8;k++) {
      const s=-5-Math.floor(k/2)*7-(k%2)*2,x=k%2?3.2:-3.2;
      const a=pointAt(s+2.64,x);
      inst.put(lit,a.x,a.y+.02,a.z,3.45,.024,.15,a.yaw,a.slope,0,0xc2ccda);
      for (const side of [-1,1]) {
        const b=pointAt(s+1.92,x+side*1.65);
        inst.put(lit,b.x,b.y+.02,b.z,.15,.024,1.46,b.yaw,b.slope,0,0xc2ccda);
      }
    }
  }
}

// Rain-streaked crash barrier panels, with bolted joints and a band of
// reflected light directly below the neon rails. Two draw calls for both sides.
function guardrail(glowColor) {
  const random=seeded(212);
  const map=texture(512,256,(ctx,w,h)=>{
    const image=ctx.createImageData(w,h);
    const pits=new Float32Array(w);
    for (let x=0;x<w;x++) pits[x]=random()<.04?random()*21:random()*5;
    for (let i=0;i<w*h;i++) {
      const x=i%w,y=Math.floor(i/w);
      const chip=random()<.021?random()*49:0;
      const brightness=126+(random()+random()-1)*34-pits[x]*(1-y/h)+chip;
      image.data[i*4]=brightness*.92;
      image.data[i*4+1]=brightness;
      image.data[i*4+2]=brightness*1.18;
      image.data[i*4+3]=255;
    }
    ctx.putImageData(image,0,0);
    ctx.fillStyle='#12162c';ctx.fillRect(0,0,6,h);ctx.fillRect(w-6,0,6,h);
    ctx.fillStyle='#cedfff';ctx.fillRect(6,0,2,h);ctx.fillRect(w-8,0,2,h);
    for(const x of [24,w-24]) for (const y of [32,58]) {
      ctx.fillStyle='#31384a';ctx.beginPath();ctx.arc(x,y,6,0,6.284);ctx.fill();
      ctx.fillStyle='#bcc2d6';ctx.beginPath();ctx.arc(x-1,y-1,3,0,6.284);ctx.fill();
    }
    ctx.fillStyle='#20243b';ctx.fillRect(41,29,w-82,5);
    ctx.fillStyle='#ccd7e9';ctx.fillRect(41,34,w-82,2);
    ctx.font='700 21px Barlow';ctx.fillText('NS  //  CIRCUIT',53,60);
    ctx.fillStyle='#bdcfe366';
    for(let x=254;x<w-68;x+=22) {
      ctx.beginPath();ctx.moveTo(x,61);ctx.lineTo(x+13,41);
      ctx.lineTo(x+25,41);ctx.lineTo(x+12,61);ctx.fill();
    }
  });
  const material=new T.MeshPhongMaterial({map,color:0x526187,specular:0x697390,shininess:23});
  material.onBeforeCompile=shader=>{
    shader.uniforms.railTint={value:glowColor};
    shader.fragmentShader='uniform vec3 railTint;\n'+shader.fragmentShader.replace('#include <emissivemap_fragment>',`
      #include <emissivemap_fragment>
      float band=exp(-abs(vMapUv.y-.938)*19.)+.5*exp(-abs(vMapUv.y-.697)*29.);
      totalEmissiveRadiance+=texture2D(map,vMapUv).rgb*railTint*(.096+.48*band);
    `);
  };
  return material;
}

function highway(inst,lamps) {
  const leftWall=guardrail(blue),rightWall=guardrail(pink);
  const n=Math.ceil(LENGTH/4);
  const lift=(p,h)=>({x:p.x,z:p.z,y:p.y+h});
  for(let i=0;i<n;i++) {
    const s=LENGTH*i/n,next=LENGTH*(i+1)/n;
    const tunnel=s>1184 && s<1402;
    const future=bendAt(s+8);
    for (const side of [-1,1]) {
      const a=pointAt(s,side*(HALF_WIDTH+.34)),b=pointAt(next,side*(HALF_WIDTH+.34));
      const light=side<0?blue:pink;
      inst.bar(side<0?leftWall:rightWall,lift(a,-.32),lift(b,-.32),1.26,2.41,0xffffff);
      inst.bar(lit,lift(a,.74),lift(b,.74),1.36,.19,light);
      inst.bar(lit,lift(a,.18),lift(b,.18),1.37,.068,light);
      inst.bar(metal,lift(a,1.06),lift(b,1.06),.61,.26,0x484d6e);
      if (!tunnel) {
        inst.put(metal,a.x,a.y+1.62,a.z,.13,1.15,.2,a.yaw,0,0,0x384361);
        inst.bar(metal,lift(a,2.13),lift(b,2.13),.115,.11,0x454c66);
        if (i%2===0) inst.bar(metal,lift(a,1.55),lift(b,1.55),.09,.07,0x475074);
      }
      if (i%2===0) {
        const p=pointAt(s,side*10.58);
        lamps.add(p.x,p.y+.73,p.z,light,3.4);
        inst.put(lit,p.x,p.y+.71,p.z,.16,.34,.12,p.yaw,0,0,white);
      }
      if (Math.abs(future)>.006 && future*side<0 && i%3===0 && !tunnel) {
        const p=pointAt(s,side*11.46);
        const dir=future>0?'>':'<';
        inst.put(sign(dir,'arrow','#faff50'),p.x,p.y+2.41,p.z,6.4,2.65,1,p.yaw+side*1.29,0,0,0xffffff,plane);
      }
      if (i%6===0 && !tunnel) {
        const pole=pointAt(s,side*12.4),lamp=pointAt(s,side*8.94),tip=pointAt(s,side*7.55);
        inst.put(metal,pole.x,pole.y+4,pole.z,.22,12,.22,pole.yaw,0,0,0x577197);
        inst.bar(metal,lift(pole,9.74),lift(lamp,10.78),.23,.23,0x62729a);
        inst.put(lit,lamp.x,lamp.y+10.6,lamp.z,3.16,.14,.46,lamp.yaw,0,0,white);
        inst.put(metal,lamp.x,lamp.y+10.83,lamp.z,3.6,.32,.71,lamp.yaw,0,0,0x354466);
        lamps.add(lamp.x,lamp.y+10.47,lamp.z,white,7.5);
        lamps.add(tip.x,tip.y+10.5,tip.z,blue,5);
      }
      if (tunnel) {
        inst.bar(metal,lift(a,4.4),lift(b,4.4),.6,11.5,0x313c6b);
        inst.bar(lit,lift(a,4.7),lift(b,4.7),.69,.11,purple);
        inst.bar(lit,lift(a,5.12),lift(b,5.12),.69,.07,purple);
        inst.bar(lit,lift(a,2.54),lift(b,2.54),.69,.24,light);
        if (i%2===0) {
          const p=pointAt(s,side*10.9);
          inst.put(lit,p.x,p.y+6,p.z,.24,6,.24,p.yaw,0,0,light);
          const inner=pointAt(s,side*5.2);
          inst.put(lit,inner.x,inner.y+8.64,inner.z,11.5,.2,.31,inner.yaw,0,0,light);
        }
      }
    }
    if(tunnel) {
      const p=pointAt((s+next)*.5);
      inst.put(metal,p.x,p.y+9.9,p.z,25,1.6,5.8,p.yaw,p.slope,0,0x383148);
    }
  }
  for(let i=0;i<GATES;i++) gate(inst,lamps,i);
}

function landmarks(inst,lamps) {
  // Overpasses, with beams below the deck and traffic-like light rails.
  for(const s of [198,426,1133,1464,2060,2238]) {
    const mid=pointAt(s),h=13;
    for(const side of [-1,1]) {
      const foot=pointAt(s,side*15.6);
      inst.put(metal,foot.x,foot.y+3,foot.z,2.8,2*h,5.1,foot.yaw,0,0,0x354369);
      const rim=pointAt(s+6*side);
      inst.put(lit,rim.x,mid.y+h+.61,rim.z,133,.21,.35,mid.yaw,0,0,purple);
      inst.put(lit,rim.x,mid.y+h+1.5,rim.z,133,.09,.25,mid.yaw,0,0,blue);
    }
    inst.put(metal,mid.x,mid.y+h,mid.z,130,2.7,12,mid.yaw,0,0,0x3a476b);
    inst.put(lit,mid.x,mid.y+h-1.4,mid.z,29,.15,.32,mid.yaw,0,0,white);
    const back=pointAt(s-6.5);
    inst.put(sign('NIGHTSHIFT','gate','#bc38ff'),back.x,mid.y+h,back.z,25,2.48,1,mid.yaw,0,0,0xffffff,plane);
  }
  // Cable stays along the elevated portion of the circuit.
  for(const s of [662,826,977,1674,1792]) {
    const p=pointAt(s);
    for (const side of [-1,1]) {
      const base=pointAt(s,side*14),cap={x:base.x,y:base.y+43,z:base.z};
      inst.put(metal,base.x,base.y+12,base.z,2.7,64,4.4,p.yaw,0,0,0x666f8b);
      inst.put(lit,base.x,base.y+22,base.z,.36,43.1,4.55,p.yaw,0,0,blue);
      inst.put(lit,base.x,cap.y,base.z,2.82,.55,4.59,p.yaw,0,0,pink);
      lamps.add(cap.x,cap.y,cap.z,red,12);
      for (let i=-6;i<=6;i++) {
        if (!i) continue;
        const end=pointAt(s+i*8,side*14.5);
        inst.bar(lit,{...cap,y:cap.y-10+Math.abs(i)*1.55},end,.116,.116,side<0?0x6bbfff:0xf58aff);
      }
    }
    inst.put(metal,p.x,p.y+24,p.z,29,2,4,p.yaw,0,0,0x445180);
    inst.put(lit,p.x,p.y+22.98,p.z,29,.21,4,p.yaw,0,0,blue);
  }
  tower(inst,lamps,110,-114);
  tower(inst,lamps,366,177);
}

export function createScenery(scene) {
  const inst=new Instances(scene),lamps=new Lamps();
  const dome=sky(scene),road=new Road(scene,dome.material.uniforms.skyline.value);
  scene.fog=new T.FogExp2(0x181c50,.0054);
  skyline(inst,lamps);highway(inst,lamps);landmarks(inst,lamps);
  inst.flush();
  const screen=lamps.build(scene);
  const water=new T.Mesh(new T.PlaneGeometry(2400,2400),new T.MeshPhongMaterial({color:0x121b39,specular:0x46559f,shininess:9}));
  water.rotation.x=-Math.PI/2;water.position.set(300,-7,60);scene.add(water);
  return {dome,road,screen,inst};
}
