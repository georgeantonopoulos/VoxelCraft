import * as THREE from 'three';
import CustomShaderMaterial from 'three-custom-shader-material/vanilla';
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

export type LitOptions = THREE.MeshPhysicalMaterialParameters & {
  baseMaterial?: unknown; vertexShader?: string; fragmentShader?: string; uniforms?: UniformMap; defines?: Record<string, string>; depthPacking?: THREE.DepthPackingStrategies;
  /** New renderer: how it looks to the sun, when not simply the vertex text (the old one takes a `customDepthMaterial`). */
  shadow?: { vertexShader?: string; fragmentShader?: string; defines?: Record<string, string> };
};
const Csm = CustomShaderMaterial as unknown as new (options: object) => UniformMaterial;

/** A lit material whose surface comes from GLSL (`csm_*` names): takes what three-custom-shader-material takes. */
export const litMaterial = ({ shadow, ...options }: LitOptions): UniformMaterial => {
  const engine = gpuEngine();
  if (!engine) return new Csm({ baseMaterial: THREE.MeshStandardMaterial, ...options });
  if (options.baseMaterial === THREE.MeshDepthMaterial) return Object.assign(new THREE.MeshDepthMaterial(), { uniforms: options.uniforms ?? {} });
  const material = engine.createLit(options as never);
  if (shadow) engine.setShadowText(material, { ...shadow, uniforms: options.uniforms });
  return material as unknown as UniformMaterial;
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
