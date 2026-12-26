// Original track package for the concept coupe. The wing and split end plates
// use swept sections rather than a scaled primitive.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { texture, lightColor } from './art.js';

export function makeAero() {
  const black=[],titanium=[],led=[];
  const carbon=new T.MeshStandardMaterial({color:0x171a2c,metalness:.47,roughness:.29,side:T.DoubleSide});
  const alloy=new T.MeshStandardMaterial({color:0x798398,metalness:.83,roughness:.24,side:T.DoubleSide});
  const panels=new T.Group();
  function add(target,g,x,y,z,rx=0,ry=0,rz=0) {
    const geo=g.index?g.toNonIndexed():g;
    geo.deleteAttribute('uv');
    if (!geo.attributes.normal) geo.computeVertexNormals();
    geo.rotateX(rx);geo.rotateY(ry);geo.rotateZ(rz);geo.translate(x,y,z);
    target.push(geo);
  }
  function section(target,points) {
    const flat=[];
    for(let i=1;i<points.length;i++) {
      const a=points[i-1],b=points[i];
      for(let j=0;j<a.length;j++) {
        const k=(j+1)%a.length;
        flat.push(...a[j],...a[k],...b[k],...a[j],...b[k],...b[j]);
      }
    }
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(flat,3));
    add(target,geo,0,0,0);
  }
  section(black,[-1.146,-1.02,-.78,-.48,0,.48,.78,1.02,1.146].map(x=>{
    const z=1.926+.118*x*x,y=1.208+.078*Math.pow(x,4);
    return [[x,y,z-.159],[x,y+.037,z-.128],[x,y+.062,z+.041],[x,y+.086,z+.166],[x,y+.049,z+.168],[x,y+.006,z+.04]];
  }));
  const baseArc=x=>2.195-.079*x*x-.067*x**4;
  function stripe(target,a,b,low,high,amount,depth) {
    const pts=[];
    for(let i=0;i<=18;i++) {
      const x=a+(b-a)*i/18,z=baseArc(x)+depth;
      const y=amount*Math.pow(x,4);
      pts.push([[x,low+y,z],[x,high+y,z-.013],[x,high+y,z-.087],[x,low+y,z-.085]]);
    }
    section(target,pts);
  }
  stripe(black,-1.067,1.067,.522,.763,.0,.032);
  stripe(titanium,-1.043,1.043,.756,.772,-.005,.033);
  stripe(led,-.957,.957,.681,.707,.011,.05);
  for(const side of [-1,1]) {
    const x=side*.68;
    section(black,[x-.027,x+.027].map(u=>[[u,.879,1.725],[u,1.216,1.913],[u,1.254,2.071],[u,.884,1.925]]));
    add(titanium,new T.BoxGeometry(.079,.023,.236),x,.935,1.823,.066);
    section(black,[side*1.12,side*1.158].map(u=>[[u,1.235,1.848],[u,1.385,1.937],[u,1.429,2.272],[u,1.243,2.196]]));
    add(titanium,new T.BoxGeometry(.041,.012,.264),side*1.142,1.396,2.089,-.129);
    // Each LED segment follows the compound curvature of the rear valance.
    for(let i=0;i<13;i++) {
      const u=side*(.47+i*.041);
      const ya=.608+Math.pow(i/12,3)*.045;
      add(led,new T.BoxGeometry(.031,.066,.016),u,ya,baseArc(u)+.048,0,u*.31,-side*.35);
    }
    stripe(led,side*.45,side*.989,.554,.567,.072,.05);
    for (let j=0;j<2;j++) {
      const dx=side*(.672+j*.174),z=2.143-j*.045;
      add(titanium,new T.CylinderGeometry(.081,.083,.214,24),dx,.258,z-.058,Math.PI/2);
      add(black,new T.CylinderGeometry(.067,.067,.226,24),dx,.258,z-.058,Math.PI/2);
    }
    for(let j=0;j<3;j++) {
      const u=side*(.347+j*.097);
      section(black,[u-.012,u+.012].map(v=>[[v,.079,1.73],[v,.301,2.16],[v,.214,2.216],[v,.07,2.171]]));
    }
    add(black,new T.BoxGeometry(.093,.084,2.21),side*1.054,.108,.045,0,0,.06);
  }
  const matLED=new T.MeshBasicMaterial({color:lightColor(0xff0a29,4.8),side:T.DoubleSide});
  panels.add(new T.Mesh(mergeGeometries(black),carbon),new T.Mesh(mergeGeometries(titanium),alloy),new T.Mesh(mergeGeometries(led),matLED));
  const mark=texture(256,64,ctx=>{
    ctx.fillStyle='white';ctx.textAlign='center';ctx.font='italic 800 45px Kanit,sans-serif';
    ctx.fillText('N / S',128,48,198);
  });
  const badge=new T.Mesh(new T.PlaneGeometry(.33,.076),new T.MeshBasicMaterial({map:mark,alphaTest:.35}));
  badge.position.set(0,.611,2.241);panels.add(badge);
  return panels;
}
