import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import GLSLDecoder from 'three/addons/transpiler/GLSLDecoder.js';
import TSLEncoder from 'three/addons/transpiler/TSLEncoder.js';
import { addBraces } from './braces';
import * as AST from 'three/addons/transpiler/AST.js';
import Linker from 'three/addons/transpiler/Linker.js';
import { drawnShare, finer, hasSizes } from './detail';

/**
 * The bridge from our shader text to three.js: takes GLSL and builds it as TSL
 * nodes, which three.js turns into WGSL (WebGPU) or GLSL (its WebGL 2 fallback).
 *
 * Rules for GLSL that has to pass through here:
 *  - A function that reads varyings or takes samplers is written out in place:
 *    it may return early, but not from inside a loop.
 *  - A matrix column may be read (`m[3]`), not written.
 *  - A function that takes or gives a struct has one return, at its end.
 *  - No `#include`; conditions may use defined(), numbers and names.
 */

// TSL's own types cannot describe nodes built from text.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Nd = any;
type Scope = Record<string, Nd>;
export type Uniforms = Record<string, { value: unknown }>;

/** Values a shader hands to the lighting: `#define NAME expression`. */
const HOOKS: Record<string, string> = { AIR_LIGHT: 'float', SUN_PUSH: 'float', SUN_KEPT: 'float', SKY_KEPT: 'float', LEAF_TRANSMIT: 'vec3', LEAF_COVERED: 'float', LEAF_GLOSS: 'float', SKY_BAKED: 'float' };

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
    .replace(/(?<=^|[;}\n])\s*(?:flat\s+)?(uniform|varying|attribute)\s+(?:(?:highp|mediump|lowp)\s+)?(\w+)\s+([^;]+);/g, (_all, kind: string, type: string, names: string) => {
      for (const item of names.split(',')) {
        const [, name, count] = /^\s*(\w+)\s*(?:\[\s*(\d+)\s*\])?\s*$/.exec(item) ?? [];
        if (!name) throw new Error(`GLSL bridge: cannot read "${kind} ${type} ${names}"`);
        if (kind === 'uniform') uniforms.set(name, { type, count: count ? Number(count) : 0 });
        else (kind === 'varying' ? varyings : attributes).set(name, type);
      }
      return '';
    });
  // Local lists: three's parser drops their length.
  return { uniforms, varyings, attributes, code: code.replace(/\b(float|int|vec[234]) (\w+)\[(\d+)\];/g, '$1 $2 = list_$1($3);') };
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

/** Does this statement return on every path? */
const returns = (s: AstNode): boolean => {
  if (s.isReturn) return true;
  if (!s.isConditional) return false;
  let c: AstNode = s;
  for (;;) {
    if (!c.body.some(returns)) return false;
    if (!c.elseConditional) return false;
    c = c.elseConditional;
    if (!c.cond) return c.body.some(returns);
  }
};

const mentionsReturn = (s: AstNode): boolean => { let yes = false; visit(s, (n) => { yes ||= !!n.isReturn; }); return yes; };

/** Early returns as nested if/else, for functions that have no body of their own to leave. */
const nestReturns = (body: AstNode[]): AstNode[] => {
  for (let i = 0; i < body.length; i++) {
    const s = body[i];
    if ((s.isFor || s.isWhile) && mentionsReturn(s)) throw new Error('GLSL bridge: return inside a loop of a function that is written out in place');
    if (!s.isConditional || !mentionsReturn(s)) continue;
    const rest = body.slice(i + 1);
    for (let c: AstNode = s; ; c = c.elseConditional) {
      c.body = nestReturns(c.body.some(returns) ? c.body : [...c.body, ...rest]);
      if (!c.cond) break;
      if (!c.elseConditional) { if (rest.length) { c.elseConditional = new (AST as Nd).Conditional(null, nestReturns(rest)); c.elseConditional.parent = c; } break; }
    }
    return body.slice(0, i + 1);
  }
  return body;
};

const LOOKUPS: Record<string, string> = { texture: '$tex', texture2D: '$tex', texture3D: '$tex', textureLod: '$lod', texelFetch: '$fetch', textureGrad: '$grad' };

