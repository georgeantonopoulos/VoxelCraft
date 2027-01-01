import * as THREE from 'three';
import { rowsFromBelow } from '@core/gpu/readBack';
import { FULLSCREEN_VERTEX, shaderMaterial, type UniformMap, type UniformMaterial } from '@core/render/materials';
import { WATER_LEVEL } from '@/constants';
import { groundAtlas, GROUND_ATLAS_GLSL } from '@features/terrain/logic/groundAtlas';
import { SHADE_GLSL, woodShade } from '@features/terrain/logic/woodShade';
import { MOST_BODIES, MOST_DROPS, stirs } from './stirs';
import { BOW_GLSL, CELL, GRAVITY, LEVELS, RISE_GLSL } from './waveMath';

/**
 * The water round the player, alive: a square of its surface that is really worked out, one step a frame, on the
 * graphics chip. Whatever moves in it (`stirs.ts`) makes waves that run at the speed real ones have (`waveMath.ts`),
 * turn back from the banks, slow down in the shallows and break into foam where they get too steep. It lies over the
 * endless waves of `waterWaves.ts` and takes the place of the drawn rings (`waterRipples.ts`) as far as it reaches.
 *
 * The square goes with the player by whole cells, and drifts with the river: waves are carried down it, and who stands
 * in it parts the water. While nothing stirs it, it costs nothing.
 *
 * State, one texel per cell: height of the surface, its potential (what drives it), foam, depth of the water here.
 */
export const CELLS = 384;
export const REACH = CELLS * CELL;
const FEEL = 64;
/** Seconds until the last waves have died away. */
const CALM = 15;

const COMMON = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  // A map read without its squares (a cubic in four taps).
  vec4 soft(sampler2D map, vec2 uv) {
    vec2 n = vec2(textureSize(map, 0)), q = uv * n - 0.5, i = floor(q), f = q - i;
    vec2 f2 = f * f, f3 = f2 * f;
    vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0, w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0, w3 = f3 / 6.0, w2 = 1.0 - w0 - w1 - w3;
    vec2 g0 = w0 + w1, g1 = w2 + w3, a = (i - 0.5 + w1 / g0) / n, b = (i + 1.5 + w3 / g1) / n;
    return (textureLod(map, a, 0.0) * g0.x + textureLod(map, vec2(b.x, a.y), 0.0) * g1.x) * g0.y
         + (textureLod(map, vec2(a.x, b.y), 0.0) * g0.x + textureLod(map, b, 0.0) * g1.x) * g1.y;
  }
