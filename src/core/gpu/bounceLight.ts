import * as TSL from 'three/tsl';
import { BOUNCE_BY_GRAIN_GLSL, BOUNCE_GLSL, bounceBlock, bounceFits, bounceMap, NET } from '@core/render/bounce';
import { buildGlsl, createStage, type Nd } from './glsl';
import { AIR } from './textMaterial';

/** The nets of probes (`core/render/bounce.ts`) as every lit material reads them. */

const shared = (v: unknown): Nd => (TSL.uniform as Nd)(v).setGroup(TSL.renderGroup);
const SCOPE: Record<string, Nd> = { ...AIR, netNear: shared(bounceBlock.near), netFar: shared(bounceBlock.far), uNets: (TSL as Nd).texture3D(bounceMap.texture) };
const GROUND: Nd = shared(bounceBlock.ground);

const real = (v: number): string => (Number.isInteger(v) ? `${v}.0` : String(v));
const READ_GLSL = /* glsl */ `
  ${BOUNCE_GLSL}
  ${BOUNCE_BY_GRAIN_GLSL}
  // x: which net (1 fine), y: how far what it says counts. Nets go over into each other, and into the plain light outside, by grain.
  vec2 netPick(vec3 p) {
    vec2 q = gl_FragCoord.xy + 5.588238 * mod(airSky.w, 32.0);
    float grain = fract(52.9829189 * fract(dot(q, vec2(0.06711056, 0.00583715))));
    float inner = (1.0 - smoothstep(0.66, 0.86, netEdge(p, netNear.xyz, ${real(NET.near)}))) * netNear.w;
    float outer = (1.0 - smoothstep(0.68, 0.9, netEdge(p, netFar.xyz, ${real(NET.far)}))) * netFar.w;
    return vec2(step(grain + 0.002, inner), outer);
  }
  // Asked from a little in front of the surface, or the probes inside the wall would have a say.
  vec4 bounceAt(vec3 p, vec3 face, vec3 n, float fine) {
    vec3 from = p + face * mix(${real(NET.far * 0.5)}, ${real(NET.near * 0.6)}, fine);
    #ifdef SUN_CHEAP
      vec2 q = gl_FragCoord.yx + 3.7193 * mod(airSky.w, 32.0);
      return netGrain(from, n, fine, fract(52.9829189 * fract(dot(q, vec2(0.06711056, 0.00583715)))));
    #else
      return netLight(from, n, fine);
    #endif
  }
`;

export interface BounceReading {
  /** Light come back from things (mean radiance over the half space before the surface). */
  light: Nd;
  /** Share of the sky that is seen of what the surface faces, 0..1. */
  sky: Nd;
  /** How much of the plain light this takes the place of, 0..1. */
  share: Nd;
  /** What the plain light holds for the ground before this surface, and what undoes its dimming underground. */
  ground: Nd;
  undim: Nd;
}

/** Null where the nets cannot be read: the plain light stays. */
export const readBounce = (builder: Nd, cheap: boolean): BounceReading | null => {
  if (!bounceFits(builder.renderer)) return null;
  const f = buildGlsl(READ_GLSL, createStage(SCOPE), {}, cheap ? { SUN_CHEAP: '1' } : {});
  const n: Nd = TSL.normalWorld, p: Nd = TSL.positionWorld, pick: Nd = f.netPick(p).toVar();
  const net: Nd = (TSL.vec4(0) as Nd).toVar(), from: Nd = (TSL.normalWorldGeometry as Nd).toVar(), toward: Nd = n.toVar(); // worked out before the branch, for others to use too
  TSL.If(pick.y.greaterThan(0), () => { net.assign(f.bounceAt(p, from, toward, pick.x)); }); // switched off, or far away: nothing is read
  const whole: Nd = TSL.mix(n.y.mul(n.y).oneMinus().mul(0.5), n.y.mul(n.y).add(1).mul(0.5), TSL.step(0, n.y)); // the open sky, read the same way
  return {
    light: net.rgb, sky: net.a.div((TSL as Nd).max(whole, 0.03)).clamp(0, 1).toVar(), share: pick.y,
    ground: GROUND.rgb.mul(n.y.oneMinus().mul(0.5)), undim: GROUND.w,
  };
};
