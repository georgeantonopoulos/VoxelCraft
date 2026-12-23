import * as THREE from 'three';
import { FULLSCREEN_VERTEX, shaderMaterial, type UniformMaterial } from '@core/render/materials';

/**
 * Eye adaptation on the GPU: the frame is averaged (log luminance, weighted to
 * the middle and the ground) into a 32x18 map, then into one pixel that eases
 * toward the new reading. The grade reads that pixel, so nothing is ever read
 * back to the CPU.
 */

const REDUCE = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D uScene;
  void main() {
    float sum = 0.0;
    for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) {
      vec2 o = (vec2(float(x), float(y)) + 0.5) / 4.0 - 0.5;
      vec3 c = texture2D(uScene, vUv + o / vec2(32.0, 18.0)).rgb;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      l = l >= 0.0 ? min(l, 30.0) : 0.0; // also drops NaN
      sum += log2(l + 1e-4);
    }
    gl_FragColor = vec4(sum / 16.0, 0.0, 0.0, 1.0);
  }
`;

const ADAPT = /* glsl */ `
  uniform sampler2D uMap;
  uniform sampler2D uLast;
  uniform float uBlendUp;
  uniform float uBlendDown;
  void main() {
    float sum = 0.0, w = 0.0;
    for (int y = 0; y < 18; y++) for (int x = 0; x < 32; x++) {
      vec2 uv = (vec2(float(x), float(y)) + 0.5) / vec2(32.0, 18.0);
      #ifdef GPU_ENGINE
        vec2 d = (uv - vec2(0.5, 0.58)) * vec2(1.1, 1.3); // first row on top
      #else
        vec2 d = (uv - vec2(0.5, 0.42)) * vec2(1.1, 1.3);
      #endif
      float k = exp(-dot(d, d) * 3.2);
      sum += texture2D(uMap, uv).r * k; w += k;
    }
    float now = sum / w;
    float last = texture2D(uLast, vec2(0.5)).r;
    // Eyes take longer to open up in the dark than to close in bright light.
    float blend = now > last ? uBlendUp : uBlendDown;
    gl_FragColor = vec4(mix(last, now, blend), 0.0, 0.0, 1.0);
  }
`;

const target = (w: number, h: number) => new THREE.WebGLRenderTarget(w, h, {
  type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
});

export class ExposureMeter {
  private readonly map = target(32, 18);
  private pair = [target(1, 1), target(1, 1)];
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private readonly reduce = shaderMaterial({ vertexShader: FULLSCREEN_VERTEX, fragmentShader: REDUCE, uniforms: { uScene: { value: null } }, depthTest: false, depthWrite: false });
  private readonly adapt = shaderMaterial({
    vertexShader: FULLSCREEN_VERTEX, fragmentShader: ADAPT, depthTest: false, depthWrite: false,
    uniforms: { uMap: { value: this.map.texture }, uLast: { value: null }, uBlendUp: { value: 1 }, uBlendDown: { value: 1 } },
  });
  /** Frames left that take the reading at once (start, teleports, tests). */
  private snapFrames = 20;

  constructor() {
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  /** log2 of the average scene luminance, one pixel. */
  get texture(): THREE.Texture { return this.pair[0].texture; }

  snap(): void { this.snapFrames = 20; }

  update(renderer: THREE.WebGLRenderer, scene: THREE.Texture, dt: number): void {
    const prev = renderer.getRenderTarget();
    const step = (m: UniformMaterial, rt: THREE.WebGLRenderTarget) => {
      this.quad.material = m;
      renderer.setRenderTarget(rt);
      renderer.render(this.scene, this.camera);
    };
    this.reduce.uniforms.uScene.value = scene;
    step(this.reduce, this.map);
    const now = this.snapFrames > 0;
    if (now) this.snapFrames--;
    this.adapt.uniforms.uLast.value = this.pair[0].texture;
    this.adapt.uniforms.uBlendUp.value = now ? 1 : 1 - Math.exp(-dt * 2.6);
    this.adapt.uniforms.uBlendDown.value = now ? 1 : 1 - Math.exp(-dt * 1.1);
    step(this.adapt, this.pair[1]);
    this.pair.reverse();
    renderer.setRenderTarget(prev);
  }

  dispose(): void {
    [this.map, ...this.pair].forEach((t) => t.dispose());
    this.reduce.dispose();
    this.adapt.dispose();
    this.quad.geometry.dispose();
  }
}
