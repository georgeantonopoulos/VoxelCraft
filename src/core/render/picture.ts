import { crowds } from './crowd';
import { drawn } from './drawn';
import * as THREE from 'three';
import { FULLSCREEN_VERTEX, shaderMaterial, type UniformMap, type UniformMaterial } from './materials';
import { AO_FRAGMENT, BUILD_FRAGMENT, FAR_FRAGMENT, finishFragment, GROW_FRAGMENT, LIGHT_FRAGMENT, SHRINK_FRAGMENT } from './pictureShaders';
import { sceneBehind } from './sceneBehind';
import { waterWaves } from './waterWaves';
import { gpuEngine } from '@core/gpu/gpu';

/**
 * How the picture is made:
 *   scene (a little smaller than the screen, each frame a fraction of a pixel aside)
 *   -> openness (half size) -> scene x openness + sun shafts
 *   -> built up over time to full size (also the anti-aliasing), following what moves (`gpu/motion.ts`)
 *   -> glow -> exposure, tone, grade, sharpening -> screen.
 * Every pass is GLSL through the same bridge as the rest of the game.
 */

export interface PictureOptions { ao: number; shafts: boolean; glow: number }

const GLOW_LEVELS = 6;
/** Longer than any shader takes; one that fails must not stop the picture for ever. */
const LONGEST_HOLD_MS = 6000;
const JITTER_STEPS = 32;
const DEPTH_TO_VIEW = new THREE.Matrix4().set(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 2, -1, 0, 0, 0, 1);

const halton = (i: number, base: number): number => {
  let f = 1, r = 0;
  for (let n = i; n > 0; n = Math.floor(n / base)) { f /= base; r += f * (n % base); }
  return r;
};

/** `name`: what the pass that fills it is called where passes are timed (`gpu/passes.ts`). */
const map = (name: string, filter: THREE.MagnificationTextureFilter = THREE.LinearFilter): THREE.WebGLRenderTarget => {
  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: filter, magFilter: filter, generateMipmaps: false });
  target.texture.name = name;
  return target;
};

export interface Meter { readonly texture: THREE.Texture; update(renderer: THREE.WebGLRenderer, scene: THREE.Texture, dt: number): void; /** Take the next brightness at once, without easing. */ snap(): void }

export class Picture {
  /** Shared with whoever sets the look (`GrovePicture`). */
  readonly sun = { sunUv: new THREE.Vector2(0.5, 0.5), shaftColor: new THREE.Color(1, 0.86, 0.62), strength: 0, aspect: 1 };
  fringe = 0;
  /** The water round the eyes (`underWater.ts`); `wet` 0 = in the air. */
  readonly water = { wet: 0, top: 0, silt: 0, cloudy: 0, sun: new THREE.Vector3(0, 1, 0), key: new THREE.Color(), sky: new THREE.Color() };

  private readonly scene: THREE.WebGLRenderTarget;
  private readonly ao = map('openness', THREE.NearestFilter);
  private readonly lit = map('light');
  /** Distances of the last frame. */
  private readonly wasFar = map('distances', THREE.NearestFilter);
  private built = [map('built up'), map('built up')];
  private readonly down = Array.from({ length: GLOW_LEVELS }, () => map('glow, down'));
  private readonly up = Array.from({ length: GLOW_LEVELS - 1 }, () => map('glow, up'));

