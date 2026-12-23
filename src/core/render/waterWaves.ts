import * as THREE from 'three';
import { shaderMaterial } from '@core/render/materials';

/**
 * The moving water surface, drawn once a frame into one small repeating tile:
 * rg holds the slope of ripples and chop (tile RIPPLE_TILE metres wide), ba the
 * slope of longer waves (tile SWELL_TILE). Every wave repeats exactly over its
 * tile and travels at the speed real water gives its length.
 */
export const RIPPLE_TILE = 6.4;
export const SWELL_TILE = 43;
/** Mean square slope of each set at full strength (what is lost when they blur with distance). */
export const RIPPLE_VARIANCE = 0.011;
export const SWELL_VARIANCE = 0.006;

const SIZE = 256;
const RIPPLES = 30;
const SWELLS = 22;
const WIND = Math.atan2(0.38, 0.92);

interface Wave { nx: number; nz: number; slope: number; speed: number; phase: number }

const buildWaves = (count: number, tile: number, from: number, to: number, variance: number, seed: number): Wave[] => {
  let s = seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const waves: Wave[] = [];
  while (waves.length < count) {
    const n = from * Math.pow(to / from, (waves.length + rnd()) / count);
    // Mostly downwind, a few across: crossing waves break up long crests.
    const angle = WIND + (rnd() + rnd() + rnd() - 1.5) * 1.5;
    const nx = Math.round(Math.cos(angle) * n), nz = Math.round(Math.sin(angle) * n);
    const len = Math.hypot(nx, nz);
    if (len < 1) continue;
    const k = (Math.PI * 2 * len) / tile;
    // Gravity plus surface tension.
    waves.push({ nx, nz, slope: Math.pow(len / from, -0.18), speed: Math.sqrt(9.81 * k + 0.000074 * k * k * k), phase: rnd() * Math.PI * 2 });
  }
  const power = waves.reduce((sum, w) => sum + w.slope * w.slope * 0.5, 0);
  waves.forEach((w) => { w.slope *= Math.sqrt(variance / power); });
  return waves;
};

const FRAGMENT = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform vec4 uRipple[${RIPPLES}]; // whole waves across the tile (xy), slope, phase now
  uniform vec4 uSwell[${SWELLS}];
  vec2 wave(vec4 w) {
    float th = 6.2831853 * dot(w.xy, vUv) + w.w;
    // Crests narrower than troughs.
    return normalize(w.xy) * (w.z * cos(th) * (1.0 + 0.45 * sin(th)));
  }
  void main() {
    vec2 a = vec2(0.0), b = vec2(0.0);
    for (int i = 0; i < ${RIPPLES}; i++) a += wave(uRipple[i]);
    for (int i = 0; i < ${SWELLS}; i++) b += wave(uSwell[i]);
    gl_FragColor = vec4(a, b);
  }
`;

class WaterWaves {
  readonly target = new THREE.WebGLRenderTarget(SIZE, SIZE, {
    type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
    minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 8,
  });
  private readonly ripples = buildWaves(RIPPLES, RIPPLE_TILE, 2.2, 30, RIPPLE_VARIANCE, 77);
  private readonly swells = buildWaves(SWELLS, SWELL_TILE, 3, 26, SWELL_VARIANCE, 4711);
  private readonly material = shaderMaterial({
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: FRAGMENT,
    uniforms: {
      uRipple: { value: this.ripples.map((w) => new THREE.Vector4(w.nx, w.nz, w.slope, 0)) },
      uSwell: { value: this.swells.map((w) => new THREE.Vector4(w.nx, w.nz, w.slope, 0)) },
    },
    depthTest: false, depthWrite: false, toneMapped: false,
  });
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor() {
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  /** Call once a frame, outside any other render. */
  update(renderer: THREE.WebGLRenderer, time: number): void {
    const set = (waves: Wave[], out: THREE.Vector4[]) => waves.forEach((w, i) => { out[i].w = (w.phase - w.speed * time) % (Math.PI * 2); });
    set(this.ripples, this.material.uniforms.uRipple.value);
    set(this.swells, this.material.uniforms.uSwell.value);
    const target = renderer.getRenderTarget(), shadows = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(target);
    renderer.shadowMap.autoUpdate = shadows;
  }
}

export const waterWaves = new WaterWaves();
