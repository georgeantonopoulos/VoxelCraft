/** three.js's GLSL parser wants braces round the body of every loop and branch: adds the missing ones. */
export const addBraces = (src: string): string => {
  const skip = (from: number): number => {
    let i = from;
    while (i < src.length && src[i].trim() === '') i++;
    return i;
  };
  const closing = (from: number, open: string, close: string): number => {
    let depth = 0;
    for (let i = from; i < src.length; i++) {
      if (src[i] === open) depth++;
      else if (src[i] === close && --depth === 0) return i + 1;
    }
    throw new Error(`GLSL bridge: unbalanced ${open}`);
  };
  const word = (i: number): string => /^\w+/.exec(src.slice(i, i + 40))?.[0] ?? '';

  /** The statement starting at `from`: its text and where it ends. */
  const statement = (from: number): [string, number] => {
    const i = skip(from);
    if (src[i] === '{') {
      const end = closing(i, '{', '}');
      return [`{${block(i + 1, end - 1)}}`, end];
    }
    const w = word(i);
    if (w === 'for' || w === 'if' || w === 'while') {
      const close = closing(src.indexOf('(', i), '(', ')');
      let [body, end] = statement(close);
      if (body[0] !== '{') body = `{ ${body} }`;
      let out = `${src.slice(i, close)} ${body}`;
      const next = skip(end);
      if (w === 'if' && word(next) === 'else') {
        const chained = word(skip(next + 4)) === 'if';
        let other: string;
        [other, end] = statement(next + 4);
        out += ` else ${chained || other[0] === '{' ? other : `{ ${other} }`}`;
      }
      return [out, end];
    }
    let depth = 0;
    for (let j = i; j < src.length; j++) {
      const c = src[j];
      if (c === '(' || c === '[') depth++;
      else if (c === ')' || c === ']') depth--;
      else if (depth === 0 && c === ';') return [src.slice(i, j + 1), j + 1];
      else if (depth === 0 && c === '{') { // a function
        const end = closing(j, '{', '}');
        return [`${src.slice(i, j)}{${block(j + 1, end - 1)}}`, end];
      }
    }
    return [src.slice(i), src.length];
  };

  const block = (from: number, to: number): string => {
    let out = '';
    for (let i = skip(from); i < to; i = skip(i)) {
      const [text, end] = statement(i);
      out += `${text}\n`;
      i = end;
    }
    return out;
  };
  return block(0, src.length);
};
