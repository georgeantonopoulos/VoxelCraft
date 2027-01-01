import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { useRapier } from '@react-three/rapier';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { playerState } from '@core/player/PlayerState';
import { useSettingsStore } from '@state/SettingsStore';
import { physicsItemBodies } from '@state/physicsItemBodies';
import { stirAt, WIND_WAY } from '@features/making/wind';
import { flameDay } from '@features/interaction/components/TorchFlame';
import { AirBox } from './airBox';
import { burners, type Pusher, type Walled } from './burners';
import { LAND } from './airShaders';

/**
 * The nearest fire, worked out: its flames, smoke and sparks come from the air round it (`airBox.ts`), so they lean
 * in the wind, gather under a roof, part for whoever steps through, and drift off when it is put out. One fire at a
 * time, near enough to be seen; the others keep their plain flames (`TorchFlame`), and one goes over into the other.
 */
const GRID = { nx: 48, ny: 112, nz: 48, across: 8, cell: 0.04 } as const;
/** Between the stones of a hearth there is less room, and one sits close to it: smaller cells, so that its tongues stand apart. */
const CLOSE = { ...GRID, cell: 0.022 } as const;
/** From here on it is shown (m), and so long it runs before it is, for the flames to stand (s). */
const REACH = 16, AHEAD = 1.3;
/** Columns looked at each frame for what is solid there. */
const LOOKS = 24;
/** Wind at its hardest over open ground (m/s), at the height of a fire. */
const WIND = 1.3;
/** Frames it is drawn far under the world while the game loads, for its shaders to be built. */
const WARM = 50;

const breeze = new THREE.Vector3(), top = new THREE.Vector3();

