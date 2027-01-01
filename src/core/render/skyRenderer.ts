import { gpuEngine } from '@core/gpu/gpu';
import * as THREE from 'three';
import { FULLSCREEN_VERTEX, shaderMaterial, type UniformMaterial } from './materials';
import { ATMOSPHERE_GLSL, SUN_ILLUMINANCE } from './atmosphereModel';
import { AURORA_FRAGMENT } from './auroraShader';

/**
 * Draws the sky once into small maps, so the visible dome is a few texture
 * reads per pixel:
 *  - `skyLut`: clear air (sun and moon scattering), non-linear in elevation.
 *  - cloud maps: a ray-marched cloud layer over the upper hemisphere, rebuilt a
 *    strip per frame and cross-faded, so real volumetric clouds cost ~0.3 ms.
 *  - `aurora`: the northern lights over the horizon, drawn only while there are any.
 *  - `environment`: the whole sky (plus lit ground) prefiltered for image based
 *    light. The texture object never changes, so no material recompiles.
 */

const CLOUD_SIZE = 1024;
const CLOUD_STRIPS = 96;
const NOISE_SIZE = 64;
const AURORA_STRIPS = 8;

/** Lookups shared by the dome, the environment map and the water. */
export const SKY_LOOKUP_GLSL = /* glsl */ `
  uniform sampler2D uSkyLut;
  uniform sampler2D uCloudA;
  uniform sampler2D uCloudB;
  uniform float uCloudMix;
  uniform sampler2D uAurora;
  uniform float uAuroraOn;
  vec3 skyClear(vec3 d) {
    float el = asin(clamp(d.y, -1.0, 1.0)) / 1.5707963;
    float az = (abs(d.x) + abs(d.z) < 1e-5 ? 0.0 : atan(d.z, d.x)) / 6.2831853 + 0.5;
    float high = sqrt(abs(el));
    vec3 c = textureLod(uSkyLut, vec2(az, 0.5 + 0.5 * sign(el) * high), 0.0).rgb;
    if (uAuroraOn > 0.0 && el > 0.0) c += textureLod(uAurora, vec2(az, high), 0.0).rgb;
    return c;
  }
  // rgb light from the clouds, a what shows through.
  vec4 skyClouds(vec3 d) {
    if (d.y < 0.0) return vec4(0.0, 0.0, 0.0, 1.0);
    vec2 n = normalize(d.xz + vec2(1e-6, 0.0));
    vec2 uv = 0.5 + 0.496 * n * sqrt(1.0 - d.y);
    return mix(textureLod(uCloudA, uv, 0.0), textureLod(uCloudB, uv, 0.0), uCloudMix);
  }
`;

const NOISE_FRAGMENT = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform float uSlice;
  vec3 h3(vec3 p, float n) {
    p = mod(p, n);
    p = fract(p * vec3(0.1031, 0.1030, 0.0973) + n * 0.017);
    p += dot(p, p.yxz + 33.33);
    return fract((p.xxy + p.yxx) * p.zyx);
  }
  float worley(vec3 p, float n) {
    p *= n;
    vec3 i = floor(p), f = fract(p);
    float d = 1.0;
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
      vec3 g = vec3(float(x), float(y), float(z));
      vec3 r = g + h3(i + g, n) - f;
      d = min(d, dot(r, r));
    }
    return 1.0 - sqrt(d);
  }
  float grad(vec3 p, float n) {
    p *= n;
    vec3 i = floor(p), f = fract(p);
    vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    float r = 0.0;
    for (int x = 0; x <= 1; x++) for (int y = 0; y <= 1; y++) for (int z = 0; z <= 1; z++) {
      vec3 g = vec3(float(x), float(y), float(z));
      vec3 w = mix(1.0 - u, u, g);
      r += w.x * w.y * w.z * dot(h3(i + g, n) * 2.0 - 1.0, f - g);
    }
    return r;
  }
  void main() {
    vec3 p = vec3(vUv, uSlice);
    float pf = 0.0, a = 0.5, n = 4.0;
    for (int i = 0; i < 4; i++) { pf += a * grad(p, n); n *= 2.0; a *= 0.5; }
    pf = clamp(pf * 1.1 + 0.5, 0.0, 1.0);
    float w = worley(p, 4.0) * 0.625 + worley(p, 8.0) * 0.25 + worley(p, 16.0) * 0.125;
    float puff = clamp((pf - (w - 1.0)) / (2.0 - w), 0.0, 1.0);
    float fine = worley(p, 8.0) * 0.6 + worley(p, 16.0) * 0.28 + worley(p, 32.0) * 0.12;
    gl_FragColor = vec4(puff, fine, pf, w);
  }