`;

const STEP = /* glsl */ `
  ${COMMON}
  uniform sampler2D uState, uL1, uL3, uL4, uL6;
  uniform vec4 uCorner; // the map's corner in the world, cells it was moved by
  uniform vec2 uStep;   // seconds, 1: begin with still water
  uniform vec4 uNow[${MOST_BODIES}];
  uniform vec4 uWas[${MOST_BODIES}];
  uniform vec4 uAlong[${MOST_BODIES}];
  uniform vec4 uDrops[${MOST_DROPS}];
  uniform vec2 uCount;
  ${GROUND_ATLAS_GLSL}
  ${SHADE_GLSL}
  ${RISE_GLSL}
  float waterHere(vec2 xz) {
    vec3 up; float land;
    vec4 g = groundAt(xz, vec2(0.0), up, land);
    float sea = g.w > 0.5 ? ${WATER_LEVEL.toFixed(2)} - g.x : 4.0;
    return max(sea, (brookAt(xz) - 0.5) * 0.5);
  }
  // The room a body takes: full in the middle, gone at its skin.
  float room(vec2 p, vec2 at, vec2 along, float radius) {
    vec2 d = p - at;
    float t = clamp(dot(d, along) / max(dot(along, along), 1e-6), -1.0, 1.0);
    d -= along * t;
    return exp(-dot(d, d) / (radius * radius));
  }
  void main() {
    float dt = uStep.x;
    ivec2 p = ivec2(floor(vUv * ${CELLS}.0)) + ivec2(uCorner.zw);
    vec2 uv = vUv + uCorner.zw / ${CELLS}.0, at = vUv * ${REACH.toFixed(3)};
    bool known = uStep.y < 0.5 && p.x > 0 && p.y > 0 && p.x < ${CELLS - 1} && p.y < ${CELLS - 1};
    float H = waterHere(uCorner.xy + at);
    if (H < 0.015) { gl_FragColor = vec4(0.0, 0.0, 0.0, H); return; }
    vec4 s = vec4(0.0);
    float steep = 0.0, foam = 0.0, fine = 0.0;
    if (known) {
      s = texelFetch(uState, p, 0);
      vec4 l = texelFetch(uState, p - ivec2(1, 0), 0), r = texelFetch(uState, p + ivec2(1, 0), 0), b = texelFetch(uState, p - ivec2(0, 1), 0), f = texelFetch(uState, p + ivec2(0, 1), 0);
      steep = length(vec2(r.x - l.x, f.x - b.x)) / ${(2 * CELL).toFixed(4)};
      foam = mix(s.z, (l.z + r.z + b.z + f.z) * 0.25, 0.10);
      s.x += dt * rise(s.y, H, uv);
      fine = s.y - soft(uL1, uv).x / max(soft(uL1, uv).y, 0.001);
    }
    float churn = 0.0;
    for (int i = 0; i < ${MOST_BODIES}; i++) {
      if (float(i) < uCount.x) {
        vec4 n = uNow[i], w = uWas[i], a = uAlong[i];
        float d = n.z * room(at, n.xy, a.xy, n.w) - w.z * room(at, w.xy, a.zw, n.w);
        s.x += d;
        churn += max(abs(d) / max(dt, 0.004) - 0.75, 0.0) * dt * 1.1;
      }
    }
    for (int i = 0; i < ${MOST_DROPS}; i++) {
      if (float(i) < uCount.y) {
        vec4 d = uDrops[i];
        float r2 = dot(at - d.xy, at - d.xy) / (d.z * d.z);
        s.x -= d.w * (1.0 - r2) * exp(-r2);
        if (d.z > 0.0) churn += min(max(abs(d.w) - 0.025, 0.0) * 22.0, 1.0) * exp(-r2 * 0.7); // (below 0: a clean ring)
      }
    }
    // Too steep, it breaks: foam, and most of its force is gone.
    float breaks = smoothstep(0.45, 1.0, steep);
    foam = foam * exp(-dt * mix(0.55, 1.4, clamp(foam, 0.0, 1.0))) + breaks * dt * 2.6 + churn;
    float most = min(0.45, H * 0.7 + 0.01);
    s.x = clamp(s.x, -most, most);
    s.y -= dt * ${GRAVITY.toFixed(2)} * s.x;
    // At the rim it is swallowed, not thrown back.
    vec2 rim = min(vUv, 1.0 - vUv) * ${REACH.toFixed(1)};
    float edge = 1.0 - smoothstep(0.0, 2.2, min(rim.x, rim.y));
    float tired = exp(-dt * (0.22 + 3.0 * breaks + 7.0 * edge * edge + 0.5 * (1.0 - smoothstep(0.05, 0.3, H))));
    s.y = (s.y - fine * min(dt * 0.9, 0.5)) * tired;
    s.x *= mix(1.0, tired, 0.5);
    gl_FragColor = vec4(s.xy, clamp(foam, 0.0, 1.5), H);
  }
`;

/** Half as fine: field times water, and water, so that land has no say in what its neighbours are. */
const SHRINK = /* glsl */ `
  ${COMMON}
  uniform sampler2D uFrom;
  uniform vec2 uTexel;
  vec2 tap(vec2 d) {
    vec2 uv = vUv + d * uTexel;
    #ifdef FIRST
      vec4 s = textureLod(uFrom, uv, 0.0);
      float wet = smoothstep(0.0, 0.03, s.w);
      return vec2(s.y * wet, wet);
    #else
      return textureLod(uFrom, uv, 0.0).xy;
    #endif
  }
  void main() {
    // 1 3 3 1 each way, in four taps between texels.
    vec2 sum = tap(vec2(-0.75, -0.75)) + tap(vec2(0.75, -0.75)) + tap(vec2(-0.75, 0.75)) + tap(vec2(0.75, 0.75));
    gl_FragColor = vec4(sum * 0.25, 0.0, 1.0);
  }
