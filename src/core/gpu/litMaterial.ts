import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { buildGlsl, type Nd, type Uniforms } from './glsl';
import { definesOf, stageOf } from './textMaterial';
import { motionOutput, writeMotion } from './motion';
import { skyOpenness } from './sunShadow';
import { readBounce, type BounceReading } from './bounceLight';

/** Options of a lit material written as GLSL text: what three-custom-shader-material takes. */
export interface LitOptions extends THREE.MeshPhysicalMaterialParameters {
  baseMaterial?: unknown;
  vertexShader?: string;
  fragmentShader?: string;
  uniforms?: Uniforms;
  defines?: Record<string, unknown>;
  /** What the vertex text calls that is not in it: lists on the chip (`compute.ts`). The same text must always mean the same lists. */
  names?: Record<string, unknown>;
}

/** What the text writes, by the names it already uses. */
const OUT: Record<string, Nd> = {
  csm_Position: TSL.property('vec3', 'csm_Position'),
  csm_Normal: TSL.property('vec3', 'csm_Normal'),
  /** Optional: where in the world the vertex was a frame ago (`motion.ts`). */
  csm_PositionLast: TSL.property('vec3', 'csm_PositionLast'),
  /** The same, but inside the object: for what sways and can also be moved as a whole (a tree that falls). */
  csm_LocalLast: TSL.property('vec3', 'csm_LocalLast'),
  csm_DiffuseColor: TSL.property('vec4', 'csm_DiffuseColor'),
  csm_Roughness: TSL.property('float', 'csm_Roughness'),
  csm_Metalness: TSL.property('float', 'csm_Metalness'),
  csm_Emissive: TSL.property('vec3', 'csm_Emissive'),
  csm_AO: TSL.property('float', 'csm_AO'),
  csm_FragNormal: TSL.property('vec3', 'csm_FragNormal'),
};
const visible: Nd = OUT.csm_AO.oneMinus();

interface Text { vertexShader?: string; fragmentShader?: string; defines?: Record<string, unknown>; uniforms: Uniforms; names?: Record<string, unknown> }

const runVertex = (builder: Nd, text: Text): void => {
  const stage = stageOf(builder);
  Object.assign(stage.scope, OUT, text.names);
  OUT.csm_Position.assign(TSL.positionGeometry);
  if (builder.geometry.hasAttribute('normal')) OUT.csm_Normal.assign(TSL.normalGeometry);
  if (text.vertexShader) buildGlsl(text.vertexShader, stage, text.uniforms, definesOf(builder, text.defines)).main();
};

/** How an object with this text looks to the sun: its moved vertices and its holes. One set of nodes per text. */
export interface ShadowForm { run: (builder: Nd) => void; key: string; mask: Nd | null }
const forms = new Map<string, ShadowForm & { position: Nd }>();

const shadowForm = (text: Text): ShadowForm & { position: Nd } => {
  const key = JSON.stringify([text.vertexShader ?? '', text.fragmentShader ?? '', text.defines ?? {}]);
  let form = forms.get(key);
  if (!form) {
    const run = (builder: Nd) => runVertex(builder, text);
    const position: Nd = TSL.vec3(TSL.positionLocal); // stands for the text: SunShadowMaterial runs `form` in its place
    const mask = text.fragmentShader ? (TSL as Nd).Fn((builder: Nd) => {
      const stage = stageOf(builder);
      Object.assign(stage.scope, OUT);
      buildGlsl(text.fragmentShader!, stage, text.uniforms, definesOf(builder, text.defines)).main();
      return TSL.bool(true);
    })() : null;
    form = { run, key, mask, position };
    position._form = form; // underscore: three.js walks every other property looking for nodes
    forms.set(key, form);
  }
  return form;
};

class WorldLighting extends THREE.PhysicalLightingModel {
  private leaf(builder: Nd): Nd { return stageOf(builder).hooks.LEAF_TRANSMIT?.() ?? null; }

