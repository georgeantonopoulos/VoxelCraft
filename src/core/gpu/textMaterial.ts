import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { airBlock } from '@core/render/airBlock';
import { buildGlsl, createStage, type Nd, type Stage, type Uniforms } from './glsl';

/** Options of an unlit material written as GLSL text: what `THREE.ShaderMaterial` takes. */
export interface TextOptions extends THREE.MaterialParameters {
  vertexShader: string;
  fragmentShader: string;
  uniforms?: Uniforms;
  defines?: Record<string, unknown>;
}

/** The once-a-frame values every shader may read (`airBlock.ts`), one copy on the graphics chip. */
const shared = (v: THREE.Vector4): Nd => TSL.uniform(v).setGroup(TSL.renderGroup);
const AIR: Record<string, Nd> = {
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
    stages.set(builder, stage = createStage(extra));
  }
  return stage;
};

export const definesOf = (builder: Nd, own: Record<string, unknown> = {}): Record<string, unknown> => ({
  GPU_ENGINE: '1', ...(builder.object.isInstancedMesh ? { USE_INSTANCING: '1' } : {}), ...own,
});

interface Program { vertex: Nd; fragment: Nd }
const programs = new Map<string, Program>();

/** Materials made from the same text share one graph, so they share their program too. */
const programFor = (o: TextOptions, uniforms: Uniforms): Program => {
  const key = JSON.stringify([o.vertexShader, o.fragmentShader, o.defines ?? {}]);
  let program = programs.get(key);
  if (!program) {
    const run = (source: string, result: string) => (TSL as Nd).Fn((builder: Nd) => {
      const stage = stageOf(builder);
      const out = stage.scope[result] ??= TSL.property('vec4', result);
      buildGlsl(source, stage, uniforms, definesOf(builder, o.defines)).main();
      return out;
    })();
    program = { vertex: run(o.vertexShader, 'gl_Position'), fragment: run(o.fragmentShader, 'gl_FragColor') };
    programs.set(key, program);
  }
  return program;
};

export class TextMaterial extends THREE.NodeMaterial {
  readonly uniforms: Uniforms;

  constructor({ vertexShader, fragmentShader, uniforms = {}, defines, ...rest }: TextOptions) {
    super();
    this.uniforms = uniforms;
    this.fog = false;
    const program = programFor({ vertexShader, fragmentShader, defines }, uniforms);
    this.vertexNode = program.vertex;
    this.fragmentNode = program.fragment;
    this.setValues(rest);
  }

  /** The text places its own vertices. */
  setupPosition(): Nd { return TSL.positionLocal; }
}
