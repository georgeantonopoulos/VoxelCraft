import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { airBlock } from '@core/render/airBlock';
import { withStill } from './motion';
import { drawnShare } from './detail';
import { buildGlsl, createStage, type Nd, type Stage, type Uniforms } from './glsl';

/** Options of an unlit material written as GLSL text: what `THREE.ShaderMaterial` takes. */
export interface TextOptions extends THREE.MaterialParameters {
  vertexShader: string;
  fragmentShader: string;
  uniforms?: Uniforms;
  defines?: Record<string, unknown>;
  /** Looks different every frame, so the picture builds nothing upon it (`motion.ts`). */
  fleeting?: boolean | number;
}

/** The once-a-frame values every shader may read (`airBlock.ts`), one copy on the graphics chip. */
const shared = (v: THREE.Vector4): Nd => TSL.uniform(v).setGroup(TSL.renderGroup);
export const AIR: Record<string, Nd> = {
  airSun: shared(airBlock.sun), airHaze: shared(airBlock.haze), airGlow: shared(airBlock.glow), airShape: shared(airBlock.shape),
  airTint: shared(airBlock.tint), airSky: shared(airBlock.sky), airCascade: shared(airBlock.cascade), airView: shared(airBlock.view),
  airShade: shared(airBlock.shade), airEye: shared(airBlock.eye),
};

const stages = new WeakMap<object, Stage>();

/** One set of names for both halves of the program being built. */
export const stageOf = (builder: Nd): Stage => {
  let stage = stages.get(builder);
  if (!stage) {
    const extra: Record<string, Nd> = { ...AIR };
    if (builder.object.isInstancedMesh) extra.instanceMatrix = TSL.referenceAttribute('instanceMatrix', 'mat4');
    stages.set(builder, stage = createStage(extra, (name) => builder.geometry.hasAttribute(name)));
  }
  return stage;
};

export const definesOf = (builder: Nd, own: Record<string, unknown> = {}): Record<string, unknown> => ({
  ...(builder.object.isInstancedMesh ? { USE_INSTANCING: '1' } : {}), ...own,
});

/** Dots (`spriteCloud`) are squares here: the text says how big (in pixels of the finished picture), this moves the four corners apart. */
const DOT: Record<string, Nd> = { gl_PointSize: TSL.property('float', 'text_gl_PointSize'), gl_PointCoord: TSL.varyingProperty('vec2', 'text_gl_PointCoord') };
const spread = (position: Nd): void => {
  const corner: Nd = TSL.vec2(TSL.float(TSL.vertexIndex.bitAnd(1)), TSL.float(TSL.vertexIndex.shiftRight(1)));
  DOT.gl_PointCoord.assign(TSL.vec2(corner.x, corner.y.oneMinus()));
  position.xy.addAssign(corner.mul(2).sub(1).mul(DOT.gl_PointSize).mul(drawnShare).div(TSL.screenSize).mul(position.w));
};

interface Program { vertex: Nd; fragment: Nd }
const programs = new Map<string, Program>();

/** Materials made from the same text share one graph, so they share their program too. */
const programFor = (o: TextOptions, uniforms: Uniforms): Program => {
  const key = JSON.stringify([o.vertexShader, o.fragmentShader, o.defines ?? {}]);
  let program = programs.get(key);
  if (!program) {
    const run = (source: string, result: string) => (TSL as Nd).Fn((builder: Nd) => {
      const stage = stageOf(builder);
      const out = stage.scope[result] ??= TSL.property('vec4', `text_${result}`);
      const dots = o.vertexShader.includes('gl_PointSize');
      if (dots) Object.assign(stage.scope, DOT);
      buildGlsl(source, stage, uniforms, definesOf(builder, o.defines), result === 'gl_FragColor').main();
      if (dots && result === 'gl_Position') spread(out);
      return out;
    })();
    program = { vertex: run(o.vertexShader, 'gl_Position'), fragment: run(o.fragmentShader, 'gl_FragColor') };
    programs.set(key, program);
  }
  return program;
};

export class TextMaterial extends THREE.NodeMaterial {
  readonly uniforms: Uniforms;
  private readonly _colour: Nd;
  private readonly _fleeting: boolean | number;

  constructor({ vertexShader, fragmentShader, uniforms = {}, defines, fleeting = false, ...rest }: TextOptions) {
    super();
    this.uniforms = uniforms;
    this.fog = false;
    this._fleeting = fleeting;
    const program = programFor({ vertexShader, fragmentShader, defines }, uniforms);
    this.vertexNode = program.vertex;
    this.fragmentNode = this._colour = program.fragment;
    this.setValues(rest);
  }

  setup(builder: Nd): void {
    this.fragmentNode = withStill(builder, this._colour, this._fleeting);
    super.setup(builder);
    this.fragmentNode = this._colour;
  }

  /** The text places its own vertices. */
  setupPosition(): Nd { return TSL.positionLocal; }
}
