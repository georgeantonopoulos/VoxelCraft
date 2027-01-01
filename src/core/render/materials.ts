import * as THREE from 'three';
import { gpuEngine } from '@core/gpu/gpu';

/** Where every custom material is made: GLSL text, built as nodes by `core/gpu`. */
export type UniformMap = Record<string, THREE.IUniform>;
export type UniformMaterial = THREE.Material & { uniforms: UniformMap };

/** An unlit material from GLSL: takes what `THREE.ShaderMaterial` takes. */
export const shaderMaterial = (options: THREE.ShaderMaterialParameters & { fleeting?: boolean | number }): UniformMaterial =>
  gpuEngine().createText(options as never) as unknown as UniformMaterial;

export type LitOptions = THREE.MeshPhysicalMaterialParameters & {
  baseMaterial?: unknown; vertexShader?: string; fragmentShader?: string; uniforms?: UniformMap; defines?: Record<string, string>;
  /** What the vertex text calls that is not in it (`core/gpu/compute.ts`). */
  names?: Record<string, unknown>;
  /** How it looks to the sun, when not simply the vertex text. */
  shadow?: { vertexShader?: string; fragmentShader?: string; defines?: Record<string, string> };
};

/** A lit material whose surface comes from GLSL (`csm_*` names). */
export const litMaterial = ({ shadow, ...options }: LitOptions): UniformMaterial => {
  const engine = gpuEngine();
  const material = engine.createLit(options as never);
  if (shadow) engine.setShadowText(material, { ...shadow, uniforms: options.uniforms });
  return material as unknown as UniformMaterial;
};

/** Corners of a full-screen pass. Drawn maps have their first row on top. */
export const FULLSCREEN_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = vec2(uv.x, 1.0 - uv.y);
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;