  /**
   * How far a leaf stands between the eye and the sun (0..1). Its lighting normal is the crown's, bent
   * out of its own plane, so this asks the leaf as it is drawn (`LEAF_FLAT`), or the lines of sight for
   * a card that shows a whole tree (`LEAF_CARD`).
   */
  private against(builder: Nd, sun: Nd): Nd | null {
    const { defines } = stageOf(builder);
    if (defines.has('LEAF_FLAT')) {
      const plane: Nd = (TSL as Nd).normalize((TSL as Nd).cross(TSL.positionView.dFdx(), TSL.positionView.dFdy()));
      return TSL.smoothstep(-0.02, 0.06, plane.dot(sun).mul(plane.dot(TSL.positionViewDirection)).negate());
    }
    return defines.has('LEAF_CARD') ? TSL.smoothstep(-0.1, 0.5, TSL.positionViewDirection.dot(sun).negate()) : null;
  }

  direct(data: Nd, builder?: Nd): void {
    const leaf = data.lightNode?.light?.userData.sun ? this.leaf(builder) : null;
    const against: Nd = leaf && this.against(builder, data.lightDirection)?.toVar();
    if (!against) (super.direct as Nd)(data, builder);
    else {
      // Nothing mirrors a sun that stands behind it. Unchecked, the mirror was at its strongest there
      // (a grazing look at a surface turned away) and laid white over the green.
      const { directSpecular, directDiffuse } = data.reflectedLight;
      const gloss = directSpecular.toVar(), matt = directDiffuse.toVar();
      (super.direct as Nd)(data, builder);
      // A spray of leaves is lit as one smooth piece of the crown, and mirrored the sun as one: whole
      // sprays stood white, like cut paper. `LEAF_GLOSS` says how much of that a place really throws back.
      const shine: Nd = stageOf(builder).hooks.LEAF_GLOSS?.() ?? TSL.float(1);
      directSpecular.assign(gloss.add(directSpecular.sub(gloss).mul(shine).mul(against.oneMinus())));
      if (stageOf(builder).defines.has('LEAF_FLAT')) directDiffuse.assign(TSL.mix(directDiffuse, matt, against));
    }
    if (!leaf) return;
    // Light through a thin leaf: seen from its shaded side, strongest against the sun.
    const facing: Nd = TSL.normalView.dot(data.lightDirection);
    let back: Nd = TSL.float(0.25).sub(facing.mul(0.75)).saturate();
    if (against && stageOf(builder).defines.has('LEAF_FLAT')) back = TSL.mix(back, back.max(facing.abs().mul(0.6).add(0.3)), against);
    const see = TSL.positionViewDirection.negate().dot(data.lightDirection).saturate().pow(5).mul(1.6).add(0.55);
    data.reflectedLight.directDiffuse.addAssign(data.lightColor.mul(leaf).mul(back.mul(see).mul(1 / Math.PI)));
  }

