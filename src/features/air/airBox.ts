import * as THREE from 'three';
import { rowsFromBelow } from '@core/gpu/readBack';
import { FULLSCREEN_VERTEX, shaderMaterial, type UniformMap, type UniformMaterial } from '@core/render/materials';
import { getNoiseTexture } from '@core/memory/sharedResources';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { sceneBehind } from '@core/render/sceneBehind';
import {
  freePass, gasPass, LAND, lookFrag, LOOK_VERT, MOST_BURNERS, MOST_PUSHERS, pressPass, SPARK_FRAG, SPARK_VERT, sparkPass, SPARKS, squeezePass, windPass, type AirGrid,
} from './airShaders';
import type { Burner, Pusher } from './burners';

/** Steps to the pressure each frame. The last frame's is where it starts from, so few are enough. */
const PRESSES = 5;

/**
 * One box of air that is worked out (`airShaders.ts`): its maps, one frame's work, and its picture. Where it stands,
 * what burns and what moves in it, others say (`FireAir.tsx`). While it is off it costs nothing.
 */
export class AirBox {
  readonly size: THREE.Vector3;
  /** Its corner in the world. */
  readonly corner = new THREE.Vector3();
  readonly picture: THREE.Mesh;
  readonly sparks: THREE.Mesh;
  /** What is solid, by columns: up to where the ground reaches, from where to where a roof (m in the box). */
  readonly land = new THREE.DataTexture(new Uint16Array(LAND * LAND * 4), LAND, LAND, THREE.RGBAFormat, THREE.HalfFloatType);
  private readonly wind: THREE.WebGLRenderTarget[]; private readonly gas: THREE.WebGLRenderTarget[]; private readonly press: THREE.WebGLRenderTarget[]; private readonly flying: THREE.WebGLRenderTarget[];
  private readonly m: Record<'wind' | 'gas' | 'squeeze' | 'press' | 'free' | 'spark', UniformMaterial>;
  private readonly stage = new THREE.Scene();
  private readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private readonly lens = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly step = new THREE.Vector4();
  /** Off: for looking at what it adds. */
  on = true;
  private fresh = true;
  private time = 0;

  constructor(readonly grid: AirGrid, looks = { steps: 96, climbs: 14, burnt: 1.3 }) {
    const g = grid, w = g.nx * g.across, h = g.ny * Math.ceil(g.nz / g.across);
    this.size = new THREE.Vector3(g.nx, g.ny, g.nz).multiplyScalar(g.cell);
    this.step.w = looks.climbs;
    const map = (mw = w, mh = h, linear = true) => new THREE.WebGLRenderTarget(mw, mh, {
      type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false, minFilter: linear ? THREE.LinearFilter : THREE.NearestFilter, magFilter: linear ? THREE.LinearFilter : THREE.NearestFilter,
    });
    this.wind = [map(), map()]; this.gas = [map(), map()]; this.press = [map(w, h, false), map(w, h, false)]; this.flying = [map(SPARKS, 1, false), map(SPARKS, 1, false)];
    this.land.minFilter = this.land.magFilter = THREE.NearestFilter;
    const at = (t: THREE.WebGLRenderTarget) => ({ value: t.texture as THREE.Texture }), list = (n: number) => ({ value: Array.from({ length: n }, () => new THREE.Vector4()) });
    const noise = { value: getNoiseTexture() }, uStep = { value: this.step }, uLand = { value: this.land as THREE.Texture };
    const pass = (fragmentShader: string, uniforms: UniformMap) => shaderMaterial({ vertexShader: FULLSCREEN_VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending });
    this.m = {
      wind: pass(windPass(g), { uWind: at(this.wind[0]), uGas: at(this.gas[0]), uLand, uNoiseTexture: noise, uStep, uBreeze: { value: new THREE.Vector3() }, uPusher: list(MOST_PUSHERS), uPushing: list(MOST_PUSHERS), uPushers: { value: 0 } }),
      gas: pass(gasPass(g), { uWind: at(this.wind[0]), uGas: at(this.gas[0]), uLand, uNoiseTexture: noise, uStep, uBurner: list(MOST_BURNERS), uGives: list(MOST_BURNERS), uBurners: { value: 0 }, uBurnt: { value: looks.burnt } }),
      squeeze: pass(squeezePass(g), { uWind: at(this.wind[0]), uPress: at(this.press[0]), uGas: at(this.gas[0]), uLand, uStep }),
      press: pass(pressPass(g), { uPress: at(this.press[0]) }),
      free: pass(freePass(g), { uWind: at(this.wind[0]), uPress: at(this.press[0]) }),
      spark: pass(sparkPass(g), { uSparks: at(this.flying[0]), uWind: at(this.wind[0]), uStep, uFrom: { value: new THREE.Vector4() } }),
    };
    this.quad.frustumCulled = false;
    this.stage.add(this.quad);

    const seen: UniformMap = {
      uCorner: { value: this.corner }, uDay: { value: 1 }, uShare: { value: 0 },
    };
    // Its colour is added as it is, what is behind goes by how much it hides (see TorchFlame).
    const airy = { transparent: true, depthWrite: false, fleeting: true, toneMapped: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor } as const;
    const look = shaderMaterial({
      ...airy, vertexShader: LOOK_VERT, fragmentShader: lookFrag(g, looks.steps), side: THREE.BackSide, depthTest: false,
      uniforms: {
        ...seen, uGas: at(this.gas[0]), uNoiseTexture: noise, uBehindDepth: sceneBehind.uniforms.uBehindDepth, uHasBehind: sceneBehind.uniforms.uHasBehind, uNearFar: sceneBehind.uniforms.uNearFar,
        uGlow: { value: new THREE.Vector4() }, uSkyLight: { value: new THREE.Color() }, uKeyLight: sharedUniforms.uKeyLight, uSunDir: sharedUniforms.uSunDir, uTime: { value: 0 }, uTick: { value: 0 },
      },
    });
    this.picture = new THREE.Mesh(new THREE.BoxGeometry(this.size.x, this.size.y, this.size.z).translate(this.size.x / 2, this.size.y / 2, this.size.z / 2), look);
    this.picture.onBeforeRender = (renderer, _scene, camera) => sceneBehind.capture(renderer as THREE.WebGLRenderer, camera);
    const one = new THREE.PlaneGeometry(1, 1), many = new THREE.InstancedBufferGeometry();
    many.index = one.index; many.setAttribute('position', one.getAttribute('position')); many.setAttribute('uv', one.getAttribute('uv'));
    many.setAttribute('aWhich', new THREE.InstancedBufferAttribute(Float32Array.from({ length: SPARKS }, (_, i) => i), 1));
    many.instanceCount = SPARKS;
    this.sparks = new THREE.Mesh(many, shaderMaterial({ ...airy, vertexShader: SPARK_VERT(g), fragmentShader: SPARK_FRAG, side: THREE.DoubleSide, uniforms: { ...seen, uSparks: at(this.flying[0]), uWind: at(this.wind[0]) } }));
    for (const mesh of [this.picture, this.sparks]) { mesh.frustumCulled = false; mesh.renderOrder = 3; mesh.visible = false; mesh.userData.cost = 'live fire'; }
    this.sparks.renderOrder = 4;
    this.open();
  }

