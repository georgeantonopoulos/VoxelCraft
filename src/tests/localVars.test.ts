import { describe, expect, it } from 'vitest';
import { localVars } from '@core/gpu/localVars';

const SHADER = `#version 300 es
in vec3 vPos;

// vars
vec3 nodeVar0;
float[ 16 ] nodeVar1;
float shared;

// codes
float fn1 ( float a ) {

	float nodeVar0;
	nodeVar0 = a + shared;
	return nodeVar0;

}

void main() {
	nodeVar0 = vPos;
}
`;

describe('localVars', () => {
  const out = localVars(SHADER);
  const inside = out.slice(out.indexOf('void main'));
  it('declares working variables inside main', () => {
    expect(inside).toContain('vec3 nodeVar0;');
    expect(inside).toContain('float[ 16 ] nodeVar1;');
    expect(inside.indexOf('vec3 nodeVar0;')).toBeLessThan(inside.indexOf('nodeVar0 = vPos'));
  });
  it('leaves a variable that a helper shares outside', () => {
    expect(inside).not.toContain('float shared;');
    expect(out.indexOf('float shared;')).toBeLessThan(out.indexOf('float fn1'));
  });
  it('loses nothing and leaves other shaders alone', () => {
    const count = (s: string) => s.match(/;/g)?.length;
    expect(count(out)).toBe(count(SHADER));
    expect(localVars('void main() {}')).toBe('void main() {}');
  });
});
