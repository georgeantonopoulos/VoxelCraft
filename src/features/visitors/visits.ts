import type { Vector3 } from 'three';
import { CONCH_SECONDS } from '@core/audio/ambience/ConchSound';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import type { Wanderer } from '@features/environment/logic/wanderers';
import { tellOnce } from '@features/making/atHand';
import { useEnvironmentStore } from '@state/EnvironmentStore';
import { useGroveStore } from '@state/GroveStore';
import { tellInTurn } from '@features/grove/FieldNotes';
import { landingFor } from './landing';
import { HIDDEN, type Place } from './place';
import { VISITOR, Visitors, type Heard } from './visitor';

/** The lights as they stand in the sky now, and who of them has heard the shell. The dome tells it every frame (`sky`). */
export const visits = {
  guests: new Visitors(),
  now: 0,
  lights: [] as readonly Wanderer[],
  /** For looking at it: hollows awake, whatever the land says. */
  held: null as number | null,
  /** Where the one that was called is to stand, as found when the shell was blown. */
  place: null as Place | null,
  seen: 0,
  /** There was a gap: what was heard went on without anybody. The craft puts it right. */
  missed: false,
  /** The time of this frame. After a gap (a hidden tab) a visit goes on where it was. */
  tick(t: number): void {
    if (t - this.seen > 1) { this.guests.skip(t - this.seen); this.missed = true; }
    this.seen = t;
  },
  sky(t: number, lights: readonly Wanderer[], day: boolean): void {
    this.now = t; this.lights = lights;
    if (day) this.guests.day();
  },
};

/** What the shell has to say to someone who does not know yet what it does. */
const WORDS: Partial<Record<Heard, [id: string, text: string]>> = {
  past: ['conch-past', 'Something up there wanders among the stars. Look at it, and blow again'],
  colour: ['conch-colour', 'The light has heard it. It keeps its distance: too much of the land still sleeps'],
  closed: ['conch-closed', 'It finds no place to come down among all this. Call it from open ground'],
  nearer: ['conch-nearer', 'It has heard you, and it stands nearer. Call it again'],
};

let blown = -1e9, answer = 0, words = 0;
/** The world is left, or a visit is cut short: nothing of it is heard any more. */
export const hush = (): void => {
  window.clearTimeout(answer);
  window.dispatchEvent(new CustomEvent('vc-audio-visitor', { detail: { x: 0, y: 0, z: 0, part: 'hush' } }));
};
/** Another world: nobody there has heard anything. */
export const forget = (): void => { hush(); window.clearTimeout(words); visits.guests.end(false); visits.place = null; };
/** The player blows the great shell, looking along `look`. */
export const blowConch = (eye: Vector3, look: Vector3): void => {
  const at = performance.now();
  if (at - blown < CONCH_SECONDS * 1000 + 300) return;
  blown = at;
  window.dispatchEvent(new CustomEvent('vc-swing', { detail: { style: 'BLOW' } }));
  window.dispatchEvent(new CustomEvent('vc-audio-conch'));
  const { undergroundBlend, underwaterBlend } = useEnvironmentStore.getState();
  const open = undergroundBlend < 0.5 && underwaterBlend < 0.5 && sharedUniforms.uOvercast.value < 0.6;
  const awake = visits.held ?? useGroveStore.getState().progression.stats.hollowsRestored;
  const heard = open ? visits.guests.call(visits.now, look, visits.lights, awake, () => (visits.place = landingFor(eye, look)).hidden <= HIDDEN) : 'none';
  if (heard === 'colour' || heard === 'nearer' || heard === 'closed') {
    const step = visits.guests.calls - 1;
    answer = window.setTimeout(() => window.dispatchEvent(new CustomEvent('vc-audio-visitor', { detail: { x: 0, y: 0, z: 0, part: 'answer', step } })), VISITOR.answers * 1000);
  }
  const say = WORDS[heard];
  // Why it does not come is worth saying each time.
  if (say) words = window.setTimeout(() => (heard === 'closed' ? tellInTurn(say[1]) : tellOnce(...say)), (VISITOR.answers + 2.5) * 1000);
};