  /** Nothing solid in it but the ground at its bottom. */
  open(): void { for (let i = 0; i < LAND * LAND; i++) this.column(i, 0, 99, 99); }
  column(i: number, ground: number, from: number, to: number): void {
    (this.land.image.data as unknown as Uint16Array).set([ground, from, to, 0].map((v) => THREE.DataUtils.toHalfFloat(THREE.MathUtils.clamp(v, -99, 99))), i * 4);
    this.land.needsUpdate = true;
  }

  /** Set it down elsewhere, empty. */
  place(x: number, y: number, z: number): void { this.corner.set(x, y, z); this.fresh = true; }

  /** One frame on, outside any other drawing. */
  update(renderer: THREE.WebGLRenderer, dt: number, burners: readonly Burner[], pushers: readonly Pusher[], breeze: THREE.Vector3, share: number, day: number): void {
    const { m, grid: { cell } } = this;
    this.time += dt;
    // Two short steps are as good as a long one, and a stutter is no storm.
    this.step.set(Math.min(dt, 0.04), this.fresh ? 1 : 0, this.time % 600, this.step.w);
    const local = (to: THREE.Vector4, x: number, y: number, z: number, w: number) => to.set((x - this.corner.x) / cell, (y - this.corner.y) / cell, (z - this.corner.z) / cell, w);
    const wu = m.wind.uniforms, gu = m.gas.uniforms;
    wu.uBreeze.value.copy(breeze);
    const pushing = pushers.slice(0, MOST_PUSHERS), burning = burners.slice(0, MOST_BURNERS);
    wu.uPushers.value = pushing.length;
    pushing.forEach((p, i) => { local(wu.uPusher.value[i], p.x, p.y, p.z, p.radius / cell); wu.uPushing.value[i].set(p.vx, p.vy, p.vz, p.half / cell); });
    gu.uBurners.value = burning.length;
    burning.forEach((b, i) => { local(gu.uBurner.value[i], b.x, b.y, b.z, b.radius / cell); gu.uGives.value[i].set(b.gas, b.smoke, b.steam, b.flat); });

    const before = renderer.getRenderTarget(), shadows = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    const draw = (material: UniformMaterial, to: THREE.WebGLRenderTarget) => { this.quad.material = material; renderer.setRenderTarget(to); renderer.render(this.stage, this.lens); };
    const use = (material: UniformMaterial, name: string, from: THREE.WebGLRenderTarget) => { material.uniforms[name].value = from.texture; };

    const { wind, gas, press, flying } = this;
    use(m.wind, 'uWind', wind[0]); use(m.wind, 'uGas', gas[0]); draw(m.wind, wind[1]);
    // The gas goes by the wind as it was freed of pressure, not by the one in the making.
    use(m.gas, 'uWind', wind[0]); use(m.gas, 'uGas', gas[0]); draw(m.gas, gas[1]); gas.reverse();
    use(m.squeeze, 'uWind', wind[1]); use(m.squeeze, 'uGas', gas[0]); use(m.squeeze, 'uPress', press[0]); draw(m.squeeze, press[1]); press.reverse();
    for (let i = 0; i < PRESSES; i++) { use(m.press, 'uPress', press[0]); draw(m.press, press[1]); press.reverse(); }
    use(m.free, 'uWind', wind[1]); use(m.free, 'uPress', press[0]); draw(m.free, wind[0]);
    const main = burning.reduce<Burner | null>((most, b) => (b.gas > (most?.gas ?? 0.2) ? b : most), null);
    const su = m.spark.uniforms;
    if (main) su.uFrom.value.set(main.x - this.corner.x, main.y - this.corner.y, main.z - this.corner.z, main.sparks);
    else su.uFrom.value.w = 0;
    use(m.spark, 'uWind', wind[0]); use(m.spark, 'uSparks', flying[0]); draw(m.spark, flying[1]); flying.reverse();
    renderer.setRenderTarget(before);
    renderer.shadowMap.autoUpdate = shadows;
    this.fresh = false;

    const look = (this.picture.material as UniformMaterial).uniforms, fly = (this.sparks.material as UniformMaterial).uniforms, fog = sharedUniforms.uFogColor.value as THREE.Color;
    look.uGas.value = gas[0].texture;
    fly.uSparks.value = flying[0].texture; fly.uWind.value = wind[0].texture;
    look.uDay.value = day; look.uShare.value = share;
    look.uTime.value = this.time % 600; look.uTick.value++;
    look.uSkyLight.value.copy(fog).multiplyScalar(0.85);
    if (main) look.uGlow.value.set(main.x - this.corner.x, main.y - this.corner.y, main.z - this.corner.z, main.gas * day);
    else look.uGlow.value.w *= Math.exp(-dt * 4);
    this.picture.position.copy(this.corner);
    this.picture.visible = this.sparks.visible = share > 0.002;
  }

