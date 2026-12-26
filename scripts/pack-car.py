"""Extract the CC BY 4.0 Car Concept exterior. Run with the source GLB path.
Offline tool dependencies: numpy, scipy and meshoptimizer 0.2.30a0.
See CREDITS.md for authors and source. No original logo textures are used.
"""
import sys, struct, json
from pathlib import Path
from collections import defaultdict
import numpy as np
from scipy.spatial.transform import Rotation
import meshoptimizer

file=Path(sys.argv[1]).read_bytes()
length=struct.unpack('<I',file[12:16])[0]
g=json.loads(file[20:20+length])
blob=memoryview(file)[28+length:]
parts=defaultdict(list)
def read(i):
    desc=g['accessors'][i]
    view=g['bufferViews'][desc['bufferView']]
    dt={5126:'<f4',5125:'<u4',5123:'<u2',5121:'u1'}[desc['componentType']]
    size={'VEC3':3,'SCALAR':1}[desc['type']]
    offset=view.get('byteOffset',0)+desc.get('byteOffset',0)
    return np.ndarray((desc['count'],size),dtype=dt,buffer=blob,offset=offset,
        strides=(view.get('byteStride',size*np.dtype(dt).itemsize),np.dtype(dt).itemsize))
def collect(i,parent,wheel=False):
    node=g['nodes'][i]
    if i in [80,85,95]: return
    if i==0:
        mat=np.array([[-1.,0,0,0],[0,0,1,-.021],[0,1,0,.233],[0,0,0,1]])
    elif i==90:
        wheel=True
        mat=parent.copy()
        mat[:3,3]=0
    else:
        if 'matrix' in node:
            local=np.array(node['matrix']).reshape(4,4).T
        else:
            local=np.eye(4)
            local[:3,:3]=Rotation.from_quat(node.get('rotation',[0,0,0,1])).as_matrix()@np.diag(node.get('scale',[1,1,1]))
            local[:3,3]=node.get('translation',[0,0,0])
        mat=parent@local
    if 'mesh' in node and not node.get('name','').startswith('Interior') and i not in [3,4,5,32,100]:
        for p in g['meshes'][node['mesh']]['primitives']:
            idx=read(p['indices']).astype(np.uint32).flatten()
            raw=read(p['attributes']['POSITION'])
            pos=raw@mat[:3,:3].T+mat[:3,3]
            nor=read(p['attributes']['NORMAL'])@np.linalg.inv(mat[:3,:3])
            nor/=np.maximum(np.linalg.norm(nor,axis=1,keepdims=True),1.e-6)
            key={11:'shell',10:'carbon',1:'glass',12:'tail',13:'tail',14:'head',15:'glass',
                16:'wheelCaliper',17:'wheelRim',18:'wheelTire',19:'wheelTire',20:'wheelRim',21:'wheelRim'}.get(p['material'],'trim')
            parts[key].append((pos,nor,idx))
    for child in node.get('children',[]): collect(child,mat,wheel)
collect(0,np.eye(4))
out=bytearray()
metadata=[]
for key,sets in parts.items():
    positions=np.ascontiguousarray(np.vstack([s[0] for s in sets]),dtype='<f4')
    normals=np.ascontiguousarray(np.vstack([s[1] for s in sets]),dtype='<f4')
    indexes=[];offset=0
    for p,_,ix in sets:
        indexes.append(ix+offset);offset+=len(p)
    indexes=np.concatenate(indexes)
    for lod,ratio in enumerate([.86,.23,.055]):
        tmp=np.empty_like(indexes)
        target=int(len(indexes)*ratio)
        if len(indexes)<1200: target=len(indexes)
        num=meshoptimizer.simplify(tmp,indexes,positions,target_index_count=target,target_error=[.0003,.004,.016][lod])
        ids,reindexed=np.unique(tmp[:num],return_inverse=True)
        start=len(out)
        out.extend(positions[ids].tobytes())
        out.extend((np.clip(normals[ids],-1,1)*32767).astype('<i2').tobytes())
        while len(out)%4: out.append(0)
        ixOffset=len(out)
        out.extend(reindexed.astype('<u4').tobytes())
        metadata.append([key,lod,len(ids),start,ixOffset,num])
    print(key,positions.min(axis=0).round(2),positions.max(axis=0).round(2),[e[-1]//3 for e in metadata[-3:]])
header=json.dumps(metadata).encode()
while len(header)%4:header+=b' '
Path('public/assets/apex.bin').write_bytes(struct.pack('<I',len(header))+header+out)
