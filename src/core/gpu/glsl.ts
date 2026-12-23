import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import GLSLDecoder from 'three/addons/transpiler/GLSLDecoder.js';
import TSLEncoder from 'three/addons/transpiler/TSLEncoder.js';
import Linker from 'three/addons/transpiler/Linker.js';

/**
 * The bridge that lets one shader text serve both renderers: takes the GLSL the
 * old renderer compiles and builds it as TSL nodes, which three.js turns into
 * WGSL (WebGPU) or GLSL (its WebGL 2 fallback).
 *
 * Rules for GLSL that has to pass through here:
 *  - `main` may not `return` early (use if/else); other functions may.
 *  - A function that returns early may not read varyings or take samplers.
 *  - No `#include`; conditions may use defined(), numbers and names.
 */

// TSL's own types cannot describe nodes built from text.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Nd = any;
type Scope = Record<string, Nd>;
export type Uniforms = Record<string, { value: unknown }>;

/** Values a shader hands to the lighting: `#define NAME expression`. */
const HOOKS: Record<string, string> = { AIR_LIGHT: 'float', SUN_PUSH: 'float', LEAF_TRANSMIT: 'vec3' };

// ---- preprocessor ----

const evaluate = (condition: string, defines: Map<string, string>): boolean => {
  const js = condition
    .replace(/defined\s*\(?\s*(\w+)\s*\)?/g, (_, n: string) => (defines.has(n) ? '1' : '0'))
    .replace(/[A-Za-z_]\w*/g, (n) => defines.get(n)?.trim() || '0');
  return !!new Function(`return (${js});`)();
};

export const preprocess = (source: string, given: Record<string, unknown> = {}): { code: string; defines: Map<string, string> } => {
  const defines = new Map(Object.entries(given).map(([k, v]) => [k, v === true ? '' : String(v)]));
  const out: string[] = [];
  const stack: { on: boolean; taken: boolean; parent: boolean }[] = [];
  const on = () => stack.length === 0 || stack[stack.length - 1].on;
  const text = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '').replace(/\\\n/g, ' ');
  for (const line of text.split('\n')) {
    const m = /^\s*#\s*(\w+)\s*(.*)$/.exec(line);
    if (!m) { if (on()) out.push(line); continue; }
    const [, word, rest] = m;
    const top = stack[stack.length - 1];
    if (word === 'if' || word === 'ifdef' || word === 'ifndef') {
      const parent = on();
      const yes = parent && (word === 'if' ? evaluate(rest, defines) : defines.has(rest.trim()) === (word === 'ifdef'));
      stack.push({ on: yes, taken: yes, parent });
    } else if (word === 'elif') {
      top.on = top.parent && !top.taken && evaluate(rest, defines);
      top.taken ||= top.on;
    } else if (word === 'else') {
      top.on = top.parent && !top.taken;
      top.taken = true;
    } else if (word === 'endif') stack.pop();
    else if (on() && word === 'define') {
      const d = /^(\w+)\s*(.*)$/.exec(rest);
      if (d) defines.set(d[1], d[2].trim());
    } else if (on() && word !== 'extension' && word !== 'pragma') throw new Error(`GLSL bridge: #${word} is not supported`);
  }
  let code = out.join('\n');
  // Plain names only; hooks stay out of the text.
  for (const [name, value] of defines) if (value && !HOOKS[name]) code = code.replace(new RegExp(`\\b${name}\\b`, 'g'), value);
  return { code, defines };
};

// ---- declarations ----

interface Declared { uniforms: Map<string, { type: string; count: number }>; varyings: Map<string, string>; attributes: Map<string, string>; code: string }

const takeDeclarations = (source: string): Declared => {
  const uniforms: Declared['uniforms'] = new Map();
  const varyings = new Map<string, string>(), attributes = new Map<string, string>();
  const code = source
    .replace(/^\s*precision\s[^;]*;/gm, '')
    .replace(/layout\s*\([^)]*\)\s*uniform\s+\w+\s*\{[^}]*\}\s*;/g, '') // blocks: their values are in the scope
    .replace(/(^|[;}\n])\s*(?:flat\s+)?(uniform|varying|attribute)\s+(?:(?:highp|mediump|lowp)\s+)?(\w+)\s+([^;]+);/g, (_all, before: string, kind: string, type: string, names: string) => {
      for (const item of names.split(',')) {
        const [, name, count] = /^\s*(\w+)\s*(?:\[\s*(\d+)\s*\])?\s*$/.exec(item) ?? [];
        if (!name) throw new Error(`GLSL bridge: cannot read "${kind} ${type} ${names}"`);
        if (kind === 'uniform') uniforms.set(name, { type, count: count ? Number(count) : 0 });
        else (kind === 'varying' ? varyings : attributes).set(name, type);
      }
      return before;
    });
  return { uniforms, varyings, attributes, code };
};

