import * as THREE from 'three';
import type { Wish } from '@features/player/walker';
import { climbs, ROPE, RopeLine, type Land } from './rope';

/** What the player asks for this frame. `sideX`, `sideZ`: to the right of the view, `aheadX`, `aheadZ`: along it. */
export interface Asked { /** -1 back .. 1 on. */ on: number; /** -1 left .. 1 right. */ side: number; leap: boolean; sideX: number; sideZ: number; aheadX: number; aheadZ: number }

/** From the middle of the body down to the soles. */
const LEG = 0.8;
/** So close under the edge the arms push up and the legs come over. */
const OVER_AT = 0.85;
/** It gives up getting over after this long (s). */
const OVER_LONGEST = 2.4;
/** Arms push the feet no higher than this above the edge (m). */
const OVER_HIGHEST = 1.3;
/** Off the ground for longer than this, the rope takes the weight: a bump in the path is not a fall (s). */
const CAUGHT_AFTER = 0.14;

/**
 * Somebody with a rope in their hands. On the ground it runs through them and
 * the walk is their own; off it they hang, climb hand over hand, swing, and
 * get up over the edge at the top. Pure: it turns what the player asks for
 * into a wish the walker understands.
 */
export class Climber {
  line: RopeLine | null = null;
  /** Off the ground, the weight on the rope. */
  hanging = false;
  /** Metres climbed since it was taken hold of: each grip of the hands is heard. */
  climbed = 0;
  /** All of it is out: no further. */
  atEnd = false;
  private over: { x: number; z: number; edge: number; time: number; gone: number; at: THREE.Vector3 } | null = null;
  private aloft = 0;
  private readonly hands = new THREE.Vector3();

  grip(anchor: THREE.Vector3, at: THREE.Vector3, land: Land): void {
    this.line = new RopeLine(anchor.clone());
    this.line.take(this.handsAt(at), land);
    this.over = null;
    this.hanging = this.atEnd = false;
    this.climbed = this.aloft = 0;
  }

  letGo(): void { this.line = null; this.over = null; this.hanging = false; }

  /** Off the rock with a push. */
  private leapOff(asked: Asked, walk: Wish): Wish {
    this.letGo();
    return { ...walk, jump: false, kick: { x: -asked.aheadX * 1.6, y: 3.2, z: -asked.aheadZ * 1.6 } };
  }

  handsAt(at: THREE.Vector3): THREE.Vector3 { return this.hands.set(at.x, at.y + ROPE.grip, at.z); }

  /** The wish for this frame: `walk` is what it would be without a rope. */
  wish(dt: number, at: THREE.Vector3, grounded: boolean, asked: Asked, walk: Wish, land: Land): Wish {
    const line = this.line;
    if (!line) return walk;
    const hands = this.handsAt(at);
    line.follow(hands, land);
    const pivot = line.pivot, far = hands.distanceTo(pivot);

    if (this.over && asked.leap) return this.leapOff(asked, walk);
    if (this.over) {
      const o = this.over;
      o.time += dt;
      const on = (at.x - o.at.x) * o.x + (at.z - o.at.z) * o.z, high = at.y - LEG - o.edge, clear = high > 0.08;
      o.at.copy(at);
      if (clear) o.gone += Math.max(0, on);
      const there = clear && (grounded || o.gone > 0.9);
      if (there || o.time > OVER_LONGEST || high > OVER_HIGHEST) {
        this.over = null;
        line.out = Math.min(ROPE.length, line.above + far);
        // Up, and the hook is no higher than the head: nothing left to climb.
        if (there && line.anchor.y < at.y + 0.9) { this.letGo(); return walk; }
      } else {
        // Still rock in front of the knees: further up.
        const free = clear && on > 0.9 * dt;
        return { x: o.x, z: o.z, speed: clear ? 2.2 : 0.5, jump: false, lift: free ? -0.3 : clear ? 1.2 : 2.3, steep: true };
      }
    }

    // Already hanging on a face too steep to stand on: on up, though the rope leads flatter over the edge.
    const up = asked.on > 0.1 && (climbs(hands, pivot) || (this.hanging && !grounded && pivot.y > hands.y - 1.5));
    this.aloft = grounded ? 0 : this.aloft + dt;
    if (!up && (grounded || (!this.hanging && this.aloft < CAUGHT_AFTER))) {
      this.hanging = false;
      // Come up, and standing by the hook: the hands are free again.
      if (grounded && this.climbed > 1 && line.anchor.y < at.y + 0.9 && Math.hypot(line.anchor.x - at.x, line.anchor.z - at.z) < 2.2) { this.letGo(); return walk; }
      const whole = line.above + far;
      line.out = Math.min(ROPE.length, whole);
      // At its end: no further away.
      const left = ROPE.length - whole;
      const off = walk.x * (at.x - pivot.x) + walk.z * (at.z - pivot.z) > 0;
      this.atEnd = left < 0.3 && off;
      // One rule wherever one stands: a jump lets go.
      if (asked.leap) { this.letGo(); return walk; }
      // Walking up beside it, a hand on the rope helps over what is too steep for the feet alone.
      if (asked.on > 0.1 && pivot.y - hands.y > far * 0.2 && walk.x * (pivot.x - at.x) + walk.z * (pivot.z - at.z) > 0) return { ...walk, speed: Math.min(walk.speed, 2.4), steep: true };
      return left < 0.8 && off ? { ...walk, speed: walk.speed * Math.max(0, left / 0.8) } : walk;
    }

    this.hanging = true;
    if (asked.leap) return this.leapOff(asked, walk);
    if (up) {
      // No tighter than the body can follow: wedged under a ledge, the hands stop.
      const next = Math.max(line.out - ROPE.up * dt, line.above + far - 0.12);
      if (next < line.out) this.climbed += line.out - next;
      line.out = next;
      // Hands at the edge, or already above a corner further on: a push, and the legs come over.
      if (far < OVER_AT || hands.y > pivot.y - 0.1) {
        const beyond = line.bends.length > 1 ? line.bends[line.bends.length - 2] : line.anchor;
        let x = pivot.x - hands.x, z = pivot.z - hands.z;
        if (Math.hypot(x, z) < 0.6) { x = beyond.x - hands.x; z = beyond.z - hands.z; }
        // Under the hook itself: on over it, the way the body faces the rock.
        if (Math.hypot(x, z) < 0.35 || (beyond === pivot && far < OVER_AT)) { x = asked.aheadX; z = asked.aheadZ; }
        const l = Math.hypot(x, z) || 1;
        this.over = { x: x / l, z: z / l, edge: pivot.y, time: 0, gone: 0, at: at.clone() };
      }
    } else if (asked.on < -0.1) { line.out = Math.min(ROPE.length, line.out + ROPE.down * dt); this.atEnd = line.out > ROPE.length - 0.05; }
    return {
      x: asked.sideX * asked.side, z: asked.sideZ * asked.side, speed: ROPE.side, jump: false,
      rope: { x: pivot.x, y: pivot.y - ROPE.grip, z: pivot.z, free: line.free, haul: up ? ROPE.up * 1.35 : undefined },
    };
  }
}