`;

const LUT_FRAGMENT = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform vec3 uSun;
  uniform vec3 uMoon;
  uniform float uMoonE;
  uniform float uMie;
  ${ATMOSPHERE_GLSL}
  void main() {
    float az = (vUv.x - 0.5) * 6.2831853;
    float v = vUv.y * 2.0 - 1.0;
    float el = sign(v) * v * v * 1.5707963;
    vec3 d = vec3(cos(el) * cos(az), sin(el), cos(el) * sin(az));
    vec3 c = atmSky(d, uSun, uMie) * ${SUN_ILLUMINANCE.toFixed(2)};
    if (uMoonE > 0.0) c += atmSky(d, uMoon, uMie) * uMoonE;
    c += vec3(0.00035, 0.0005, 0.0010); // airglow: the night is never quite black
    gl_FragColor = vec4(c, 1.0);
  }
`;

const CLOUD_FRAGMENT = /* glsl */ `
  precision highp float;
  precision highp sampler3D;
  varying vec2 vUv;
  uniform sampler3D uNoise;
  uniform vec3 uKey;        // toward the brightest light in the sky
  uniform vec3 uKeyColor;   // its illuminance up there
  uniform vec3 uAmbTop;
  uniform vec3 uAmbLow;
  uniform float uCover;
  uniform float uRainy;
  uniform vec2 uWind;       // km
  const float R = 6360.0;
  const float LOW = 1.5;
  const float HIGH = 3.7;

  float shell(float mu, float h) { // from the ground to height h (km)
    float r = R + h;
    return -R * mu + sqrt(R * R * mu * mu + r * r - R * R);
  }
  float cloudDensity(vec3 p, float alt, bool fine) {
    float h = clamp((alt - LOW) / (HIGH - LOW), 0.0, 1.0);
    vec3 q = vec3(p.x + uWind.x + h * 0.4, alt, p.z + uWind.y);
    vec4 big = textureLod(uNoise, vec3(q.xz / 41.0, 0.31), 0.0);
    float cover = clamp(uCover + (big.z - 0.5) * 1.5 * (1.0 - uCover), 0.0, 1.0);
    vec4 n = textureLod(uNoise, q / vec3(9.0, 7.0, 9.0), 0.0);
    float top = mix(0.45, 1.0, clamp(n.z * 1.3, 0.0, 1.0));
    float shape = smoothstep(0.0, 0.10, h) * (1.0 - smoothstep(top * 0.45, top, h));
    float base = n.x * shape;
    float d = clamp((base - (1.0 - cover)) / max(cover, 0.05), 0.0, 1.0);
    if (d <= 0.0 || !fine) return d;
    float e = textureLod(uNoise, q / 1.9 + vec3(0.0, uWind.x * 0.1, 0.0), 0.0).y;
    float e2 = textureLod(uNoise, q / 0.62, 0.0).y;
    float erode = mix(1.0 - e, e, clamp(h * 4.0, 0.0, 1.0)) * 0.34 + (1.0 - e2) * 0.12;
    return clamp((d - erode * (1.0 - d * 0.7)) / (1.0 - erode), 0.0, 1.0);
  }
  float hg(float mu, float g) { return (1.0 - g * g) / (12.566371 * pow(max(1.0 + g * g - 2.0 * g * mu, 1e-3), 1.5)); }

  void main() {
    vec2 c = (vUv - 0.5) / 0.496;
    float r2 = dot(c, c);
    if (r2 > 1.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
    float y = max(1.0 - r2, 0.004);
    vec3 d = vec3(normalize(c + vec2(1e-6, 0.0)) * sqrt(1.0 - y * y), y);
    d = d.xzy;
    float t0 = shell(d.y, LOW), t1 = min(shell(d.y, HIGH), t0 + 16.0);
    float mu = dot(d, uKey);
    float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    // Long strides through clear air, short ones inside a cloud. With one length for both, the edges of
    // far clouds (strides of 360 m) showed the scatter that hides the strides, like the teeth of a comb.
    float stride = (t1 - t0) / 44.0, dt = min(stride, max(0.07, (t1 - t0) / 128.0));
    float t = t0 + jitter * dt, clearFor = 1.0, strode = 0.0;
    vec3 L = vec3(0.0);
    float T = 1.0, seen = 0.0, weight = 0.0;
    const float SIGMA = 26.0; // extinction per km at full density
    for (int i = 0; i < 128; i++) {
      if (t > t1) break;
      vec3 p = d * t;
      float alt = length(p + vec3(0.0, R, 0.0)) - R;
      if (clearFor > 0.5) {
        // Something ahead? Then go on from one stride back, in short ones.
        if (cloudDensity(p, alt, false) <= 0.0) { t += stride; strode = 1.0; continue; }
        clearFor = 0.0;
        // (Not after short ones: that ground is walked already, and low rays ran out of steps before their far clouds.)
        if (strode > 0.5) {
          t = max(t - stride + dt, t0 + jitter * dt);
          p = d * t;
          alt = length(p + vec3(0.0, R, 0.0)) - R;
          strode = 0.0;
        }
      }
      float dens = cloudDensity(p, alt, true);
      clearFor = dens > 0.002 ? 0.0 : clearFor + dt / (stride * 2.0 + dt);
      if (dens > 0.002) {
        float h = clamp((alt - LOW) / (HIGH - LOW), 0.0, 1.0);
        float od = 0.0, st = 0.07;
        vec3 lp = p;
        for (int j = 0; j < 5; j++) {
          lp += uKey * st;
          float la = length(lp + vec3(0.0, R, 0.0)) - R;
          if (la < HIGH) od += cloudDensity(lp, la, j < 2) * st;
          st *= 1.9;
        }
        od *= SIGMA;
        // Light scattered many times inside the cloud: weaker, wider octaves.
        float sunIn = exp(-od) * mix(hg(mu, 0.75), hg(mu, -0.15), 0.35)
          + 0.55 * exp(-od * 0.32) * mix(hg(mu, 0.45), 0.0796, 0.5)
          + 0.35 * exp(-od * 0.09) * 0.0796;
        sunIn *= 1.0 - 0.45 * exp(-dens * 6.0) * (1.0 - max(mu, 0.0));
        vec3 amb = mix(uAmbLow, uAmbTop, h * 0.75 + 0.25) * mix(0.55, 1.0, h);
        vec3 src = uKeyColor * sunIn * 1.7 + amb * mix(1.0, 0.62, uRainy);
        float stepT = exp(-dens * SIGMA * dt);
        L += T * src * (1.0 - stepT);
        seen += t * T * (1.0 - stepT); weight += T * (1.0 - stepT);
        T *= stepT;
        if (T < 0.01) break;
      }
      t += dt;
    }
    // High ice cloud: thin combed streaks.
    float tc = shell(d.y, 8.5);
    vec2 cp = (d.xz * tc + uWind * 1.6) * mat2(0.86, 0.5, -0.5, 0.86);
    float streak = textureLod(uNoise, vec3(cp * vec2(0.011, 0.045), 0.7), 0.0).z * 0.6
      + textureLod(uNoise, vec3(cp * vec2(0.034, 0.16) + 0.3, 0.2), 0.0).z * 0.4;
    float patchy = textureLod(uNoise, vec3(cp / 90.0, 0.5), 0.0).z;
    float ice = smoothstep(0.5, 0.86, streak + (patchy - 0.5) * 1.1) * 0.42;
    vec3 iceL = uKeyColor * (hg(mu, 0.7) * 0.6 + 0.07) + uAmbTop;
    L += T * iceL * ice;
    T *= 1.0 - ice;
    // Clouds near the horizon sink into the air between.
    float far = weight > 0.0 ? seen / weight : tc;
    float clear = exp(-far / 32.0) * smoothstep(0.0, 0.05, d.y);
    gl_FragColor = vec4(L * clear, mix(1.0, T, clear));
  }
`;

