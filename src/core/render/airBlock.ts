import * as THREE from 'three';

/**
 * Per-frame values every material reads: one uniform buffer at GL binding
 * point 0, filled once a frame. The engine-wide shader patches
 * (`shaderPatches.ts`) declare the block, so air, shadows and sky light reach
 * every material without passing uniforms around. (three.js uses binding points
 * only for materials with `uniformsGroups`; the game has none.)
 */
export const AIR_BLOCK_GLSL = /* glsl */ `
#ifndef AIR_BLOCK
#define AIR_BLOCK
layout(std140) uniform AirBlock {
  vec4 airSun;        // xyz toward the sun (or the moon at night), w: light reaching the camera's air (0 in caves)
  vec4 airHaze;       // rgb radiance of the haze away from the sun, w: density at sea level (1/m)
  vec4 airGlow;       // rgb extra radiance toward the sun, w: forward-scattering g
  vec4 airShape;      // x 1/scale height, y base height, z mist density (1/m), w mist 1/scale height
  vec4 airTint;       // rgb relative extinction per channel, w: time (s)
  vec4 airSky;        // x sky-occlusion strength, y rain, z overcast, w frame index
  vec4 airCascade;    // world size of one shadow texel, per cascade
  vec4 airView;       // xy resolution, z cascade fade distance, w underground 0..1
  vec4 airShade;      // x leaf canopy over the camera 0..1, y how far its shade reaches (m), z light left in it, w unused
  vec4 airEye;        // xyz the player's eye (also in shadow passes), w distance where trees turn into cards (m)
};
#endif
`;

const FLOATS = 40;

export class AirBlock {
  readonly data = new Float32Array(FLOATS);
  readonly sun = new THREE.Vector4(0, 1, 0, 1);
  readonly haze = new THREE.Vector4(0.5, 0.6, 0.7, 1 / 1200);
  readonly glow = new THREE.Vector4(0.4, 0.35, 0.3, 0.7);
  readonly shape = new THREE.Vector4(1 / 140, 4.5, 0.0, 1 / 8);
  readonly tint = new THREE.Vector4(0.82, 1.0, 1.28, 0);
  readonly sky = new THREE.Vector4(0.85, 0, 0, 0);
  readonly cascade = new THREE.Vector4(0.02, 0.06, 0.2, 0.3);
  readonly view = new THREE.Vector4(1, 1, 150, 0);
  readonly shade = new THREE.Vector4(0, 45, 1, 0);
  readonly eye = new THREE.Vector4(0, 0, 0, 38);
  private buffer: WebGLBuffer | null = null;
  private gl: WebGL2RenderingContext | null = null;

  /** Upload and bind. Call once a frame before anything is drawn. */
  upload(renderer: THREE.WebGLRenderer): void {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const d = this.data;
    [this.sun, this.haze, this.glow, this.shape, this.tint, this.sky, this.cascade, this.view, this.shade, this.eye].forEach((v, i) => v.toArray(d, i * 4));
    if (!this.buffer || this.gl !== gl) {
      this.gl = gl;
      this.buffer = gl.createBuffer();
      gl.bindBuffer(gl.UNIFORM_BUFFER, this.buffer);
      gl.bufferData(gl.UNIFORM_BUFFER, d, gl.DYNAMIC_DRAW);
    } else {
      gl.bindBuffer(gl.UNIFORM_BUFFER, this.buffer);
      gl.bufferSubData(gl.UNIFORM_BUFFER, 0, d);
    }
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.buffer);
  }
}

export const airBlock = new AirBlock();