  /**
   * Inside the nets of probes: the sky as far as it is really seen from here, and what the sunlit things around throw
   * back, instead of one mean colour of the land. Outside them, the plain light as it always was.
   */
  private bounce(builder: Nd, net: BounceReading, open: Nd, shade: Nd, leaf: boolean): void {
    const { iblIrradiance, radiance } = builder.context;
    const { airShade } = stageOf(builder).scope;
    const plain: Nd = iblIrradiance.mul(1 / Math.PI).toVar();
    const sky = plain.sub(net.ground).max(0).mul(net.undim);
    // The look straight up sees single leaves and boards, the probes the whole of a place: for what faces up the darker one is right.
    const up: Nd = TSL.normalWorld.y.mul(0.5).add(0.5);
    const seen: Nd = (TSL.mix(net.sky, net.sky.min(open), up) as Nd).toVar();
    const through: Nd = shade.sub(TSL.vec3(open)).max(0); // what comes through the leaves
    // In a wood the sky seen sideways comes through leaves too, and has lost some of its blue to them.
    const filtered: Nd = TSL.mix(TSL.vec3(1), TSL.vec3(0.95, 1.0, 0.66), open.oneMinus().mul(airShade.x).clamp(0, 1));
    let now: Nd = sky.mul(leaf ? shade : filtered.mul(seen).add(through)).add(net.light);
    // An eye gets used to a dim room, this picture has no such eye: what gets less than a fifth of the open field's light is
    // lifted a little, and what gets none stays black.
    const dim: Nd = TSL.luminance(now).div(TSL.luminance(plain).mul(net.undim).mul(0.2).add(1e-6)).clamp(0.02, 1);
    now = now.mul(dim.pow(-0.35));
    // Ground carries a coarse sky light of its own, baked into it: the nets know better.
    const baked: Nd = stageOf(builder).hooks.SKY_BAKED?.();
    if (baked) now = now.div(baked.max(0.02));
    now = now.max(plain.mul(shade).mul(net.least));
    iblIrradiance.assign(TSL.mix(plain.mul(shade), now, net.share).mul(Math.PI));
    const mirror: Nd = open.mul(open), within: Nd = leaf ? mirror : seen.mul(seen).mul(net.undim).div(baked ? baked.max(0.1) : 1);
    radiance.mulAssign((TSL.mix(mirror, within, net.share) as Nd).mul(leaf ? 0.22 : 1));
  }

  indirect(builder: Nd): void {
    const open = skyOpenness(builder);
    if (open) {
      const { irradiance, iblIrradiance, radiance } = builder.context;
      const { airShade } = stageOf(builder).scope;
      const leaf = !!stageOf(builder).hooks.LEAF_TRANSMIT;
      // Where leaves hide the sky, some of its light still comes through them, green and warm.
      // Not on what lies on a leaf (`LEAF_COVERED`: snow), which is as white as anywhere.
      const covered: Nd = stageOf(builder).hooks.LEAF_COVERED?.() ?? TSL.float(0);
      let shade: Nd = TSL.vec3(open).add(TSL.mix(TSL.vec3(0.30, 0.34, 0.12), TSL.vec3(0.32, 0.34, 0.36), covered).mul(open.oneMinus().mul(airShade.x)));
      // Inside a crown the sky's blue is filtered to green, and leaves mirror each other more than the sky.
      if (leaf) shade = shade.mul(TSL.mix(TSL.vec3(0.92, 1.0, 0.62), TSL.vec3(1.0), covered));
      shade = shade.toVar();
      // Not for blades, leaves and flowers: there it cost a fifth of the whole picture, and nobody saw it.
      const net = stageOf(builder).defines.has('SUN_CHEAP') ? null : readBounce(builder);
      if (net) this.bounce(builder, net, open, shade, leaf);
      else iblIrradiance.mulAssign(shade);
      irradiance.mulAssign(shade);
      if (!net) radiance.mulAssign(open.mul(open).mul(leaf ? 0.22 : 1));
    }
    (super.indirect as Nd)(builder);
  }
}

/** The one lit material: three.js's physical shading, our sun, sky shade and air. */
export class WorldMaterial extends THREE.MeshStandardNodeMaterial {
  readonly uniforms: Uniforms;
  private _text: Text | null = null;

  constructor({ vertexShader, fragmentShader, uniforms = {}, defines, names, baseMaterial: _base, ...rest }: LitOptions = {}) {
    super();
    this.uniforms = uniforms;
    this.mrtNode = motionOutput;
    if (vertexShader || fragmentShader) {
      this._text = { vertexShader, fragmentShader, defines, uniforms, names };
      this.roughnessNode = OUT.csm_Roughness;
      this.metalnessNode = OUT.csm_Metalness;
      this.emissiveNode = OUT.csm_Emissive;
      this.aoNode = visible;
      this.castShadowFrom({ vertexShader, defines: { ...defines, SHADOW_PASS: '1' }, uniforms, names });
    }
    this.setValues(rest as THREE.MeshStandardMaterialParameters);
  }