/** Neighbours evened out: the scatter that hides the strides goes from texel to texel, and near the horizon one texel is several pixels wide (cloud edges like combs). */
const EVEN_FRAGMENT = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D uMap;
  void main() {
    vec2 o = vec2(0.5, -0.5) / ${CLOUD_SIZE.toFixed(1)};
    gl_FragColor = 0.25 * (textureLod(uMap, vUv + o.xx, 0.0) + textureLod(uMap, vUv + o.xy, 0.0) + textureLod(uMap, vUv + o.yx, 0.0) + textureLod(uMap, vUv + o.yy, 0.0));
  }
`;

const ENV_FRAGMENT = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform vec3 uGround;
  ${SKY_LOOKUP_GLSL}
  void main() {
    float az = (vUv.x - 0.5) * 6.2831853;
    float el = (vUv.y - 0.5) * 3.1415927;
    vec3 d = vec3(cos(el) * cos(az), sin(el), cos(el) * sin(az));
    vec3 up = d; up.y = max(up.y, 0.01);
    vec4 cl = skyClouds(normalize(up));
    vec3 sky = skyClear(normalize(up)) * cl.a + cl.rgb;
    // Eyes used to the dark see its light on the snow, and moonlight would drown it.
    if (uAuroraOn > 0.0 && d.y > 0.0) sky += textureLod(uAurora, vec2(vUv.x, sqrt(vUv.y * 2.0 - 1.0)), 0.0).rgb * 0.8 * cl.a;
    gl_FragColor = vec4(mix(uGround, sky, smoothstep(-0.06, 0.02, d.y)), 1.0);
  }
`;