class Encoder extends (TSLEncoder as unknown as { new(): Nd }) {
  emitVariables(node: AstNode, isRoot = true): string {
    const parts: string[] = [];
    const global = node.parent?.isProgram === true; // constants: a variable could not be seen from every function
    for (let n: AstNode | null = node; n; n = n.next) {
      let value: string;
      if (global && n.value) value = `$const( '${n.type}', ${this.emitExpression(n.value)} )`;
      else if (global) value = `$prop( '${n.type}', '${n.name}' )`;
      else if (String(n.value?.name).startsWith('list_')) value = this.emitExpression(n.value);
      else if (n.value) value = `$var( '${n.type}', ${this.emitExpression(n.value)} )`;
      else value = n.getProgram().structTypes.has(n.type) ? `${n.type}()` : `$var( '${n.type}' )`;
      parts.push(`${n.name} = ${value}`);
    }
    return `${isRoot ? 'const ' : ''}${parts.join(', ')}`;
  }

  emitExpression(node: AstNode, output: Nd = null): string {
    if (node.isReturn && node.nested) return node.value ? `$ret.assign( ${this.emitExpression(node.value)} )` : '0';
    if (node.isFunctionCall && LOOKUPS[node.name]) return `${LOOKUPS[node.name]}( ${node.params.map((p: AstNode) => this.emitExpression(p)).join(', ')} )`;
    return super.emitExpression(node, output);
  }

  /** A struct is a plain object of variables. */
  emitStructDefinition(node: AstNode): string {
    return `const ${node.name} = () => ({ ${node.members.map((m: AstNode) => `${m.name}: $var( '${m.type}' )`).join(', ')} });`;
  }

  emitFunction(node: AstNode): string {
    // Written-back parameters are the caller's own variables.
    for (const p of node.params) if (p.qualifier === 'out' || p.qualifier === 'inout') p.linker.assignments.length = 0;
    // Written out in place: three.js only needs to know what comes back ('void' makes a call a statement).
    // `main` and functions that pass a struct are plain code that runs where it is called.
    const typed = (js: string) => (node.plain ? `const ${node.name} = ${js.slice(js.indexOf('Fn( (') + 4, js.lastIndexOf('}') + 1).replace(/^\( \[/, '( ...[')};\n` : node.name === 'main' ? `const main = ${js.slice(js.indexOf('Fn( (') + 4, js.lastIndexOf('}') + 1)};\n` : node.layout === false ? `${js.slice(0, js.lastIndexOf('}') + 1)}, '${node.type}' );\n` : js);
    if (node.layout !== false || !node.body.some((s: AstNode) => !s.isReturn && mentionsReturn(s))) return typed(super.emitFunction(node));
    node.body = nestReturns(node.body);
    visit(node.body, (n) => { if (n.isReturn) n.nested = true; });
    const js = typed(super.emitFunction(node));
    if (node.type === 'void') return js;
    const open = js.indexOf('=> {') + 4, close = js.lastIndexOf('}');
    return `${js.slice(0, open)}\nconst $ret = $var( '${node.type}' );${js.slice(open, close)}\nreturn $ret;\n${js.slice(close)}`;
  }
}

const toTsl = (code: string, inline: Set<string>): { js: string; functions: string[]; globals: string[] } => {
  const decoder: Nd = new (GLSLDecoder as unknown as { new(): Nd })();
  decoder.keywords.length = 0; // its own stand-ins for gl_ names: ours are in the scope
  const ast: AstNode = decoder.parse(code);
  new (Linker as unknown as { new(): Nd })().process(ast);
  const functions = ast.body.filter((s: AstNode) => s.isFunctionDeclaration) as AstNode[];
  inline.add('main');
  for (const s of ast.body) if (s.isVariableDeclaration && !s.value) inline.add(s.name); // written by one function, read by another
  const reads = new Map(functions.map((f) => {
    const names = new Set<string>();
    visit(f.body, (n) => { if (n.isAccessor) names.add(String(n.property).split('.')[0]); if (n.isFunctionCall) names.add(n.name); });
    return [f.name as string, names];
  }));
  const structs = new Set(ast.body.filter((s: AstNode) => s.isStructDefinition).map((s: AstNode) => s.name));
  const hasStruct = (f: AstNode) => structs.has(f.type) || f.params.some((p: AstNode) => structs.has(p.type));
  // Functions that see varyings, fragment built-ins or samplers (themselves or
  // through what they call) are written out in place, not as shader functions.
  for (let grew = true; grew;) {
    grew = false;
    for (const f of functions) {
      if (inline.has(f.name)) continue;
      const samplerParam = hasStruct(f) || f.params.some((p: AstNode) => /sampler|texture/i.test(p.type) || p.qualifier === 'out' || p.qualifier === 'inout');
      if (samplerParam || [...reads.get(f.name)!].some((n) => inline.has(n))) { inline.add(f.name); grew = true; }
    }
  }
  for (const f of functions) {
    if (inline.has(f.name)) f.layout = false;
    f.plain = hasStruct(f);
  }
  const js = (new Encoder().emit(ast) as string).replace(/\.remainder\(/g, '.mod(').replace(/^import .*$/gm, '').replace(/^\/\/ Three.*$/gm, '').replace(/\bexport const\b/g, 'const')
    .replace(/(?<=[\w)\]])( ?)\.?\[ ?\(? ?(\d+) ?\)? ?\]/g, '.element( $2 )') // columns of a matrix
    .replace(/(?<![\w.)])((?:(?<=[(,] ?)- ?)?\d+\.?\d*(?:e-?\d+)?)\.(?=[a-z]+\()/g, 'float( $1 ).');
  const names = (kind: string) => ast.body.filter((s: AstNode) => s[kind]).map((s: AstNode) => s.name as string);
  return { js, functions: [...new Set(names('isFunctionDeclaration'))] as string[], globals: names('isVariableDeclaration') };
};

