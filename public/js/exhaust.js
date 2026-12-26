import * as T from 'three';

// A view-facing strip along the actual exhaust axis. Use the local jet's
// depth at each vertex so road reflections and geometry occlude it correctly.
const strip=new T.PlaneGeometry(1,1,1,8);
export function exhaust(side) {
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    side:T.DoubleSide,forceSinglePass:true,
    uniforms:{clock:{value:0},phase:{value:side*2.31}},
    vertexShader:`
      varying vec2 coord;
      void main() {
        coord=uv;
        vec4 a=modelViewMatrix*vec4(0.,0.,0.,1.);
        vec4 b=modelViewMatrix*vec4(0.,0.,1.,1.);
        vec2 path=b.xy/max(.01,-b.z)-a.xy/max(.01,-a.z);
        vec2 across=normalize(vec2(-path.y,path.x)+vec2(.00001,0.));
        vec4 p=mix(a,b,uv.y);
        p.xy+=across*position.x*.65;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`
      varying vec2 coord;
      uniform float clock;
      uniform float phase;
      void main() {
        float t=coord.y;
        float flow=t*21.-clock*57.+phase;
        float x=(coord.x-.5)*2.+t*(.12*sin(flow)+.08*sin(flow*2.19+1.6));
        float jet=abs(x)/(.52+.18*sin(t*4.)+.063*sin(flow*1.26));
        float end=1.-smoothstep(.34,1.,t+.08*sin(flow));
        float plume=exp(-jet*jet*3.)*end;
        float core=exp(-jet*jet*8.)*(1.-smoothstep(.08,.67,t));
        float glow=exp(-x*x*4.)*(1.-smoothstep(.1,1.,t));
        vec3 heat=vec3(.024,.24,1.)*(plume*2.2+glow*.46)+vec3(.83,1.5,2.)*core;
        gl_FragColor=vec4(heat,(1.-smoothstep(.74,1.,abs(x)))*smoothstep(0.,.045,t));
        #include <colorspace_fragment>
      }`
  });
  return new T.Mesh(strip,material);
}
