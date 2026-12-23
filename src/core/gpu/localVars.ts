const NAME = /^\s*[\w[\] ]+?\s(\w+)(?:\s*\[[^\]]*\])?\s*;\s*$/;

/**
 * three.js writes every working variable of a WebGL shader outside `main()`.
 * Browsers on a Mac turn such globals into one block of memory that every step
 * reads and writes, and a big shader runs many times slower for it. Declare
 * them inside `main()`; one that a helper function shares stays where it was.
 */
export const localVars = (code: string): string => {
  const vars = code.indexOf('\n// vars\n'), codes = code.indexOf('\n// codes\n'), main = code.indexOf('\nvoid main() {');
  if (vars < 0 || codes < vars || main < codes) return code;
  const from = vars + '\n// vars\n'.length;
  const helpers = code.slice(codes, main);
  const words = new Set(helpers.match(/\w+/g) ?? []);
  const own = new Set(helpers.split('\n').map((line) => NAME.exec(line)?.[1]).filter(Boolean));
  const keep: string[] = [], move: string[] = [];
  for (const line of code.slice(from, codes).split('\n')) {
    const name = NAME.exec(line)?.[1];
    (name && (!words.has(name) || own.has(name)) ? move : keep).push(line);
  }
  const start = code.indexOf('{', main) + 1;
  return `${code.slice(0, from)}${keep.join('\n')}${code.slice(codes, start)}\n${move.join('\n')}\n${code.slice(start)}`;
};
