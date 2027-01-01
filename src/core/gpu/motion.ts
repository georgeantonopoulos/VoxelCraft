import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import type { Nd } from './glsl';

/**
 * Where things were a frame ago. The picture is built up over many frames, so
 * whatever moves must say where to find itself in the last one; without this a
 * running deer melts into the grass.
 *
 * While the scene is drawn, a second map takes for each pixel: how much further
 * it moved across the screen than the camera alone explains (xy), and whether it
 * is a moving thing (a). Objects that move as a whole need nothing. A text that
 * bends its own shape (an animal's bones) writes the vertex's last place in the
 * world to `csm_PositionLast`. Plants also `#define SWAYS`: they are followed in
 * the wind, but count as part of the ground they stand on. The picture starts
 * afresh where a moving thing comes or goes, and between waving blades that is
 * everywhere, every frame (black specks all over the meadow).
 */

const lastView: Nd = TSL.uniform(new THREE.Matrix4()).setGroup(TSL.renderGroup);
let frame = 0;

/** The scene is about to be drawn; `view` is the last frame's view and lens, without the sideways nudge. */
export const beginMotion = (view: THREE.Matrix4): void => { frame++; (lastView.value as THREE.Matrix4).copy(view); };

interface Track { frame: number; now: THREE.Matrix4; last: THREE.Matrix4; moving: number }
const tracks = new WeakMap<THREE.Object3D, Track>();
const trackOf = (object: THREE.Object3D): Track => {
  let t = tracks.get(object);
  if (!t) tracks.set(object, t = { frame, now: object.matrixWorld.clone(), last: object.matrixWorld.clone(), moving: 0 });
  if (t.frame !== frame) {
    // Not drawn last frame: nothing to follow.
    t.last.copy(t.frame === frame - 1 ? t.now : object.matrixWorld);
    t.now.copy(object.matrixWorld);
    t.moving = t.last.equals(t.now) ? 0 : 1;
    t.frame = frame;
  }
  return t;
};

const lastPlace: Nd = (TSL.uniform(new THREE.Matrix4()) as Nd).onObjectUpdate(({ object }: { object: THREE.Object3D }) => trackOf(object).last);
const moving: Nd = (TSL.uniform(0) as Nd).onObjectUpdate(({ object }: { object: THREE.Object3D }) => trackOf(object).moving);

/** Last place, and whether it moves: one value, since only sixteen may pass between the two halves of a program. */
const last: Nd = TSL.varyingProperty('vec4', 'motionLast');

/** In the vertex half, once the vertex is in its place. `own`: its last place in the world (`local`: in the object), if the text knows it; `sways`: a plant. */
export const writeMotion = (own: Nd | null, sways = false, local = false): void => {
  if (own && local) { last.assign(TSL.vec4(lastPlace.mul(TSL.vec4(own, 1)).xyz, sways ? TSL.max(moving, 0.25) : 1)); return; }
  last.assign(own ? TSL.vec4(own, sways ? 0.25 : 1) : TSL.vec4(lastPlace.mul(TSL.vec4(TSL.positionLocal, 1)).xyz, moving));
};

const onScreen = (place: Nd): Nd => {
  const p: Nd = lastView.mul(TSL.vec4(place, 1)).toVar();
  return p.xy.div(p.w).mul(TSL.vec2(0.5, -0.5));
};

/** What a lit material adds to the second map. */
export const motionOutput: Nd = (TSL as Nd).mrt({
  motion: (TSL as Nd).Fn(() => TSL.vec4(onScreen(last.xyz).sub(onScreen(TSL.positionWorld)).mul(TSL.step(0.1, last.w)), 0, last.w))(),
});

const still: Nd = TSL.vec4(0);
/** The scene's two maps. See-through things leave the motion behind them as it is. */
export const sceneMaps: Nd = (TSL as Nd).mrt({ output: TSL.output, motion: still })
  .setBlendMode('motion', new (THREE as Nd).BlendMode(THREE.MaterialBlending))
  .setClearColor('motion', 0x000000, 0);

/**
 * For materials that write their own colour whole. `fleeting`: another shape every frame (a flame).
 * Nothing of it can be built upon, or last frame's grass shows through it; the picture is told
 * by how much it covers (z), or a so many times stronger if `fleeting` is a number: a thin
 * light covers little and still must not be kept. Its material must add (`blendSrc: OneFactor`), or this is lost.
 */
export const withStill = (builder: Nd, colour: Nd, fleeting: boolean | number = false): Nd => {
  if (!builder.renderer.getMRT() || !builder.renderer.getRenderTarget()) return colour;
  if (!fleeting) return (TSL as Nd).outputStruct(colour, still);
  const own: Nd = colour.toVar();
  return (TSL as Nd).outputStruct(own, TSL.vec4(0, 0, fleeting === true ? own.a : TSL.min(own.a.mul(fleeting), 1), 0));
};
