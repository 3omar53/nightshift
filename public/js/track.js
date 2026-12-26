import { engine, length, frame } from './engine.js';
// A closed, arc-length-parametrised Catmull–Rom spline. Distances are metres.
// The renderer, server, client prediction and map all use this same centreline.
export const HALF_WIDTH = 11, LAPS = 3, GATES = 4;
export const clamp = (x, min, max) => Math.max(min, Math.min(max, x));
export const mod = (x, n) => ((x % n) + n) % n;
export const angleDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

export const LENGTH=length;
export const gap=(a,b)=>mod(a-b+LENGTH/2,LENGTH)-LENGTH/2;
export const bendAt=engine.bend;
export function pointAt(s,offset=0,out={}) {
  engine.frame(s,offset);
  out.x=frame[0];out.y=frame[1];out.z=frame[2];out.yaw=frame[3];out.slope=frame[4];
  return out;
}
export const ROWS = 16;
export const ROW_STEP = LENGTH / ROWS;
export const rowDistance = i => 55 + i*ROW_STEP;
export const LANES = [-8.05,-2.68,2.68,8.05];
export function nearestRow(s) {
  return mod(Math.round((s-55)/ROW_STEP),ROWS);
}
export const SECTORS = ['Shinra Central','Skyline Pass','Docklands','Mirage Heights'];