export const LiveFire: React.FC = () => {
  const { world, rapier } = useRapier();
  const boxes = useMemo(() => ({ open: new AirBox(GRID), close: new AirBox(CLOSE) }), []);
  const s = useRef({ box: boxes.open, frame: 0, id: null as string | null, on: false, age: 0, share: 0, look: 0, covered: new Uint8Array(LAND * LAND), last: new THREE.Vector3(), empty: 0, owed: 0, odd: false, chimney: undefined as NonNullable<Walled['chimney']> | undefined });
  useEffect(() => {
    Object.defineProperty(window, '__air', { configurable: true, get: () => s.current.box });
    return () => burners.clear();
  }, [boxes]);

  useFrame(({ gl }, delta) => {
    const t = s.current, dt = Math.min(delta, 0.05), eye = playerState;
    burners.step(dt);
    if (t.frame < WARM) {
      const first = t.frame++ === 0;
      for (const b of [boxes.open, boxes.close]) { if (first) b.place(0, -4000, 0); b.update(gl, dt, [], [], breeze.set(0, 0, 0), t.frame < WARM ? 1 : 0, 1); }
      return;
    }
    const allowed = useSettingsStore.getState().qualityPreset !== 'low' && boxes.open.on && boxes.close.on;
    const next = allowed ? burners.nearest(eye.x, eye.y, eye.z, REACH, t.id) : null;
    // Which of the two works is settled when a fire is taken up, and holds until it is let go.
    const fits = next && next.id !== null && burners.hearths.get(next.id)?.walled ? boxes.close : boxes.open;
    if (!t.on && next) t.box = fits;
    const { box } = t, c = box.corner, sx = box.size.x / 2, sz = box.size.z / 2;
    // Another fire, or this one out of sight: over into the plain flames first. A fire that goes out keeps its air.
    // (One that has taken another's place is met a little further on. A hearth built round a campfire wants the finer box: it begins anew.)
    const beside = next && (next.id === t.id || next.id === null) ? 0.5 : 0.06;
    const same = next && t.on && (next.id === null || t.box === fits) && Math.abs(next.x - c.x - sx) < beside && Math.abs(next.z - c.z - sz) < beside && Math.abs(next.y - c.y) < 0.8;
    if (same) { t.id = next.id; t.empty = 0; }
    else if (t.on && t.id !== null && !burners.hearths.has(t.id)) t.id = null;
    if (t.on && !same) t.empty += dt;
    const leaves = t.on && !same && (!allowed || next !== null || t.empty > 7 || Math.hypot(c.x + sx - eye.x, c.z + sz - eye.z) > REACH + 3);
    if (leaves && t.share <= 0) { t.on = false; t.id = null; box.off(); return; } // (the next is taken up a frame later, in the box that fits it)
    if (!t.on) {
      burners.show(null, 0);
      if (!next) return;
      t.on = true; t.id = next.id; t.age = next.id === null ? AHEAD : 0; t.share = next.id === null ? 1 : 0; t.look = 0; t.empty = 0; t.chimney = undefined;
      box.place(next.x - sx, next.y - 0.14, next.z - sz);
      box.open();
      t.covered.fill(0);
      for (let i = 0; i < LAND * LAND; i++) box.column(i, 0.10, 99, 99);
    }
    t.age += dt;
    // Its chimney still draws when the fire in it has burnt down.
    if (t.id !== null) t.chimney = burners.hearths.get(t.id)?.walled?.chimney;
    t.share = THREE.MathUtils.clamp(t.share + (leaves ? -dt * 2.5 : t.age > AHEAD ? dt * 2 : 0), 0, 1);
    burners.show(t.id, t.share);

    // What is solid, a few columns at a time, round and round: a roof set over the fire, a wall, a pit.
    const from = c.y + 0.55, high = box.size.y;
    const solid = (col: { parent: () => { userData?: unknown; isFixed: () => boolean } | null }): boolean => { const b = col.parent(); return !!b?.isFixed() && (b.userData as { type?: string } | undefined)?.type !== 'fire'; };
    const cast = (x: number, y: number, z: number, way: 1 | -1, reach: number): number | null =>
      world.castRay(new rapier.Ray({ x, y, z }, { x: 0, y: way, z: 0 }), reach, true, undefined, undefined, undefined, undefined, solid as never)?.timeOfImpact ?? null;
    for (let n = 0; n < LOOKS; n++) {
      // Not in rows, so that a new roof is noticed all over at once.
      const i = (t.look * 157) % (LAND * LAND), x = c.x + (((i % LAND) + 0.5) / LAND) * box.size.x, z = c.z + ((Math.floor(i / LAND) + 0.5) / LAND) * box.size.z;
      t.look = (t.look + 1) % (LAND * LAND);
      const down = cast(x, from, z, -1, 1.2), up = cast(x, from, z, 1, high);
      const roof = up === null ? 99 : from + up - c.y, over = roof > high ? null : cast(x, c.y + high, z, -1, high - roof);
      t.covered[i] = roof < high ? 1 : 0;
      const { chimney } = t, part = chimney?.at(x, z);
      if (chimney && part) {
        t.covered[i] = 1;
        // Up the flue, and over its crown whatever hangs there; round it stone from the lintel to the crown.
        const over = part === 'flue' ? cast(x, chimney.top + 0.05, z, 1, high) : null;
        if (part === 'flue') box.column(i, 0.10, over === null ? 99 : chimney.top + 0.05 + over - c.y, 99);
        else box.column(i, 0.10, chimney.from - c.y, chimney.top - c.y);
        continue;
      }
      box.column(i, down === null ? -1 : from - down - c.y, roof, roof > high ? 99 : over === null || over <= 0 ? 99 : Math.max(high - over, roof + 0.12));
    }
    const shelter = t.covered.reduce((n, v) => n + v, 0) / t.covered.length;

    const blows = WIND * stirAt(c.x + sx, c.z + sz) * (1 - 0.8 * Math.min(1, shelter * 1.6));
    breeze.set(WIND_WAY.x * blows, 0, WIND_WAY.z * blows);
    // Further off every second frame is enough, as long as they are quick.
    t.owed += dt;
    if ((t.odd = !t.odd) && Math.hypot(c.x + sx - eye.x, c.z + sz - eye.z) > 7 && dt < 0.02) return;
    const step = t.owed;
    t.owed = 0;
    const pushers: Pusher[] = [];
    if (t.last.lengthSq() > 0 && delta > 0) {
      const v = t.last.set((eye.x - t.last.x) / delta, (eye.y - t.last.y) / delta, (eye.z - t.last.z) / delta);
      if (v.length() < 15 && Math.hypot(eye.x - c.x - sx, eye.z - c.z - sz) < 2.2) pushers.push({ x: eye.x, y: eye.y, z: eye.z, radius: 0.27, half: 0.6, vx: v.x, vy: v.y, vz: v.z });
    }
    t.last.set(eye.x, eye.y, eye.z);
    const fire = t.id === null ? undefined : burners.hearths.get(t.id);
    for (const body of physicsItemBodies.values()) {
      const b = body();
      if (pushers.length >= 6) break;
      if (!b?.isValid() || b.isSleeping() || !b.isDynamic()) continue;
      const p = b.translation();
      if (Math.abs(p.x - c.x - sx) > sx || Math.abs(p.z - c.z - sz) > sz || p.y < c.y || p.y > c.y + high) continue;
      const v = b.linvel();
      const fast = Math.hypot(v.x, v.y, v.z);
      if (fire && fast > 1.5 && Math.hypot(p.x - fire.x, p.z - fire.z) < 0.45 && p.y - fire.y < 0.4) burners.strike(t.id!);
      if (fast > 0.5) pushers.push({ x: p.x, y: p.y, z: p.z, radius: 0.13, half: 0.03, vx: v.x, vy: v.y, vz: v.z });
    }
    box.update(gl, step, burners.within(c, top.copy(c).add(box.size)), pushers, breeze, t.share, flameDay(sharedUniforms.uFogColor.value as THREE.Color));
  });
  return <>{[boxes.open, boxes.close].map((b, i) => <React.Fragment key={i}><primitive object={b.picture} /><primitive object={b.sparks} /></React.Fragment>)}</>;
};
