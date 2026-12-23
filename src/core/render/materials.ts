import * as THREE from 'three';
import { gpuEngine } from '@core/gpu/gpu';

/**
 * Where every custom material is made. The shader text is the same for both
 * renderers: three.js compiles it directly on the old one, `core/gpu` builds
 * it as nodes on the new one.
 */
export type UniformMap = Record<string, THREE.IUniform>;
export type UniformMaterial = THREE.Material & { uniforms: UniformMap };

/** An unlit material from GLSL: takes what `THREE.ShaderMaterial` takes. */
export const shaderMaterial = (options: THREE.ShaderMaterialParameters): UniformMaterial => {
  const engine = gpuEngine();
  return engine ? engine.createText(options as never) as unknown as UniformMaterial : new THREE.ShaderMaterial(options);
};

/** Corners of a full-screen pass. Maps drawn by the new renderer have their first row on top. */
export const FULLSCREEN_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    #ifdef GPU_ENGINE
      vUv = vec2(uv.x, 1.0 - uv.y);
    #else
      vUv = uv;
    #endif
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;
