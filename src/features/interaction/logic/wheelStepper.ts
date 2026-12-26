/**
 * Turns raw wheel events into hotbar steps. Pure (time passed in) so it can be tested.
 *
 * Two hands turn this wheel, and they need opposite care:
 *  - A mouse wheel clicks. Every click is one step, at once, none lost. How far a click scrolls says
 *    nothing: a slow one is 4 px on a Mac and 100 to 120 px on Windows.
 *  - A trackpad (or a wheel that turns freely) flows: dozens of small events, and after the fingers
 *    have left it glides on for up to a second. A flick is one step, right at its start; fingers that
 *    keep moving go on stepping, evenly; the glide does nothing.
 */
export interface WheelInput {
  deltaX?: number; deltaY: number; deltaMode?: number;
  /** The old way of telling it: 120 for a click whatever the zoom of the page, three times the px for a flow. */
  wheelDeltaX?: number; wheelDeltaY?: number;
}

export interface WheelStepper {
  /** Returns +1 / -1 when this event completes a step, else 0. `calm`: each step is a big change, so keep them apart. */
  push(e: WheelInput, nowMs: number, calm?: boolean): -1 | 0 | 1;
}

export const WHEEL = {
  /** Clicks closer than this are one click told twice (ms). */
  clickGap: 25,
  calmClickGap: 120,
  /** Silence after which a flow has ended (ms). */
  pause: 150,
  /** A flow's first step comes after this many px, the later ones after this many each. */
  first: 14,
  /** One event out of silence that is this big needs no more: a mouse whose clicks `isClick` does not know. */
  lone: 4,
  next: 80,
  /** Time from a flow's first step to its second: longer than a flick. Then between later ones (ms). */
  hold: 320,
  every: 110,
  calmEvery: 420,
  /** Speed is taken over this long (ms): browsers deliver events late, early and melted together. */
  look: 48,
  /** Slowing down to this share of its top speed: a glide. */
  glideShare: 0.6,
  /** Not a glide after all: this many looks in a row without slowing, at this speed (px per ms) or more. */
  steadyLooks: 3,
  steadySpeed: 0.35,
} as const;

/** What a slow click of a mouse wheel scrolls on a Mac, in Chrome and Safari; fast ones are multiples. */
const MAC_CLICK = 4.000244140625;

const isClick = (px: number, mode: number, told: number): boolean => {
  if (mode !== 0) return true; // counted in lines: only wheels do that
  if (px >= 100 && (px % 100 === 0 || px % 120 === 0)) return true;
  if (told >= 120 && told % 120 === 0 && Math.abs(told - 3 * px) > 1) return true; // a zoomed page: 80 or 90.9 px
  const clicks = px / MAC_CLICK;
  return !Number.isInteger(px) && clicks > 0.99 && Math.abs(clicks - Math.round(clicks)) < 1e-3;
};

export function createWheelStepper(): WheelStepper {
  let lastEvent = -Infinity, lastStep = -Infinity;
  let sideways = false, way = 0, gone = 0, steps = 0;
  let flowing = false, gliding = false;
  let since = 0, travelled = 0, speed = 0, top = 0, steady = 0; // px per ms

  const begin = (dir: number, now: number) => { way = dir; gone = steps = travelled = speed = top = steady = 0; since = now; gliding = false; };

  /** One look at how fast it flows: has it become a glide, or are the fingers back? */
  const look = (now: number) => {
    const last = speed;
    speed = travelled / (now - since);
    travelled = 0;
    since = now;
    if (!gliding) {
      top = Math.max(top, speed);
      gliding = speed < top * WHEEL.glideShare && speed < last * 1.05;
      steady = 0;
      return;
    }
    steady = speed > last * 0.95 && speed > WHEEL.steadySpeed ? steady + 1 : 0;
    if (speed > last * 1.4 + 0.1 || steady >= WHEEL.steadyLooks) begin(way, now);
  };

  return {
    push(e, now, calm = false) {
      const { deltaMode = 0 } = e; // before the rest: Firefox counts in lines only for who asks first
      const { deltaX = 0, deltaY, wheelDeltaX = 0, wheelDeltaY = 0 } = e;
      const fresh = now - lastEvent > WHEEL.pause;
      // Sideways counts too (a swipe along the bar, Shift with the wheel), but one swipe keeps to one axis.
      if (fresh || !flowing) sideways = Math.abs(deltaX) > Math.abs(deltaY);
      const delta = sideways ? deltaX : deltaY;
      if (!delta) return 0;
      const dir = delta > 0 ? 1 : -1, px = Math.abs(delta);
      lastEvent = now;

      // In the middle of a flow an event of just 100 px is chance, not a click.
      flowing = (flowing && !fresh) || !isClick(px, deltaMode, Math.abs(sideways ? wheelDeltaX : wheelDeltaY));
      if (!flowing) {
        begin(dir, now);
        if (now - lastStep < (calm ? WHEEL.calmClickGap : WHEEL.clickGap)) return 0;
        lastStep = now;
        return dir;
      }

      if (fresh || dir !== way) begin(dir, now);
      else {
        travelled += px;
        if (now - since >= WHEEL.look) look(now);
      }
      if (gliding) return 0;

      gone += px;
      if (gone < (steps ? WHEEL.next : fresh ? WHEEL.lone : WHEEL.first)) return 0;
      const wait = calm ? WHEEL.calmEvery : steps === 1 ? WHEEL.hold : WHEEL.every;
      if (now - lastStep < wait) return 0;
      gone = 0;
      steps++;
      lastStep = now;
      return dir;
    },
  };
}