  /** For checks: how high it burns (m), how much smoke and steam there is and at what height it hangs, and which way it leans. */
  async stats(renderer: { readRenderTargetPixelsAsync: (t: THREE.WebGLRenderTarget, x: number, y: number, w: number, h: number) => Promise<unknown> }): Promise<{ flame: number; smoke: number; steam: number; smokeAt: number; leans: [number, number] }> {
    const g = this.grid, w = g.nx * g.across, h = g.ny * Math.ceil(g.nz / g.across), px = (await renderer.readRenderTargetPixelsAsync(this.gas[0], 0, 0, w, h)) as Uint16Array;
    // Rows may be padded.
    const row = px.length / h, below = rowsFromBelow(renderer), f = THREE.DataUtils.fromHalfFloat, out = { flame: 0, smoke: 0, steam: 0, smokeAt: 0, leans: [0, 0] as [number, number] };
    let hot = 0;
    for (let z = 0; z < g.nz; z++) for (let y = 0; y < g.ny; y++) for (let x = 0; x < g.nx; x++) {
      const at = Math.floor(z / g.across) * g.ny + y, i = (below ? h - 1 - at : at) * row + ((z % g.across) * g.nx + x) * 4;
      const heat = f(px[i]), gas = f(px[i + 1]), smoke = f(px[i + 2]);
      if (gas > 0.15 && heat > 0.15) out.flame = Math.max(out.flame, (y + 0.5) * g.cell);
      out.smoke += smoke; out.steam += f(px[i + 3]); out.smokeAt += smoke * (y + 0.5) * g.cell;
      hot += heat; out.leans[0] += heat * ((x + 0.5) / g.nx - 0.5) * this.size.x; out.leans[1] += heat * ((z + 0.5) / g.nz - 0.5) * this.size.z;
    }
    out.smokeAt /= Math.max(out.smoke, 1e-6);
    for (const k of [0, 1] as const) out.leans[k] /= Math.max(hot, 1e-6);
    return out;
  }

  off(): void { this.picture.visible = this.sparks.visible = false; }
}