export interface SkyState {
  sun: THREE.Vector3;
  moon: THREE.Vector3;
  moonIlluminance: number;
  mie: number;
  /** Direction and colour of the light the clouds see. */
  key: THREE.Vector3;
  keyColor: THREE.Color;
  ambientTop: THREE.Color;
  ambientLow: THREE.Color;
  ground: THREE.Color;
  cover: number;
  rain: number;
}

const halfFloatTarget = (w: number, h: number, wrapS: THREE.Wrapping = THREE.ClampToEdgeWrapping) => {
  const rt = new THREE.WebGLRenderTarget(w, h, {
    type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
  });
  rt.texture.name = 'sky';
  rt.texture.wrapS = wrapS;
  rt.texture.generateMipmaps = false;
  return rt;
};

/** The sky as it is now, for SKY_LOOKUP_GLSL. One object for every reader (dome, light, water). */
export const skyUniforms = {
  uSkyLut: { value: null as THREE.Texture | null },
  uCloudA: { value: null as THREE.Texture | null },
  uCloudB: { value: null as THREE.Texture | null },
  uCloudMix: { value: 0 },
  uAurora: { value: null as THREE.Texture | null },
  uAuroraOn: { value: 0 },
};

export class SkyRenderer {
  readonly uniforms = skyUniforms;
  private readonly lut = halfFloatTarget(256, 192, THREE.RepeatWrapping);
  private readonly clouds = [halfFloatTarget(CLOUD_SIZE, CLOUD_SIZE), halfFloatTarget(CLOUD_SIZE, CLOUD_SIZE), halfFloatTarget(CLOUD_SIZE, CLOUD_SIZE)];
  /** Where a map is worked out, before it is evened out into its place. */
  private readonly rough = halfFloatTarget(CLOUD_SIZE, CLOUD_SIZE);
  /** Fine across, for the upright rays; upwards they change slowly. */
  private readonly aurora = halfFloatTarget(2048, 320, THREE.RepeatWrapping);
  private readonly equirect = halfFloatTarget(512, 256, THREE.RepeatWrapping);
  private readonly noise = new THREE.RenderTarget3D(NOISE_SIZE, NOISE_SIZE, NOISE_SIZE, { depthBuffer: false });
  private readonly pmrem: Pick<THREE.PMREMGenerator, 'fromEquirectangular' | 'dispose'>;
  private envTarget: THREE.WebGLCubeRenderTarget | null = null;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad: THREE.Mesh;
  private readonly lutMat: UniformMaterial;
  private readonly cloudMat: UniformMaterial;
  private readonly evenMat: UniformMaterial;
  private readonly envMat: UniformMaterial;
  private readonly auroraMat: UniformMaterial;
  private building = 0;
  private strip = 0;
  private auroraStrip = 0;
  private readonly wind = new THREE.Vector2(13, 5);

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    const make = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) => shaderMaterial({
      vertexShader: FULLSCREEN_VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false,
    });
    this.lutMat = make(LUT_FRAGMENT, {
      uSun: { value: new THREE.Vector3(0, 1, 0) }, uMoon: { value: new THREE.Vector3(0, -1, 0) }, uMoonE: { value: 0 }, uMie: { value: 1 },
    });
    this.cloudMat = make(CLOUD_FRAGMENT, {
      uNoise: { value: this.noise.texture }, uKey: { value: new THREE.Vector3(0, 1, 0) }, uKeyColor: { value: new THREE.Color() },
      uAmbTop: { value: new THREE.Color() }, uAmbLow: { value: new THREE.Color() }, uCover: { value: 0.4 }, uRainy: { value: 0 }, uWind: { value: this.wind },
    });
    this.evenMat = make(EVEN_FRAGMENT, { uMap: { value: this.rough.texture } });
    this.envMat = make(ENV_FRAGMENT, { ...this.uniforms, uGround: { value: new THREE.Color() } });
    this.auroraMat = make(AURORA_FRAGMENT, { uPower: { value: 0 }, uReach: { value: 0 }, uShow: { value: 0 }, uNight: { value: 0 } });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.lutMat);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    this.pmrem = gpuEngine().createSkyLight(renderer) as unknown as THREE.PMREMGenerator;
    this.uniforms.uSkyLut.value = this.lut.texture;
    this.uniforms.uCloudA.value = this.clouds[0].texture;
    this.uniforms.uCloudB.value = this.clouds[1].texture;
    this.uniforms.uAurora.value = this.aurora.texture;
    this.uniforms.uAuroraOn.value = 0;
    this.building = 2;
    this.buildNoise();
    this.pass(this.auroraMat, this.aurora); // once in the dark, so its shader is there when a show begins
  }

  private buildNoise(): void {
    const t = this.noise.texture as THREE.Data3DTexture;
    t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
    t.minFilter = t.magFilter = THREE.LinearFilter;
    const slice = { value: 0 };
    const mat = shaderMaterial({ vertexShader: FULLSCREEN_VERTEX, fragmentShader: NOISE_FRAGMENT, uniforms: { uSlice: slice }, depthTest: false, depthWrite: false });
    for (let z = 0; z < NOISE_SIZE; z++) {
      slice.value = (z + 0.5) / NOISE_SIZE;
      this.pass(mat, this.noise, z);
    }
    mat.dispose();
  }

  private pass(material: UniformMaterial, target: THREE.RenderTarget, layer = 0): void {
    const r = this.renderer;
    const prev = r.getRenderTarget();
    const autoClear = r.autoClear;
    const shadowAuto = r.shadowMap.autoUpdate;
    r.autoClear = false;
    r.shadowMap.autoUpdate = false;
    this.quad.material = material;
    r.setRenderTarget(target as THREE.WebGLRenderTarget, layer);
    r.render(this.scene, this.camera);
    r.setRenderTarget(prev);
    r.autoClear = autoClear;
    r.shadowMap.autoUpdate = shadowAuto;
  }

  updateAir(s: SkyState): void {
    const u = this.lutMat.uniforms;
    u.uSun.value.copy(s.sun);
    u.uMoon.value.copy(s.moon);
    u.uMoonE.value = s.moonIlluminance;
    u.uMie.value = s.mie;
    this.pass(this.lutMat, this.lut);
  }

  /** The northern lights as they are now. `power` is light, not strength; at 0 nothing is drawn or read. */
  updateAurora(power: number, reach: number, time: number, night: number): void {
    const fresh = this.uniforms.uAuroraOn.value === 0;
    this.uniforms.uAuroraOn.value = power > 0 ? 1 : 0;
    if (power <= 0) return;
    // One upright strip a frame: it moves so slowly that an eighth of a second between neighbours is not seen.
    const wide = 2048 / AURORA_STRIPS;
    this.auroraStrip = (this.auroraStrip + 1) % AURORA_STRIPS;
    this.aurora.scissorTest = !fresh;
    this.aurora.scissor.set(this.auroraStrip * wide, 0, wide, 320);
    const u = this.auroraMat.uniforms;
    u.uPower.value = power;
    u.uReach.value = reach;
    u.uShow.value = time;
    u.uNight.value = night;
    this.pass(this.auroraMat, this.aurora);
  }

  private setCloudState(s: SkyState): void {
    const u = this.cloudMat.uniforms;
    u.uKey.value.copy(s.key);
    u.uKeyColor.value.copy(s.keyColor);
    u.uAmbTop.value.copy(s.ambientTop);
    u.uAmbLow.value.copy(s.ambientLow);
    u.uCover.value = s.cover;
    u.uRainy.value = s.rain;
  }

  /** Whole cloud map at once: at start and after a jump in time or weather. */
  rebuildClouds(s: SkyState): void {
    this.setCloudState(s);
    this.rough.scissorTest = false;
    this.pass(this.cloudMat, this.rough);
    for (const rt of this.clouds) this.pass(this.evenMat, rt);
    this.strip = 0;
    this.uniforms.uCloudMix.value = 0;
  }

  /** One strip of the next map; when complete the visible pair moves on by one. */
  stepClouds(s: SkyState, dt: number): void {
    if (this.strip === 0) this.setCloudState(s);
    const rt = this.rough;
    const h = CLOUD_SIZE / CLOUD_STRIPS;
    rt.scissorTest = true;
    rt.scissor.set(0, Math.floor(this.strip * h), CLOUD_SIZE, Math.ceil(h) + 1);
    this.pass(this.cloudMat, rt);
    this.wind.x += dt * 0.012;
    this.wind.y += dt * 0.004;
    this.strip++;
    this.uniforms.uCloudMix.value = Math.min(1, this.strip / CLOUD_STRIPS);
    if (this.strip >= CLOUD_STRIPS) {
      this.strip = 0;
      this.pass(this.evenMat, this.clouds[this.building]);
      const a = (this.building + 1) % 3; // oldest visible map becomes the next to build
      const shown = (this.building + 2) % 3;
      this.uniforms.uCloudA.value = this.clouds[shown].texture;
      this.uniforms.uCloudB.value = this.clouds[this.building].texture;
      this.uniforms.uCloudMix.value = 0;
      this.building = a;
    }
  }

  updateEnvironment(s: SkyState): THREE.Texture {
    this.envMat.uniforms.uGround.value.copy(s.ground);
    this.pass(this.envMat, this.equirect);
    this.equirect.texture.mapping = THREE.EquirectangularReflectionMapping;
    this.envTarget = this.pmrem.fromEquirectangular(this.equirect.texture, this.envTarget);
    return this.envTarget.texture;
  }

  dispose(): void {
    [this.lut, this.rough, ...this.clouds, this.aurora, this.equirect, this.noise].forEach((t) => t.dispose());
    [this.lutMat, this.cloudMat, this.evenMat, this.envMat, this.auroraMat].forEach((m) => m.dispose());
    this.envTarget?.dispose();
    this.pmrem.dispose();
    this.quad.geometry.dispose();
  }
}