// ---- running it ----

const isArray = (t: Nd): boolean => t.value?.isDataArrayTexture === true || t.value?.isCompressedArrayTexture === true || t.value?.isArrayTexture === true;
const at = (t: Nd, p: Nd): Nd => (isArray(t) ? t.sample(p.xy).depth(TSL.int(p.z.add(0.5))) : t.sample(p));
const maker = (type: string): Nd => (TSL as Scope)[type];

/** GLSL lists a matrix by columns; three reads plain numbers by rows. */
const matrix = (size: number) => (...parts: Nd[]): Nd => {
  const byColumns = parts.length === size * size && parts.every((v) => typeof v === 'number');
  return maker(`mat${size}`)(...(byColumns ? parts.map((_, i) => parts[(i % size) * size + Math.floor(i / size)]) : parts));
};

const HELPERS: Scope = {
  mat2: matrix(2), mat3: matrix(3), mat4: matrix(4),
  $tex: (t: Nd, p: Nd, bias?: Nd) => (bias === undefined ? at(t, p) : at(t, p).bias(bias)),
  $lod: (t: Nd, p: Nd, level: Nd) => at(t, p).level(level),
  $grad: (t: Nd, p: Nd, x: Nd, y: Nd) => at(t, p).grad(x, y),
  $fetch: (t: Nd, p: Nd, level: Nd) => (isArray(t) ? t.load(p.xy).depth(p.z) : t.load(p)).level(level),
  ...Object.fromEntries(['float', 'int', 'vec2', 'vec3', 'vec4'].map((type) => [`list_${type}`, (n: Nd) => (TSL as Nd).array(type, n.value ?? n).toVar()])),
  $const: (type: string, value: Nd) => (maker(type) ? maker(type)(value) : value),
  $prop: (type: string, name: string) => TSL.property(type as never, name),
  $var: (type: string, value?: Nd) => {
    const make = maker(type);
    if (value === undefined) return make().toVar();
    return make ? make(value).toVar() : value.isNode ? value.toVar() : value; // a struct is already made of variables
  },
};

/** For the fragment text of what stands in the scene: everything as fine as the finished picture, not as the drawn one (`detail.ts`). */
const FINER: Scope = {
  $tex: (t: Nd, p: Nd, bias?: Nd) => (t.value === EMPTY || !hasSizes(t) ? HELPERS.$tex(t, p, bias) : at(t, p).bias(bias === undefined ? finer : finer.add(bias))),
  ...Object.fromEntries((['dFdx', 'dFdy', 'fwidth'] as const).map((name) => [name, (v: Nd) => (TSL as Nd)[name](v).mul(drawnShare)])),
};

/** What the vertex and fragment text of one material share. */
export interface Stage {
  scope: Scope;
  varyings: Set<string>;
  /** Expressions the text gives the lighting (`HOOKS`). */
  hooks: Record<string, () => Nd>;
  /** Plain switches the text sets for the lighting. */
  defines: Set<string>;
  /** Does the drawn geometry carry this attribute? */
  has: (attribute: string) => boolean;
}

const EMPTY = new THREE.Texture();
const EMPTY_FLOAT = new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType);
EMPTY_FLOAT.needsUpdate = true;

/**
 * The material whose values are drawn: in shadow passes the object's own, not
 * the pass's. An object in several materials (a notched log: bark and cut
 * faces) asks for the one being drawn; without it every part wore the material
 * that happened to be built first.
 */
