import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { crowds, SHADOW_LAYER } from '@core/render/crowd';
import { AIR_GLSL, SUN_SHADOW_GLSL } from '@core/render/airAndSun';
import { buildGlsl, createStage, type Nd } from './glsl';
import { definesOf, stageOf, AIR } from './textMaterial';

/**
 * The sun. One light in the scene carries four shadow maps:
 * three cascades and one looking straight down (how much sky a point sees).
 * `AtmosphereManager` places their cameras and says when each is due; the
 * reading is GLSL text (`airAndSun.ts`).
 */

/** Draws every object into the shadow maps: one material for all maps, so each shape needs one program. */
class SunShadowMaterial extends THREE.NodeMaterial {
  readonly isShadowPassMaterial = true;

  constructor() {
    super();
    this.name = 'SunShadow';
    this.colorNode = TSL.vec4(0, 0, 0, 1);
    this.blending = THREE.NoBlending;
    this.fog = false;
  }

  setupPosition(builder: Nd): Nd {
    const given = this.positionNode as Nd;
    if (!given?._form) return super.setupPosition(builder);
    given._form.run(builder);
    TSL.positionLocal.assign(stageOf(builder).scope.csm_Position);
    this.positionNode = null; // the text replaces what the object's own node would do after instancing
    const out = super.setupPosition(builder);
    this.positionNode = given;
    return out;
  }
}
const shadowMaterial = new SunShadowMaterial();

type SunLight = THREE.DirectionalLight;
interface Reading { sun: Nd; open: Nd }

export class SunShadowNode extends THREE.ShadowBaseNode {
  private readonly maps: Nd[];
  private readonly readings = new WeakMap<object, Reading>();
  private busy = false;

  constructor(private readonly lights: SunLight[]) {
    super(lights[0]);
    this.maps = lights.map((light) => {
      const node: Nd = new THREE.ShadowNode(light, light.shadow);
      node.getShadowMaterial = () => shadowMaterial;
      return node;
    });
  }

  private prepare(builder: Nd): void {
    this.maps.forEach((node, i) => {
      if (node.shadowMap) return;
      const { shadow } = this.lights[i];
      const { shadowMap, depthTexture } = node.setupRenderTarget(shadow, builder);
      depthTexture.compareFunction = null; // read as plain depth
      depthTexture.minFilter = depthTexture.magFilter = THREE.NearestFilter;
      const camera = shadow.camera as THREE.OrthographicCamera & { coordinateSystem: number };
      camera.coordinateSystem = builder.renderer.coordinateSystem;
      camera.updateProjectionMatrix();
      node.shadowMap = shadowMap;
      shadow.map = shadowMap;
      shadow.needsUpdate = true;
    });
  }

  /** How much sun and sky reach the pixel being drawn. */
  read(builder: Nd): Reading {
    let reading = this.readings.get(builder);
    if (reading) return reading;
    this.prepare(builder);
    const own = stageOf(builder);
    const push = own.hooks.SUN_PUSH?.();
    const eye: Nd = TSL.positionWorld;
    const at: Nd = (push ? eye.add(AIR.airSun.xyz.mul(push)) : eye).toVar();
    const off: Nd = TSL.normalWorldGeometry;
    const coords = this.lights.map((light) => {
      const c: Nd = TSL.uniform(light.shadow.matrix).setGroup(TSL.renderGroup).mul(TSL.vec4(at.add(off.mul(light.shadow.normalBias)), 1)).xyz.toVar();
      return TSL.vec4(c.x, c.y.oneMinus(), c.z, 1).toVar();
    });
    const list = (items: Nd[]) => ({ element: (i: number) => items[i] });
    const stage = createStage({
      ...AIR,
      vDirectionalShadowCoord: list(coords),
      directionalShadowMap: list(this.maps.map((m) => TSL.texture(m.shadowMap.depthTexture))),
      directionalLightShadows: list(this.lights.map((l) => ({ shadowBias: TSL.float(l.shadow.bias), shadowMapSize: TSL.vec2(l.shadow.mapSize.x, l.shadow.mapSize.y) }))),
    });
    const f = buildGlsl(SUN_SHADOW_GLSL, stage, {}, own.defines.has('SUN_CHEAP') ? { SUN_CHEAP: '1' } : {});
    // What a flat picture of a round thing keeps from itself (farTrees.ts).
    const kept = own.hooks.SUN_KEPT?.(), keptSky = own.hooks.SKY_KEPT?.();
    reading = { sun: (kept ? f.sunShadow().mul(kept) : f.sunShadow()).toVar(), open: (keptSky ? f.skyOpen().mul(keptSky) : f.skyOpen()).toVar() };
    this.readings.set(builder, reading);
    return reading;
  }

  setup(builder: Nd): Nd {
    return this.read(builder).sun;
  }

  updateBefore(frame: Nd): undefined {
    if (this.busy || frame.renderer._precompilationState !== null) return undefined;
    this.busy = true;
    this.maps.forEach((node, i) => {
      const { shadow } = this.lights[i];
      if (!node.shadowMap || !shadow.needsUpdate) return;
      shadow.updateMatrices(this.lights[i]);
      crowds.gather(shadow.camera, true);
      shadow.camera.layers.enable(SHADOW_LAYER);
      node.updateShadow(frame);
      shadow.needsUpdate = false;
    });
    this.busy = false;
    return undefined;
  }

  dispose(): void {
    this.maps.forEach((m) => { m.shadowMap?.dispose(); m.shadowMap = null; });
    super.dispose();
  }
}

let sun: SunShadowNode | null = null;

/** Make the first light the sun with four maps; the others only lend their cameras. */
export const createSun = (lights: SunLight[]): (() => void) => {
  sun = new SunShadowNode(lights);
  (lights[0].shadow as Nd).shadowNode = sun;
  lights[0].userData.sun = true;
  lights.slice(1).forEach((l) => { l.visible = false; });
  const mine = sun;
  return () => { mine.dispose(); if (sun === mine) sun = null; };
};

/** Share of open sky above the pixel being drawn (null: this object takes no shadow). */
export const skyOpenness = (builder: Nd): Nd | null =>
  (sun && builder.object.receiveShadow && builder.renderer.shadowMap.enabled ? sun.read(builder).open : null);

/** Aerial perspective for the whole scene (`scene.fogNode`). */
export const createAir = (): Nd => (TSL as Nd).Fn((builder: Nd) => {
  const { hooks } = stageOf(builder);
  const { applyAir } = buildGlsl(AIR_GLSL, createStage(AIR), {}, definesOf(builder));
  return TSL.vec4(applyAir(TSL.output.rgb, TSL.positionWorld.sub(TSL.cameraPosition), hooks.AIR_LIGHT?.() ?? TSL.float(1)), TSL.output.a);
})();