  private readonly stage = new THREE.Scene();
  private readonly lens = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));

  private readonly size = { value: new THREE.Vector2(4, 4) };
  private readonly out = { value: new THREE.Vector2(4, 4) };
  private readonly view = { value: new THREE.Vector4() };
  private readonly frame = { value: 0 };
  private readonly back = new THREE.Matrix4();
  private readonly lastView = new THREE.Matrix4();
  private readonly jitter = new THREE.Vector2();
  /** Since when the last picture has been kept on screen; 0 = it is not. */
  private heldSince = 0;
  private fresh = true;

  private readonly passes: { ao: UniformMaterial; light: UniformMaterial; build: UniformMaterial; far: UniformMaterial; shrink: UniformMaterial[]; grow: UniformMaterial[]; finish: UniformMaterial };

  constructor(private readonly options: PictureOptions, grade: string, gradeUniforms: UniformMap, private readonly meter: Meter) {
    const depthTexture = new THREE.DepthTexture(4, 4, THREE.FloatType);
    this.scene = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthTexture, count: 2 });
    this.scene.textures[0].name = 'output';
    this.scene.textures[1].name = 'motion';
    const pass = (fragmentShader: string, uniforms: UniformMap, defines: Record<string, string> = {}) =>
      shaderMaterial({ vertexShader: FULLSCREEN_VERTEX, fragmentShader, uniforms, defines, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending });
    const eye = { uDepth: { value: depthTexture }, uLens: this.view, uSize: this.size, uFrame: this.frame };
    this.passes = {
      ao: pass(AO_FRAGMENT, { ...eye, uRadius: { value: 1.6 } }),
      light: pass(LIGHT_FRAGMENT, {
        ...eye, uScene: { value: this.scene.texture }, uAo: { value: this.ao.texture }, uMotion: { value: this.scene.textures[1] }, uAoPower: { value: options.ao },
        uSunUv: { value: new THREE.Vector2() }, uShafts: { value: 0 }, uShaftColor: { value: this.sun.shaftColor },
        uWet: { value: 0 }, uSilt: { value: 0 }, uCloudy: { value: 0 }, uEye: { value: new THREE.Vector4() }, uTurn: { value: new THREE.Matrix4() }, uWaves: { value: waterWaves.target.texture },
        uWaterSun: { value: this.water.sun }, uWaterKey: { value: this.water.key }, uWaterSky: { value: this.water.sky },
      }, { ...(options.ao > 0 ? { AO: '1' } : {}), ...(options.shafts ? { SHAFTS: '1' } : {}) }),
      build: pass(BUILD_FRAGMENT, {
        uNow: { value: this.lit.texture }, uLast: { value: this.built[1].texture }, ...eye, uWasFar: { value: this.wasFar.texture }, uMotion: { value: this.scene.textures[1] }, uOut: this.out,
        uJitter: { value: this.jitter }, uBack: { value: this.back }, uStart: { value: 1 },
      }),
      far: pass(FAR_FRAGMENT, eye),
      shrink: this.down.map((_, i) => pass(SHRINK_FRAGMENT, { uFrom: { value: i ? this.down[i - 1].texture : null }, uTexel: { value: new THREE.Vector2() } }, i ? {} : { FIRST: '1' })),
      grow: this.up.map((_, i) => pass(GROW_FRAGMENT, {
        uFrom: { value: i === GLOW_LEVELS - 2 ? this.down[i + 1].texture : this.up[i + 1].texture }, uSame: { value: this.down[i].texture },
        uTexel: { value: new THREE.Vector2() }, uWide: { value: 0.62 },
      })),
      finish: pass(finishFragment(grade), {
        ...gradeUniforms, uPicture: { value: this.built[0].texture }, uGlow: { value: this.up[0].texture }, uGlowShare: { value: options.glow },
        uSharpen: { value: 0.55 }, uFringe: { value: 0 }, uOut: this.out,
      }),
    };
    this.quad.frustumCulled = false;
    this.stage.add(this.quad);
  }

  /** The scene may be drawn with fewer pixels than the picture has (`drawn.ts`). When only that changes, what is built up stays. */
  private resize(width: number, height: number): void {
    const w = Math.max(8, Math.round(width * drawn.share)), h = Math.max(8, Math.round(height * drawn.share));
    if (this.scene.width !== w || this.scene.height !== h) {
      this.scene.setSize(w, h);
      this.lit.setSize(w, h);
      this.wasFar.setSize(w, h);
      this.ao.setSize(w >> 1, h >> 1);
      this.size.value.set(w, h);
    }
    if (this.out.value.x === width && this.out.value.y === height) return;
    this.out.value.set(width, height);
    this.built.forEach((t) => t.setSize(width, height));
    let from = new THREE.Vector2(width, height);
    this.down.forEach((t, i) => {
      this.passes.shrink[i].uniforms.uTexel.value.set(1 / from.x, 1 / from.y);
      from = new THREE.Vector2(Math.max(1, from.x >> 1), Math.max(1, from.y >> 1));
      t.setSize(from.x, from.y);
    });
    this.up.forEach((t, i) => {
      t.setSize(this.down[i].width, this.down[i].height);
      this.passes.grow[i].uniforms.uTexel.value.set(1 / this.down[i + 1].width, 1 / this.down[i + 1].height);
    });
    this.fresh = true;
  }

  private draw(renderer: THREE.WebGLRenderer, material: UniformMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(this.stage, this.lens);
  }

  /** Builds the shaders of everything in the scene, off to the side, for exactly the maps `render` draws into. */
  compile(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): Promise<unknown> {
    const maps = renderer as unknown as { setMRT(maps: unknown): void };
    const target = renderer.getRenderTarget();
    maps.setMRT(gpuEngine().sceneMaps);
    renderer.setRenderTarget(this.scene);
    const built = renderer.compileAsync(scene, camera); // takes note of both before it first waits
    maps.setMRT(null);
    renderer.setRenderTarget(target);
    return built;
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, dt: number): void {
    // The last pass writes finished screen values. The canvas (R3F) turns its own tone curve
    // back on whenever it is configured, which would grade the picture twice.
    gpuEngine().buildAside(scene);
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    const canvas = renderer.getDrawingBufferSize(new THREE.Vector2());
    this.resize(canvas.x, canvas.y);
    const { x: w, y: h } = this.size.value;
    const p = this.passes;
    this.frame.value = (this.frame.value + 1) % 1024;

    // ---- the scene, a fraction of a pixel aside ----
    camera.updateMatrixWorld();
    const view = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.back.copy(view).invert().premultiply(this.lastView);
    // Depth maps hold 0..1; the WebGL 2 fallback's view space runs -1..1.
    if (camera.coordinateSystem === THREE.WebGLCoordinateSystem) this.back.multiply(DEPTH_TO_VIEW);
    crowds.gather(camera, false);
    gpuEngine().beginMotion(this.lastView);
    this.lastView.copy(view);
    const step = (this.frame.value % JITTER_STEPS) + 1;
    this.jitter.set(halton(step, 2) - 0.5, halton(step, 3) - 0.5);
    const e = camera.projectionMatrix.elements, e8 = e[8], e9 = e[9];
    e[8] -= (2 * this.jitter.x) / w;
    e[9] += (2 * this.jitter.y) / h;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    this.view.value.set(camera.near, camera.far, 1 / e[0], 1 / e[5]);
    sceneBehind.nextFrame();
    const maps = renderer as unknown as { setMRT(maps: unknown): void };
    maps.setMRT(gpuEngine().sceneMaps);
    renderer.setRenderTarget(this.scene);
    gpuEngine().takeLost();
    gpuEngine().setDetail(Math.min(1, h / canvas.y));
    renderer.render(scene, camera);
    gpuEngine().setDetail(1);
    maps.setMRT(null);
    e[8] = e8; e[9] = e9;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

    // Something that was here is waiting for a new shader: the last whole picture stays on screen.
    const lost = gpuEngine().takeLost(), now = performance.now();
    if (lost.length && now - (this.heldSince ||= now) < LONGEST_HOLD_MS) {
      renderer.setRenderTarget(null);
      return;
    }
    if (this.heldSince) { // on again: nothing of the old picture or its brightness carries over
      gpuEngine().forget(lost);
      this.heldSince = 0;
      this.fresh = true;
      this.meter.snap();
    }

    // ---- light ----
    if (this.options.ao > 0) this.draw(renderer, p.ao, this.ao);
    p.light.uniforms.uSunUv.value.set(this.sun.sunUv.x, 1 - this.sun.sunUv.y);
    p.light.uniforms.uShafts.value = this.sun.strength;
    p.light.uniforms.uWet.value = this.water.wet;
    p.light.uniforms.uSilt.value = this.water.silt;
    p.light.uniforms.uCloudy.value = this.water.cloudy;
    p.light.uniforms.uEye.value.set(camera.matrixWorld.elements[12], camera.matrixWorld.elements[13], camera.matrixWorld.elements[14], this.water.top);
    p.light.uniforms.uTurn.value.copy(camera.matrixWorld);
    this.draw(renderer, p.light, this.lit);

    // ---- built up over time ----
    p.build.uniforms.uLast.value = this.built[1].texture;
    p.build.uniforms.uStart.value = this.fresh ? 1 : 0;
    this.fresh = false;
    this.draw(renderer, p.build, this.built[0]);
    this.draw(renderer, p.far, this.wasFar);
    const picture = this.built[0].texture;

    // ---- glow ----
    p.shrink[0].uniforms.uFrom.value = picture;
    p.shrink.forEach((m, i) => this.draw(renderer, m, this.down[i]));
    for (let i = p.grow.length - 1; i >= 0; i--) this.draw(renderer, p.grow[i], this.up[i]);

    // ---- on screen ----
    this.meter.update(renderer, picture, Math.min(dt, 0.1));
    p.finish.uniforms.uMeter.value = this.meter.texture;
    p.finish.uniforms.uPicture.value = picture;
    p.finish.uniforms.uFringe.value = this.fringe;
    this.draw(renderer, p.finish, null);
    this.built.reverse();
  }

  dispose(): void {
    [this.scene, this.ao, this.lit, this.wasFar, ...this.built, ...this.down, ...this.up].forEach((t) => t.dispose());
    const { shrink, grow, ...single } = this.passes;
    [...Object.values(single), ...shrink, ...grow].forEach((m) => m.dispose());
    this.quad.geometry.dispose();
  }
}