`;

/** What the picture reads: slope, height, foam. */
const SHOW = /* glsl */ `
  ${COMMON}
  uniform sampler2D uState;
  uniform vec4 uBow;     // the swimmer (metres from the corner), his way
  uniform vec2 uBowMight; // how much of a bow wave he pushes, seconds
  ${BOW_GLSL}
  float bow(ivec2 p, float deep) {
    vec2 d = (vec2(p) + 0.5) * ${CELL.toFixed(4)} - uBow.xy;
    float far = dot(d, d);
    // Further off there is nothing of it: most of the map is spared.
    if (uBowMight.x <= 0.0 || far > 20.0) return 0.0;
    return uBowMight.x * smoothstep(0.1, 0.8, deep) * (1.0 - smoothstep(12.0, 20.0, far)) * bowLift(d, uBow.zw, uBowMight.y);
  }
  vec2 lie(ivec2 p, float own) { vec4 s = texelFetch(uState, clamp(p, ivec2(0), ivec2(${CELLS - 1})), 0); return vec2(s.w < 0.015 ? own : s.x + bow(p, s.w), s.z); }
  void main() {
    ivec2 p = ivec2(floor(vUv * ${CELLS}.0));
    vec4 s = texelFetch(uState, p, 0);
    s.x += bow(p, s.w);
    vec2 l = lie(p - ivec2(1, 0), s.x), r = lie(p + ivec2(1, 0), s.x), b = lie(p - ivec2(0, 1), s.x), f = lie(p + ivec2(0, 1), s.x);
    gl_FragColor = vec4(vec2(r.x - l.x, f.x - b.x) / ${(2 * CELL).toFixed(4)}, s.x, s.z);
  }
`;

/** What floats reads (on the page, two frames late): the same, coarse. */
const TELL = /* glsl */ `
  ${COMMON}
  uniform sampler2D uShow;
  void main() {
    vec4 sum = vec4(0.0);
    for (int i = 0; i < 9; i++) sum += textureLod(uShow, vUv + vec2(float(i % 3) - 1.0, float(i / 3) - 1.0) * ${(2 / CELLS).toFixed(6)}, 0.0);
    gl_FragColor = sum / 9.0;
  }
`;

const map = (size: number, linear = true): THREE.WebGLRenderTarget => new THREE.WebGLRenderTarget(size, size, {
  type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false, minFilter: linear ? THREE.LinearFilter : THREE.NearestFilter, magFilter: linear ? THREE.LinearFilter : THREE.NearestFilter,
});

/** For every shader that shows the surface. */
export const liveUniforms = {
  uLive: { value: (() => { const t = new THREE.DataTexture(new Uint16Array(4), 1, 1, THREE.RGBAFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t; })() as THREE.Texture },
  /** Its corner in the world, 1 / its size, how much of it there is (0: nothing stirs). */
  uLiveAt: { value: new THREE.Vector4(0, 0, 1 / REACH, 0) },
};
export const LIVE_GLSL = /* glsl */ `
  uniform sampler2D uLive;
  uniform vec4 uLiveAt;
  // How far the worked out water has a say here: 1 in its square, 0 outside or while nothing stirs it.
  float liveShare(vec2 xz) {
    vec2 uv = (xz - uLiveAt.xy) * uLiveAt.z, rim = min(uv, 1.0 - uv);
    return smoothstep(0.02, 0.10, min(rim.x, rim.y)) * uLiveAt.w;
  }
  // Slope, height, foam; without the squares of its map (a cubic in four taps).
  vec4 liveAt(vec2 xz) {
    vec2 q = (xz - uLiveAt.xy) * uLiveAt.z * ${CELLS}.0 - 0.5, i = floor(q), f = q - i;
    vec2 f2 = f * f, f3 = f2 * f;
    vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0, w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0, w3 = f3 / 6.0, w2 = 1.0 - w0 - w1 - w3;
    vec2 g0 = w0 + w1, g1 = w2 + w3, a = (i - 0.5 + w1 / g0) / ${CELLS}.0, b = (i + 1.5 + w3 / g1) / ${CELLS}.0;
    return (textureLod(uLive, a, 0.0) * g0.x + textureLod(uLive, vec2(b.x, a.y), 0.0) * g1.x) * g0.y
         + (textureLod(uLive, vec2(a.x, b.y), 0.0) * g0.x + textureLod(uLive, b, 0.0) * g1.x) * g1.y;
  }
  // The water is drawn as a flat sheet: where a look that meets it at \`flat\` really meets the waves on it. (ray: down, length 1)
  vec2 liveMeets(vec2 level, vec3 ray) {
    float high = 0.13, low = -0.07, dy = min(ray.y, -0.03);
    vec2 go = ray.xz / dy, from = level + go * high, step_ = go * (low - high) / 9.0;
    float h = high, was = 0.0, fall = (low - high) / 9.0;
    for (int i = 0; i < 9; i++) {
      from += step_; h += fall;
      float over = h - textureLod(uLive, (from - uLiveAt.xy) * uLiveAt.z, 0.0).z;
      if (over <= 0.0) { float back = over / min(over - was, -1e-5); return from - step_ * clamp(back, 0.0, 1.0); }
      was = over;
    }
    return level;
  }
  // Sunlight on the bed under it: gathered beneath crests, thinned out beneath hollows. (at: on the surface, drop: metres down)
  float liveLens(vec2 at, float drop) {
    vec2 uv = (at - uLiveAt.xy) * uLiveAt.z, e = vec2(1.5 / ${CELLS}.0, 0.0);
    float bends = (textureLod(uLive, uv + e.xy, 0.0).x - textureLod(uLive, uv - e.xy, 0.0).x + textureLod(uLive, uv + e.yx, 0.0).y - textureLod(uLive, uv - e.yx, 0.0).y) / ${(3 * CELL).toFixed(4)};
    // Gathered light has no edge: cut off at a brightest, it lay on the sand as a disc.
    float gathers = -0.25 * min(drop, 2.5) * bends;
    return gathers > 0.0 ? 1.0 + 0.4 * gathers / (0.8 + gathers) : 1.0 / (1.0 - 0.5 * gathers);
  }