const valuesOf = (frame: Nd): Uniforms | undefined => {
  const own = frame.object?.material;
  return Array.isArray(own) ? (own.includes(frame.material) ? frame.material : own[0])?.uniforms : own?.uniforms;
};

/** A node for one uniform. Values are read through the drawn material's `uniforms`, so materials with the same shader share its program. */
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
  const colour = (given.value as { isColor?: boolean } | null)?.isColor === true; // read as r, g, b instead of x, y, z
  const node: Nd = TSL.uniform(given.value as never, (colour ? 'color' : type) as never);
  return node.onObjectUpdate(now);
};

const builtIns = (): Scope => ({
  position: TSL.positionGeometry, normal: TSL.normalGeometry, uv: TSL.uv(),
  modelMatrix: TSL.modelWorldMatrix, viewMatrix: TSL.cameraViewMatrix, projectionMatrix: TSL.cameraProjectionMatrix,
  modelViewMatrix: TSL.modelViewMatrix, normalMatrix: TSL.modelNormalMatrix, cameraPosition: TSL.cameraPosition,
  gl_FragCoord: TSL.vec4(TSL.screenCoordinate.xy, 0, TSL.float(1).div(TSL.positionView.z.negate())),
  gl_FrontFacing: TSL.frontFacing, gl_InstanceID: TSL.int(TSL.instanceIndex), gl_VertexID: TSL.int(TSL.vertexIndex),
  PI: TSL.float(Math.PI),
});

/** Built-ins only the main stage can see. */
const STAGE_ONLY = ['instanceMatrix', 'position', 'normal', 'uv', 'gl_FragCoord', 'gl_FrontFacing', 'gl_InstanceID', 'gl_VertexID', 'modelMatrix', 'modelViewMatrix', 'normalMatrix'];

export const createStage = (extra: Scope = {}, has: Stage['has'] = () => true): Stage => ({ has, scope: { ...builtIns(), ...extra }, varyings: new Set(), hooks: {}, defines: new Set() });

/**
 * Build a piece of GLSL. Returns its functions by name; `main()` runs in place,
 * so call it inside a `Fn`. Names the text uses are looked up in the stage.
 * `fine`: the fragment text of a thing in the scene (see `FINER`).
 */
export const buildGlsl = (source: string, stage: Stage, uniforms: Uniforms, defines: Record<string, unknown> = {}, fine = false): Record<string, (...args: Nd[]) => Nd> => {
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
    scope[name] ??= name === 'uv' ? TSL.uv() : (stage.has(name) ? TSL.attribute(name, type as never) : TSL.property(type as never, `none_${name}`)); // absent reads as zero
    stageOnly.add(name);
  }
  for (const name of Object.keys(scope)) if (name.startsWith('csm_') || scope[name]?.stageOnly) stageOnly.add(name);
  const hookText = hooks.map(([name, value]) => `${HOOKS[name]} ${name}_hook() { return ${value}; }`).join('\n');
  hooks.forEach(([name]) => stageOnly.add(`${name}_hook`));
  const { js, functions, globals } = toTsl(addBraces(`${declared.code}\n${hookText}\n`), stageOnly);
  const all: Scope = { ...(TSL as Scope), ...HELPERS, ...(fine ? FINER : {}), ...scope };
  const own = new Set([...functions, ...globals]);
  const names = [...new Set(js.match(/[$A-Za-z_][$\w]*/g) ?? [])].filter((n) => n in all && !own.has(n));
  // Development: name the code, so an error says where (`window.__glsl[n]` is the text of `glsl-n`).
  let label = '';
  if (import.meta.env.DEV) label = `\n//# sourceURL=glsl-${((window as unknown as { __glsl?: string[] }).__glsl ??= []).push(js) - 1}.js`;
  let run: (...a: Nd[]) => Record<string, (...args: Nd[]) => Nd>;
  try {
    run = new Function(...names, `${js}\nreturn { ${functions.join(', ')} };${label}`) as typeof run;
  } catch (e) {
    throw new Error(`GLSL bridge: ${(e as Error).message}\n${js}`);
  }
  const built = run(...names.map((n) => all[n]));
  for (const [name] of hooks) stage.hooks[name] = built[`${name}_hook`];
  for (const name of pre.defines.keys()) stage.defines.add(name);
  return {
    ...built,
    main: () => {
      try { return built.main(); } catch (e) {
        // Say which shader it was: the stack only names generated code.
        console.error(`GLSL bridge: ${(e as Error).message} in\n${source.trim().slice(0, 300)}`);
        throw e;
      }
    },
  };
};
