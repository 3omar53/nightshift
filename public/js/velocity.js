import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js';

// Include peripheral velocity streaks in the existing final anti-aliasing
// pass. The optical center and local car stay sharp. HUD compositing is later.
export class VelocityPass extends FXAAPass {
  constructor() {
    super();
    this.intensity={value:0};
    this.uniforms.rush=this.intensity;
    this.material.fragmentShader='uniform float rush;\n'+this.material.fragmentShader.replace(
      'gl_FragColor = ApplyFXAA( tDiffuse, resolution.xy, vUv );',`
      vec4 clearPixel=ApplyFXAA(tDiffuse,resolution.xy,vUv);
      vec2 axis=vUv-vec2(.5,.58);
      float edge=smoothstep(.245,.57,length(axis*vec2(1.,.79)));
      float blur=edge*rush;
      vec3 result=clearPixel.rgb;
      if(blur>.015) {
        vec2 stepUV=axis*blur*.010;
        vec3 smears=texture2D(tDiffuse,vUv+stepUV).rgb+texture2D(tDiffuse,vUv-stepUV).rgb;
        smears+=texture2D(tDiffuse,vUv+stepUV*2.).rgb+texture2D(tDiffuse,vUv-stepUV*2.).rgb;
        smears+=texture2D(tDiffuse,vUv+stepUV*3.).rgb+texture2D(tDiffuse,vUv-stepUV*3.).rgb;
        result=mix(result,smears/6.,min(.83,blur*1.75));
      }
      gl_FragColor=vec4(result,clearPixel.a);
    `);
  }
}