// ---- GLSL -> TSL source ----

interface AstNode { [key: string]: Nd }

const visit = (node: Nd, see: (n: AstNode) => void): void => {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { node.forEach((n) => visit(n, see)); return; }
  if (!node.isASTNode) return;
  see(node);
  for (const key of Object.keys(node)) if (key !== 'parent' && key !== 'linker') visit(node[key], see);
};

const LOOKUPS: Record<string, string> = { texture: '$tex', texture2D: '$tex', texture3D: '$tex', textureLod: '$lod', texelFetch: '$fetch', textureGrad: '$grad' };

class Encoder extends (TSLEncoder as unknown as { new(): Nd }) {
  emitVariables(node: AstNode, isRoot = true): string {
    const parts: string[] = [];
    for (let n: AstNode | null = node; n; n = n.next) {
      let value: string;
      if (n.value) value = `$var( '${n.type}', ${this.emitExpression(n.value)} )`;
      else value = n.getProgram().structTypes.has(n.type) ? `${n.type}().toVar()` : `$var( '${n.type}' )`;
      parts.push(`${n.name} = ${value}`);
    }
    return `${isRoot ? 'const ' : ''}${parts.join(', ')}`;
  }

  emitExpression(node: AstNode, output: Nd = null): string {
    if (node.isFunctionCall && LOOKUPS[node.name]) return `${LOOKUPS[node.name]}( ${node.params.map((p: AstNode) => this.emitExpression(p)).join(', ')} )`;
    return super.emitExpression(node, output);
  }

  emitFunction(node: AstNode): string {
    // Written-back parameters are the caller's own variables.
    for (const p of node.params) if (p.qualifier === 'out' || p.qualifier === 'inout') p.linker.assignments.length = 0;
    return super.emitFunction(node);
  }
}

const toTsl = (code: string, inline: Set<string>): { js: string; functions: string[] } => {
  const ast: AstNode = new (GLSLDecoder as unknown as { new(): Nd })().parse(code);
  new (Linker as unknown as { new(): Nd })().process(ast);
  const functions = ast.body.filter((s: AstNode) => s.isFunctionDeclaration) as AstNode[];
  const reads = new Map(functions.map((f) => {
    const names = new Set<string>();
    visit(f.body, (n) => { if (n.isAccessor) names.add(String(n.property).split('.')[0]); if (n.isFunctionCall) names.add(n.name); });
    return [f.name as string, names];
  }));
  // Functions that see varyings, fragment built-ins or samplers (themselves or
  // through what they call) are written out in place, not as shader functions.
  for (let grew = true; grew;) {
    grew = false;
    for (const f of functions) {
      if (inline.has(f.name)) continue;
      const samplerParam = f.params.some((p: AstNode) => /sampler|texture/i.test(p.type) || p.qualifier === 'out' || p.qualifier === 'inout');
      if (samplerParam || [...reads.get(f.name)!].some((n) => inline.has(n))) { inline.add(f.name); grew = true; }
    }
  }
  for (const f of functions) if (inline.has(f.name)) f.layout = false;
  const js = (new Encoder().emit(ast) as string).replace(/^import .*$/gm, '').replace(/^\/\/ Three.*$/gm, '').replace(/\bexport const\b/g, 'const');
  return { js, functions: [...new Set(functions.map((f) => f.name as string))] };
};

// ---- running it ----

const isArray = (t: Nd): boolean => t.value?.isDataArrayTexture === true || t.value?.isCompressedArrayTexture === true || t.value?.isArrayTexture === true;
const at = (t: Nd, p: Nd): Nd => (isArray(t) ? t.sample(p.xy).depth(TSL.int(p.z.add(0.5))) : t.sample(p));
const maker = (type: string): Nd => (TSL as Scope)[type];

const HELPERS: Scope = {
  $tex: (t: Nd, p: Nd, bias?: Nd) => (bias === undefined ? at(t, p) : at(t, p).bias(bias)),
  $lod: (t: Nd, p: Nd, level: Nd) => at(t, p).level(level),
  $grad: (t: Nd, p: Nd, x: Nd, y: Nd) => at(t, p).grad(x, y),
  $fetch: (t: Nd, p: Nd, level: Nd) => (isArray(t) ? t.load(p.xy).depth(p.z) : t.load(p)).level(level),
  $var: (type: string, value?: Nd) => {
    const make = maker(type);
    if (value === undefined) return make().toVar();
    return (make ? make(value) : value).toVar();
  },
};

/** What the vertex and fragment text of one material share. */
export interface Stage { scope: Scope; varyings: Set<string> }

const EMPTY = new THREE.Texture();
const EMPTY_FLOAT = new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType);
EMPTY_FLOAT.needsUpdate = true;