`;

class LiveWater {
  private made: {
    states: THREE.WebGLRenderTarget[]; levels: THREE.WebGLRenderTarget[]; show: THREE.WebGLRenderTarget; tell: THREE.WebGLRenderTarget;
    step: UniformMaterial; shrink: UniformMaterial[]; shown: UniformMaterial; told: UniformMaterial; stage: THREE.Scene; quad: THREE.Mesh; lens: THREE.Camera;
  } | null = null;
  /** Corner of the square, on the water (it drifts). */
  private x = 0; private z = 0;
  private fresh = true;
  /** Seconds since anything stirred it. */
  private still = CALM;
  private frame = 0;
  private seconds = 0;
  private asking = false;
  private felt: { data: Uint16Array; x: number; z: number; stride: number; below: boolean } | null = null;
  /** Off: for looking at what it adds. */
  on = true;

  private make() {
    const pass = (fragmentShader: string, uniforms: UniformMap, defines: Record<string, string> = {}): UniformMaterial =>
      shaderMaterial({ vertexShader: FULLSCREEN_VERTEX, fragmentShader, uniforms, defines, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending });
    const states = [map(CELLS), map(CELLS)], levels = Array.from({ length: LEVELS }, (_, i) => map(CELLS >> (i + 1)));
    const show = map(CELLS), tell = map(FEEL, false);
    const list = (n: number) => ({ value: Array.from({ length: n }, () => new THREE.Vector4()) });
    const step = pass(STEP, {
      uState: { value: states[1].texture }, uL1: { value: levels[0].texture }, uL3: { value: levels[2].texture }, uL4: { value: levels[3].texture }, uL6: { value: levels[5].texture },
      uCorner: { value: new THREE.Vector4() }, uStep: { value: new THREE.Vector2() }, uNow: list(MOST_BODIES), uWas: list(MOST_BODIES), uAlong: list(MOST_BODIES), uDrops: list(MOST_DROPS),
      uCount: { value: new THREE.Vector2() }, uGround: { value: groundAtlas.texture }, uShade: { value: woodShade.texture },
    });
    const shrink = levels.map((_, i) => pass(SHRINK, { uFrom: { value: i ? levels[i - 1].texture : states[0].texture }, uTexel: { value: new THREE.Vector2(1, 1).divideScalar(CELLS >> i) } }, i ? {} : { FIRST: '1' }));
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), stage = new THREE.Scene();
    quad.frustumCulled = false;
    stage.add(quad);
    liveUniforms.uLive.value = show.texture;
    return { states, levels, show, tell, step, shrink, shown: pass(SHOW, { uState: { value: states[0].texture }, uBow: { value: new THREE.Vector4() }, uBowMight: { value: new THREE.Vector2() } }), told: pass(TELL, { uShow: { value: show.texture } }), stage, quad, lens: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) };
  }

  /** Frames that are worked out while the game loads, though nothing stirs: its shaders are built then, not at the first splash. */
  private warm = 4;
  private prepare(): void { this.made ??= this.make(); }

  /** How far the surface stands above still water here (m), as it was two frames ago. */
  heave(x: number, z: number): number {
    const f = this.felt;
    if (!f || liveUniforms.uLiveAt.value.w <= 0) return 0;
    const u = ((x - f.x) / REACH) * FEEL - 0.5, v = ((z - f.z) / REACH) * FEEL - 0.5, i = Math.floor(u), j = Math.floor(v);
    if (i < 1 || j < 1 || i > FEEL - 3 || j > FEEL - 3) return 0;
    const at = (a: number, b: number) => THREE.DataUtils.fromHalfFloat(f.data[(f.below ? FEEL - 1 - b : b) * f.stride + a * 4 + 2]), s = u - i, t = v - j;
    return (at(i, j) * (1 - s) + at(i + 1, j) * s) * (1 - t) + (at(i, j + 1) * (1 - s) + at(i + 1, j + 1) * s) * t;
  }

  /** One frame on, outside any other drawing. (x, z): the player; the current there in m/s. */
  update(renderer: THREE.WebGLRenderer, dt: number, x: number, z: number, vx: number, vz: number): void {
    this.prepare();
    const m = this.made!, share = liveUniforms.uLiveAt.value;
    const time = Math.min(dt, 0.05);
    if (this.still >= CALM || Math.abs(this.x + REACH / 2 - x) > REACH || Math.abs(this.z + REACH / 2 - z) > REACH) {
      if (this.still < CALM) this.still = CALM; // carried far off: other water
      this.x = x - REACH / 2; this.z = z - REACH / 2;
      this.fresh = true;
    }
    const lastX = this.x, lastZ = this.z;
    this.x += vx * time; this.z += vz * time;
    const cx = Math.trunc((x - REACH / 2 - this.x) / (CELL * 8)) * 8, cz = Math.trunc((z - REACH / 2 - this.z) / (CELL * 8)) * 8;
    this.x += cx * CELL; this.z += cz * CELL;
    const s = stirs.gather(time, this.x, this.z, lastX + cx * CELL, lastZ + cz * CELL, REACH);
    this.still = s.stirred ? 0 : this.still + time;
    if ((this.still >= CALM || !this.on) && this.warm-- <= 0) { share.w = 0; return; }

    const u = m.step.uniforms;
    u.uCorner.value.set(this.x, this.z, cx, cz);
    u.uStep.value.set(time, this.fresh ? 1 : 0);
    const lay = (to: THREE.Vector4[], from: Float32Array) => to.forEach((v, i) => v.fromArray(from, i * 4));
    lay(u.uNow.value, s.now); lay(u.uWas.value, s.was); lay(u.uAlong.value, s.along); lay(u.uDrops.value, s.drops);
    u.uCount.value.set(s.bodies, s.falls);
    this.fresh = false;

    const before = renderer.getRenderTarget(), shadows = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    const draw = (material: UniformMaterial, to: THREE.WebGLRenderTarget) => { m.quad.material = material; renderer.setRenderTarget(to); renderer.render(m.stage, m.lens); };
    m.states.reverse();
    u.uState.value = m.states[1].texture;
    draw(m.step, m.states[0]);
    m.shrink[0].uniforms.uFrom.value = m.states[0].texture;
    m.shrink.forEach((p, i) => draw(p, m.levels[i]));
    m.shown.uniforms.uState.value = m.states[0].texture;
    const bow = stirs.bow;
    this.seconds = (this.seconds + time) % 600;
    m.shown.uniforms.uBow.value.set(bow.x - this.x, bow.z - this.z, bow.wayX, bow.wayZ);
    m.shown.uniforms.uBowMight.value.set(bow.might, this.seconds);
    draw(m.shown, m.show);
    if (!this.asking && this.frame++ % 2 === 0) { draw(m.told, m.tell); this.ask(renderer, m.tell); }
    renderer.setRenderTarget(before);
    renderer.shadowMap.autoUpdate = shadows;
    share.set(this.x, this.z, 1 / REACH, 1 - THREE.MathUtils.smoothstep(this.still, CALM - 3, CALM - 0.1));
  }

  private ask(renderer: THREE.WebGLRenderer, from: THREE.WebGLRenderTarget): void {
    this.asking = true;
    const { x, z } = this;
    const read = (renderer as unknown as { readRenderTargetPixelsAsync(t: unknown, x: number, y: number, w: number, h: number): Promise<Uint16Array> }).readRenderTargetPixelsAsync(from, 0, 0, FEEL, FEEL);
    void read.then((data) => { this.felt = { data, x, z, stride: Math.max(FEEL * 4, Math.floor(data.length / FEEL)), below: rowsFromBelow(renderer) }; }, () => { this.felt = null; }).finally(() => { this.asking = false; });
  }

  stats() { return { still: this.still, share: liveUniforms.uLiveAt.value.w, x: this.x, z: this.z, bodies: stirs.out.bodies, felt: !!this.felt }; }
}

export const liveWater = new LiveWater();
// Debug: __liveWater.stats(), .on = false, .heave(x, z); __stirs.drop(x, z, radius, height).
if (typeof window !== 'undefined') Object.assign(window as unknown as Record<string, unknown>, { __liveWater: liveWater, __stirs: stirs });