  /** What the shadow maps draw, when it is not simply the vertex text (leaves with holes, cards facing the sun). */
  castShadowFrom(text: Text): void {
    if (!text.vertexShader && !text.fragmentShader) { this.castShadowPositionNode = this.maskShadowNode = null; return; }
    const form = shadowForm(text);
    this.castShadowPositionNode = form.position;
    this.maskShadowNode = form.mask;
  }

  /** Movement is only written where the picture asks for it, not on the hand-work stage or in reflections. */
  setup(builder: Nd): void {
    if (!builder.renderer.getMRT()) this.mrtNode = null;
    super.setup(builder);
    this.mrtNode = motionOutput;
  }

  customProgramCacheKey(): string {
    const t = this._text;
    return super.customProgramCacheKey() + (t ? JSON.stringify([t.vertexShader, t.fragmentShader, t.defines]) : '');
  }

  setupPosition(builder: Nd): Nd {
    if (this._text) {
      runVertex(builder, this._text);
      TSL.positionLocal.assign(OUT.csm_Position);
      if (builder.geometry.hasAttribute('normal')) TSL.normalLocal.assign(OUT.csm_Normal);
    }
    const out = super.setupPosition(builder);
    const text = this._text?.vertexShader ?? '', local = text.includes('csm_LocalLast');
    writeMotion(local ? OUT.csm_LocalLast : text.includes('csm_PositionLast') ? OUT.csm_PositionLast : null, text.includes('#define SWAYS'), local);
    return out;
  }

  setupDiffuseColor(builder: Nd): void {
    const t = this._text;
    if (!t?.fragmentShader) { super.setupDiffuseColor(builder); this.writeDefaults(builder); return; }
    const stage = stageOf(builder);
    Object.assign(stage.scope, OUT, { diffuseColor: TSL.diffuseColor });
    OUT.csm_DiffuseColor.assign(TSL.vec4((TSL.materialColor as Nd).rgb, TSL.materialOpacity));
    this.writeDefaults(builder);
    const built = buildGlsl(t.fragmentShader, stage, t.uniforms, definesOf(builder, t.defines), true);
    built.main();
    TSL.diffuseColor.assign(OUT.csm_DiffuseColor);
    if (this.vertexColors && builder.geometry.hasAttribute('color')) TSL.diffuseColor.rgb.mulAssign((TSL.vertexColor() as Nd).rgb);
    if (this.alphaTest > 0) TSL.diffuseColor.a.lessThanEqual(TSL.materialAlphaTest).discard();
    if (builder.isOpaque()) TSL.diffuseColor.a.assign(1);
  }

  /** The values the text starts from, and keeps where it writes nothing. */
  private writeDefaults(builder: Nd): void {
    if (!this._text) return;
    OUT.csm_Roughness.assign(TSL.materialRoughness);
    OUT.csm_Metalness.assign(TSL.materialMetalness);
    OUT.csm_Emissive.assign(TSL.materialEmissive);
    OUT.csm_AO.assign(0);
    if (builder.geometry.hasAttribute('normal')) OUT.csm_FragNormal.assign(TSL.normalViewGeometry.mul(this.side === THREE.FrontSide ? 1 : TSL.faceDirection));
  }

  setupNormal(builder?: Nd): Nd {
    return this._text ? OUT.csm_FragNormal : (super.setupNormal as Nd)(builder);
  }

  setupLightingModel(): THREE.PhysicalLightingModel { return new WorldLighting(); }
}

export const createLit = (options: LitOptions): WorldMaterial => new WorldMaterial(options);

/** Give a material the shadow of another text. */
export const setShadowText = (material: unknown, text: { vertexShader?: string; fragmentShader?: string; uniforms?: Uniforms; defines?: Record<string, unknown> }): void =>
  (material as WorldMaterial).castShadowFrom({ ...text, uniforms: text.uniforms ?? {} });
