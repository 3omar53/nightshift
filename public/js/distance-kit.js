import * as T from 'three';

// Bake trim, aero and four simplified rolling wheels into one shared mesh.
// Distant drivers retain tires and highlights while the paint still uses
// the individual player's reflective material.
export function distanceKit(parts,kit) {
  const positions=[],normals=[],colors=[],indices=[];
  const tint=new T.Color();
  function append(target,hex) {
    const start=positions.length/3;
    const pos=target.getAttribute('position'),nor=target.getAttribute('normal');
    tint.setHex(hex);
    for(let i=0;i<pos.count;i++) {
      positions.push(pos.getX(i),pos.getY(i),pos.getZ(i));
      normals.push(nor.getX(i),nor.getY(i),nor.getZ(i));
      colors.push(tint.r,tint.g,tint.b);
    }
    const index=target.index;
    if (index) for(let i=0;i<index.count;i++) indices.push(index.getX(i)+start);
    else for(let i=0;i<pos.count;i++) indices.push(i+start);
  }
  append(parts.glass,0x122042);
  append(parts.carbon,0x191c27);
  append(parts.trim,0x171724);
  append(kit.children[0].geometry,0x121624);
  for(const side of [-1,1]) for (const z of [-1.25,1.548]) {
    const tire=new T.CylinderGeometry(.367,.367,.32,12);
    tire.rotateZ(Math.PI/2).translate(side*.982,.368,z);
    append(tire,0x0d0e17);
    const hub=new T.CylinderGeometry(.24,.24,.029,12);
    hub.rotateZ(Math.PI/2).translate(side*1.144,.368,z);
    append(hub,0x8590a4);
  }
  const result=new T.BufferGeometry();
  result.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  result.setAttribute('normal',new T.Float32BufferAttribute(normals,3));
  result.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  result.setIndex(indices);
  return new T.Mesh(result,new T.MeshStandardMaterial({vertexColors:true,roughness:.3,metalness:.39,side:T.DoubleSide}));
}
