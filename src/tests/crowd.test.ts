import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Crowds, gather, SHADOW_LAYER, troop, type CrowdKind } from '@core/render/crowd';
import { ballOf, chunkCorner, placedAt, reachOf } from '@core/render/troops';

const row = (xs: number[]) => {
  const rows = new Float32Array(xs.flatMap((x, i) => [x, 0, 0, i]));
  return troop(rows, 4, (i, out, o) => { out[o] = rows[i * 4]; out[o + 1] = 0; out[o + 2] = 0; out[o + 3] = 1; });
};
const lookingDownX = () => {
  const c = new THREE.PerspectiveCamera(60, 1, 0.1, 50);
  c.lookAt(1, 0, 0);
  c.updateMatrixWorld();
  return c;
};
const sightOf = (c: THREE.Camera) => new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse), c.coordinateSystem);

describe('What stands in crowds', () => {
  it('keeps those in sight, in order, at the front', () => {
    const out = new Float32Array(64), n = gather([row([-10, 5, 20]), row([-30, -40]), row([80, 49])], 4, sightOf(lookingDownX()), out);
    expect(n).toBe(3);
    expect([out[0], out[4], out[8]]).toEqual([5, 20, 49]);
    expect([out[3], out[7], out[11]]).toEqual([1, 2, 1]);
  });

  it('counts what reaches into the view from outside', () => {
    const out = new Float32Array(64);
    expect(gather([row([-0.5])], 4, sightOf(lookingDownX()), out)).toBe(1);
    expect(gather([row([-1.5])], 4, sightOf(lookingDownX()), out)).toBe(0);
  });

  it('leaves out what was taken', () => {
    const rows = new Float32Array([5, 0, 0, 0, 6, -10000, 0, 1, 7, 0, 0, 2]);
    const t = troop(rows, 4, (i, out, o) => { out.set(rows.subarray(i * 4, i * 4 + 3), o); out[o + 3] = 1; });
    expect([t.count, t.rows[0], t.rows[4], t.whole.radius < 5]).toEqual([2, 5, 7, true]);
    expect(rows[4]).toBe(6);
  });

  it('takes everything without a view', () => expect(gather([row([-10, 5]), row([900])], 4, null, new Float32Array(64))).toBe(3));

  const kind = (): CrowdKind => ({ layout: { aAt: 4 }, cost: 'test', parts: [{ geometry: new THREE.PlaneGeometry(), material: new THREE.MeshBasicMaterial() }] });

  it('draws one mesh per shape for the eye and one for shadows, on layers of their own', () => {
    const crowds = new Crowds(), leave = crowds.join('a', kind, row([5, 6]));
    crowds.join('a', kind, row([7, -7]));
    crowds.gather(lookingDownX(), false);
    crowds.gather(lookingDownX(), true);
    const meshes = crowds.group.children as THREE.Mesh[];
    expect(meshes).toHaveLength(2);
    expect(meshes.map((m) => m.castShadow)).toEqual([false, true]);
    expect(meshes[1].layers.mask).toBe(1 << SHADOW_LAYER);
    expect((meshes[0].geometry as THREE.InstancedBufferGeometry).instanceCount).toBe(3);
    leave(); leave();
    crowds.gather(lookingDownX(), false);
    expect((crowds.group.children[0] as THREE.Mesh<THREE.InstancedBufferGeometry>).geometry.instanceCount).toBe(1);
    expect(crowds.stats()).toEqual({ a: 2 });
  });

  it('puts the nearest first', () => {
    const crowds = new Crowds();
    crowds.join('a', kind, row([40]));
    crowds.join('a', kind, row([5]));
    crowds.gather(lookingDownX(), false);
    const at = (crowds.group.children[0] as THREE.Mesh).geometry.getAttribute('aAt');
    expect([at.getX(0), at.getX(1)]).toEqual([5, 40]);
  });

  it('makes room for more, and is gone when dropped', () => {
    const crowds = new Crowds();
    crowds.join('a', kind, row([5]));
    crowds.gather(lookingDownX(), false);
    crowds.join('a', kind, row(Array.from({ length: 60 }, () => 9)));
    crowds.gather(lookingDownX(), false);
    expect(crowds.group.children).toHaveLength(1);
    expect((crowds.group.children[0] as THREE.Mesh<THREE.InstancedBufferGeometry>).geometry.instanceCount).toBe(61);
    crowds.drop('a');
    expect(crowds.group.children).toHaveLength(0);
  });

  it('puts chunk places into the world, with a ball round the whole thing', () => {
    expect(chunkCorner('-2,3')).toEqual([-64, 0, 96]);
    const local = new THREE.Matrix4().compose(new THREE.Vector3(4, 10, 5), new THREE.Quaternion(), new THREE.Vector3(2, 2, 2)).toArray(new Float32Array(16)) as Float32Array;
    const rows = placedAt(local, chunkCorner('-2,3')), out = new Float32Array(4);
    expect([rows[12], rows[13], rows[14]]).toEqual([-60, 10, 101]);
    expect(local[12]).toBe(4);
    ballOf(rows, 0, reachOf(new THREE.BoxGeometry(1, 8, 1).translate(0, 4, 0)), out, 0);
    expect(out[1]).toBeCloseTo(18, 5);
    expect(out[3]).toBeGreaterThan(8);
  });
});