/** The material whose values are drawn: in shadow passes the object's own, not the pass's. */
const valuesOf = (frame: Nd): Uniforms | undefined => frame.object?.material?.uniforms;

/** A node for one uniform. Values are read through the drawn object's `material.uniforms`, so materials with the same shader share its program. */
const uniformNode = (name: string, type: string, count: number, uniforms: Uniforms): Nd => {
  const given = uniforms[name];
  if (!given) throw new Error(`GLSL bridge: no value for uniform ${name}`);
  const now = (frame: Nd) => (valuesOf(frame)?.[name] ?? given).value;
  if (/sampler/.test(type)) {
    const empty = type === 'sampler2D' ? EMPTY : EMPTY_FLOAT;
    const first = (given.value ?? empty) as THREE.Texture;
    const make: Nd = type.endsWith('3D') ? TSL.texture3D : type.endsWith('Cube') ? TSL.cubeTexture : TSL.texture;
    const node = make(first);
    node.mergeable = false;
    return node.onObjectUpdate((frame: Nd) => now(frame) ?? empty);
  }
  if (count > 0) return TSL.uniformArray(given.value as never[], type);
  const node: Nd = TSL.uniform(given.value as never, type as never);
  return node.onObjectUpdate(now);
};

const builtIns = (): Scope => ({
  position: TSL.positionGeometry, normal: TSL.normalGeometry,
  modelMatrix: TSL.modelWorldMatrix, viewMatrix: TSL.cameraViewMatrix, projectionMatrix: TSL.cameraProjectionMatrix,
  modelViewMatrix: TSL.modelViewMatrix, normalMatrix: TSL.modelNormalMatrix, cameraPosition: TSL.cameraPosition,
  gl_FragCoord: TSL.vec4(TSL.screenCoordinate.xy, 0, TSL.float(1).div(TSL.positionView.z.negate())),
  gl_FrontFacing: TSL.frontFacing, gl_InstanceID: TSL.int(TSL.instanceIndex), gl_VertexID: TSL.int(TSL.vertexIndex),
  PI: TSL.float(Math.PI),
});

/** Built-ins only the main stage can see. */
const STAGE_ONLY = ['position', 'normal', 'uv', 'gl_FragCoord', 'gl_FrontFacing', 'gl_InstanceID', 'gl_VertexID', 'modelMatrix', 'modelViewMatrix', 'normalMatrix'];

export const createStage = (extra: Scope = {}): Stage => ({ scope: { ...builtIns(), ...extra }, varyings: new Set() });

/**
 * Build a piece of GLSL. Returns its functions by name; `main()` runs in place,
 * so call it inside a `Fn`. Names the text uses are looked up in the stage.
 */
export const buildGlsl = (source: string, stage: Stage, uniforms: Uniforms, defines: Record<string, unknown> = {}): Record<string, (...args: Nd[]) => Nd> => {
  const pre = preprocess(source, defines);
  const hooks = [...pre.defines].filter(([name, value]) => HOOKS[name] && value);
  const declared = takeDeclarations(pre.code);
  const { scope } = stage;
  for (const [name, { type, count }] of declared.uniforms) scope[name] ??= uniformNode(name, type, count, uniforms);
  for (const [name, type] of declared.varyings) {
    scope[name] ??= TSL.varyingProperty(type as never, name);
    stage.varyings.add(name);
  }
  const stageOnly = new Set([...STAGE_ONLY, ...stage.varyings]);
  for (const [name, type] of declared.attributes) {
    scope[name] ??= name === 'uv' ? TSL.uv() : TSL.attribute(name, type as never);
    stageOnly.add(name);
  }
  for (const name of Object.keys(scope)) if (name.startsWith('csm_') || scope[name]?.stageOnly) stageOnly.add(name);
  const hookText = hooks.map(([name, value]) => `${HOOKS[name]} ${name}_hook() { return ${value}; }`).join('\n');
  hooks.forEach(([name]) => stageOnly.add(`${name}_hook`));
  const { js, functions } = toTsl(`${declared.code}\n${hookText}\n`, stageOnly);
  const all: Scope = { ...(TSL as Scope), ...HELPERS, ...scope };
  const own = new Set(functions);
  const names = [...new Set(js.match(/[$A-Za-z_][$\w]*/g) ?? [])].filter((n) => n in all && !own.has(n));
  let run: (...a: Nd[]) => Record<string, (...args: Nd[]) => Nd>;
  try {
    run = new Function(...names, `${js}\nreturn { ${functions.join(', ')} };`) as typeof run;
  } catch (e) {
    throw new Error(`GLSL bridge: ${(e as Error).message}\n${js}`);
  }
  return run(...names.map((n) => all[n]));
};
