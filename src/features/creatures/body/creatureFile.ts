/** Reads what `scripts/creatures/bake.py` writes: a creature's mesh, coat, skeleton and poses. */

export interface Clip { first: number; count: number; seconds: number; /** Metres covered by one round (0: not a gait made for a distance). */ stride: number }
export interface CreatureBone { name: string; parent: number; /** Rest place and turn: x y z, then a quaternion. */ rest: number[] }

export interface CreatureFile {
  bones: CreatureBone[];
  clips: Record<string, Clip>;
  arrays: Record<'position' | 'normal' | 'flow' | 'skin' | 'coat' | 'joint' | 'weight' | 'index' | 'poses', { data: Float32Array | Uint8Array | Int8Array | Uint16Array | Uint32Array; size: number }>;
}

const TYPES = { float32: Float32Array, uint8: Uint8Array, int8: Int8Array, uint16: Uint16Array, uint32: Uint32Array };

export const readCreature = (buffer: ArrayBuffer): CreatureFile => {
  const view = new DataView(buffer);
  if (view.getUint32(0) !== 0x56435245) throw new Error('not a creature file'); // "VCRE"
  const headerLength = view.getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, headerLength)));
  const arrays: Record<string, unknown> = {};
  for (const [name, a] of Object.entries(header.arrays as Record<string, { type: keyof typeof TYPES; size: number; offset: number; length: number }>)) {
    arrays[name] = { data: new TYPES[a.type](buffer, 8 + headerLength + a.offset, a.length), size: a.size };
  }
  return { bones: header.bones, clips: header.clips, arrays: arrays as CreatureFile['arrays'] };
};
