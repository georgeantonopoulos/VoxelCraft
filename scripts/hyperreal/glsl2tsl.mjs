/**
 * First draft of a TSL port: reads GLSL from a file (or stdin) and prints what
 * three.js's own transpiler makes of it. Always read and tidy the result.
 *
 *   node scripts/hyperreal/glsl2tsl.mjs shader.glsl
 */
import fs from 'node:fs';
import Transpiler from 'three/addons/transpiler/Transpiler.js';
import GLSLDecoder from 'three/addons/transpiler/GLSLDecoder.js';
import TSLEncoder from 'three/addons/transpiler/TSLEncoder.js';

const source = fs.readFileSync(process.argv[2] ?? 0, 'utf8');
console.log(new Transpiler(new GLSLDecoder(), new TSLEncoder()).parse(source));
