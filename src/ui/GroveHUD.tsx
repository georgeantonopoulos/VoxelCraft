import { VOICES } from '@features/heart/heartShape';
import { useSettingsStore } from '@/state/SettingsStore';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ItemType } from '@/types';
import { useWorldStore } from '@state/WorldStore';
import { bearingTo } from '@features/grove/hollowSense';
import { useGroveStore, GroveToast } from '@state/GroveStore';
import { playerState, subscribeThrottled } from '@core/player/PlayerState';
import { questAt, questProgress, RANKS, rankIndexFor, STRIDE_PER_RANK } from '@features/grove/questLine';
import { hollowIdAt } from '@features/grove/groveEvents';
import type { MusicCue } from '@core/audio/ambience/GroveMusic';
import { offeringFor } from '@features/grove/story';
import { VineRule } from '@ui/grove/GroveOrnaments';
import { useHudPresence, presenceStyle } from '@state/HudPresenceStore';

/**
 * Grove HUD — the Keeper's view of their progress.
 *
 *  - Quest tracker (top-left): current Keeper's Path step, on a soft shadow
 *    rather than a box, with rank and essence underneath.
 *  - Lumina Sense (top-centre): heading strip with cardinal points and the
 *    glowing marker for the next hollow.
 *  - World vitality (top-right): ring meter beside the settings button (HUD.tsx).
 *  - Toasts: quest completions, rank-ups and discoveries.
 *  - Controls reference: toggled with H so it never crowds the screen.
 */

const TOAST_LIFETIME_MS = 4600;

/** Turns "press Q" / "right click" in hint text into key caps. */
export const renderHint = (text: string): React.ReactNode[] =>
  text.split(/(\b[QCHZB]\b|right click|left click)/g).map((part, i) => {
    if (/^[QCHZB]$/.test(part)) return <span key={i} className="grove-key">{part}</span>;
    if (/^(right|left) click$/i.test(part)) {
      return <span key={i} className="grove-key">{part.toLowerCase().startsWith('right') ? 'Right click' : 'Left click'}</span>;
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });

const ProgressPips: React.FC<{ value: number; goal: number }> = ({ value, goal }) => {
  if (goal > 10) {
    const pct = Math.min(100, (value / goal) * 100);
    return (
      <div className="h-[3px] w-40 overflow-hidden rounded-full bg-lichen/15">
        <div className="h-full rounded-full bg-gradient-to-r from-moss to-lumina transition-[width] duration-700" style={{ width: `${pct}%` }} />
      </div>
    );
  }
  return (
    <div className="flex items-center gap-1.5">
      {Array.from({ length: goal }, (_, i) => {
        const done = i < value;
        return (
          <span
            key={i}
            className="h-2 w-2 rotate-45 rounded-[2px] transition-all duration-500"
            style={done
              ? { background: 'linear-gradient(135deg, #d9eea0, #9dbd62)', boxShadow: '0 0 8px rgba(157,189,98,0.7)' }
              : { border: '1px solid rgba(215,220,182,0.45)' }}
          />
        );
      })}
    </div>
  );
};

/** At the foot of the Heart: how many of its roots have light. */
const HeartAsks: React.FC = () => {
  const near = useGroveStore((s) => s.compass?.kind === 'heart' && s.compass.distance < 24);
  const lit = useGroveStore((s) => s.heart.lit.length);
  if (!near) return null;
  return (
    <div className="mt-3">
      <p className="font-display text-[16px] font-semibold italic leading-snug text-lumina">Each of its seven roots asks for one Lumina flora.</p>
      <div className="mt-1.5 flex items-center gap-3">
        <ProgressPips value={lit} goal={VOICES} />
        <span className="grove-num text-[12px] text-lichen/90">{lit} / {VOICES}</span>
      </div>
    </div>
  );
};

/** Standing before a sleeping hollow: what it asks, and what it has been given. */
const HollowAsks: React.FC = () => {
  const id = useGroveStore((s) => (s.compass?.kind === 'hollow' && s.compass.distance < 14 ? hollowIdAt(s.compass.x, s.compass.z) : null));
  const given = useGroveStore((s) => (id ? s.offerings[id] ?? 0 : 0));
  const asks = useGroveStore((s) => offeringFor(s.progression.stats.hollowsRestored));
  if (!id) return null;
  return (
    <div className="mt-3">
      <p className="font-display text-[16px] font-semibold italic leading-snug text-lumina">This hollow asks for {asks} Lumina flora.</p>
      <div className="mt-1.5 flex items-center gap-3">
        <ProgressPips value={given} goal={asks} />
        <span className="grove-num text-[12px] text-lichen/90">{given} / {asks}</span>
      </div>
    </div>
  );
};

const QuestTracker: React.FC = () => {
  const progression = useGroveStore((s) => s.progression);
  const touch = useSettingsStore((s) => s.inputMode) === 'touch';
  const quest = questAt(progression.questIndex);
  const { value, goal } = questProgress(progression);
  const essence = progression.essence;
  const rankIdx = rankIndexFor(essence);
  const rank = RANKS[rankIdx];
  const next = RANKS[rankIdx + 1];
  const rankPct = next ? ((essence - rank.minEssence) / (next.minEssence - rank.minEssence)) * 100 : 100;

  // One line while playing. How to do it shows when it is new, and everything with Tab held.
  const asked = useHudPresence((s) => !!s.holds.tab);
  const [fresh, setFresh] = useState(true);
  // The announcement says how; the line does not repeat it meanwhile.
  const told = useGroveStore((s) => s.toasts[0]?.notice.kind === 'quest-start');
  useEffect(() => {
    setFresh(true);
    const id = window.setTimeout(() => setFresh(false), 14000);
    return () => window.clearTimeout(id);
  }, [progression.questIndex]);

  return (
    <div className="grove-text-shadow w-[320px]">
      <h2 className="flex items-center gap-2.5 font-display text-[21px] font-medium leading-tight text-parchment">
        <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0 text-ember" fill="currentColor" aria-hidden="true"><path d="M3.4 21.4 9 15.8C6.6 10.2 10.4 4 20.6 2.8 21.2 12.8 15.4 18.2 9.7 16.5L4.3 22.2Z" /></svg>
        <span>{quest.title}</span>
        <span className="grove-num text-[15px] text-lichen/85">{value} of {goal}</span>
      </h2>
      {((fresh && !told) || asked) && (
        <p className="grove-fade-in mt-1.5 pl-[30px] text-[15px] leading-snug text-parchment/90">{renderHint(touch && quest.touchHint ? quest.touchHint : quest.hint)}</p>
      )}
      {asked && (
        <div className="grove-fade-in pl-[30px]">
          <p className="mt-1.5 font-display text-[15px] italic leading-snug text-lichen/85">{quest.lore}</p>
          <div className="mt-3 flex items-center gap-2 text-[14px]" title={next ? `${next.minEssence - essence} essence to ${next.title}` : 'Highest rank'}>
            <span className="font-display text-[16px] text-ember">{rank.title}</span>
            <span className="h-[3px] w-16 overflow-hidden rounded-full bg-ember/20"><span className="block h-full rounded-full bg-ember/80 transition-[width] duration-700" style={{ width: `${rankPct}%` }} /></span>
            <span className="grove-num text-lichen/85">{essence} essence</span>
          </div>
        </div>
      )}
      <div className="pl-[30px]"><HollowAsks />
        <HeartAsks /></div>
    </div>
  );
};

/** Ring meter for world vitality (restored hollows raise it). */
export const VitalityRing: React.FC = () => {
  const vitality = useGroveStore((s) => s.vitality);
  const restored = useGroveStore((s) => s.progression.stats.hollowsRestored);
  const r = 17;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(1, vitality));
  return (
    <div className="flex items-center gap-2.5 grove-text-shadow" title={`Life in the land: ${restored} hollow${restored === 1 ? '' : 's'} restored`}>
      <div className="text-right leading-tight">
        <div className="font-display text-[15px] text-parchment">The land</div>
        <div className="text-[13px] text-lichen/85">{restored} hollow{restored === 1 ? '' : 's'} woken</div>
      </div>
      <div className="relative h-11 w-11">
        <svg viewBox="0 0 44 44" className="h-11 w-11 -rotate-90">
          {/* A soft hollow (shade fading out), matching the hotbar, not a solid disc. */}
          <circle cx="22" cy="22" r="21" fill="url(#vit-shade)" />
          <circle cx="22" cy="22" r={r} fill="none" stroke="rgba(215,220,182,0.16)" strokeWidth="1.5" />
          <circle
            cx="22" cy="22" r={r} fill="none"
            stroke="url(#vit-grad)" strokeWidth="2.5" strokeLinecap="round"
            strokeDasharray={`${c * pct} ${c}`}
            style={{ transition: 'stroke-dasharray 1200ms ease' }}
          />
          <defs>
            <radialGradient id="vit-shade">
              <stop offset="0" stopColor="#070b0a" stopOpacity="0.5" />
              <stop offset="0.72" stopColor="#070b0a" stopOpacity="0.32" />
              <stop offset="1" stopColor="#070b0a" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="vit-grad" x1="0" x2="1" y1="0" y2="1">
              <stop offset="0" stopColor="#9dbd62" />
              <stop offset="1" stopColor="#f2cf7c" />
            </linearGradient>
          </defs>
        </svg>
        <div className="grove-num absolute inset-0 flex items-center justify-center text-[11px] font-bold text-parchment">
          {Math.round(pct * 100)}
        </div>
      </div>
    </div>
  );
};

/**
 * Heading strip: ticks and cardinal points slide with the view (±90°), the
 * Lumina marker shows where the next hollow lies. Heading updates arrive from
 * the throttled player subscription and are written straight to the DOM.
 */
const STRIP_HALF_FOV = Math.PI / 2;
const CARDINALS: Array<[string, number]> = [
  ['N', 0], ['NE', Math.PI / 4], ['E', Math.PI / 2], ['SE', (3 * Math.PI) / 4],
  ['S', Math.PI], ['SW', -(3 * Math.PI) / 4], ['W', -Math.PI / 2], ['NW', -Math.PI / 4],
];

const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

const LuminaCompass: React.FC = () => {
  const compass = useGroveStore((s) => s.compass);
  const asked = useHudPresence((s) => !!s.holds.tab);
  const markerRef = useRef<HTMLDivElement>(null);
  const cardinalRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const entities = useWorldStore((s) => s.entities);
  const ways = useMemo(() => [...entities.values()].filter((e) => e.type === ItemType.MARKER), [entities]);
  const wayRefs = useRef<Array<HTMLDivElement | null>>([]);
  /** The way marker looked towards (or any, when asked), and how far it is. */
  const [way, setWay] = useState<number | null>(null);
  const compassRef = useRef(compass);
  compassRef.current = compass;

  useLayoutEffect(() => {
    const place = (el: HTMLElement | null, bearing: number, clampEdge: boolean) => {
      if (!el) return;
      // playerState.rotation is counter-clockwise; bearings are clockwise.
      const rel = wrapAngle(bearing + playerState.rotation);
      const out = Math.abs(rel) > STRIP_HALF_FOV;
      const clamped = Math.max(-STRIP_HALF_FOV, Math.min(STRIP_HALF_FOV, rel));
      el.style.left = `${50 + (clamped / STRIP_HALF_FOV) * 50}%`;
      if (clampEdge) {
        el.style.opacity = out ? '0.5' : '1';
      } else {
        // Fade ticks towards the strip ends.
        el.style.opacity = out ? '0' : String(1 - Math.pow(Math.abs(rel) / STRIP_HALF_FOV, 2));
      }
    };
    const update = () => {
      CARDINALS.forEach(([, b], i) => place(cardinalRefs.current[i], b, false));
      const target = compassRef.current;
      if (target) place(markerRef.current, target.bearing, true);
      let ahead: number | null = null, off = asked ? Math.PI : 0.13;
      ways.forEach((w, i) => {
        const bearing = bearingTo(playerState.x, playerState.z, w.position.x, w.position.z), turn = Math.abs(wrapAngle(bearing + playerState.rotation));
        const far = Math.hypot(w.position.x - playerState.x, w.position.z - playerState.z);
        place(wayRefs.current[i], bearing, true);
        if (wayRefs.current[i] && far < 4) wayRefs.current[i]!.style.opacity = '0';
        if (turn < off && far >= 4) { off = turn; ahead = Math.round(far); }
      });
      setWay(ahead);
    };
    update();
    return subscribeThrottled(update);
  }, [compass, ways, asked]);

  const label = compass ? { hollow: 'Hollow oak', grove: 'Sacred grove', heart: 'The Heart' }[compass.kind] : '';
  const dist = compass
    ? (compass.distance < 1000 ? `${Math.round(compass.distance)} m` : `${(compass.distance / 1000).toFixed(1)} km`)
    : '';

  return (
    <div className="flex flex-col items-center grove-text-shadow">
      <div className="relative h-8 w-[380px]">
        <div
          className="absolute inset-x-0 top-1/2 h-px"
          style={{ background: 'linear-gradient(90deg, transparent, rgba(215,220,182,0.45) 20%, rgba(215,220,182,0.45) 80%, transparent)' }}
        />
        <div className="absolute left-1/2 top-[6px] h-[18px] w-px -translate-x-1/2 bg-parchment/70" />
        {CARDINALS.map(([name], i) => (
          <span
            key={name}
            ref={(el) => { cardinalRefs.current[i] = el; }}
            className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 font-display leading-none ${name.length === 1 ? 'text-[15px] font-bold text-parchment' : 'text-[11px] text-lichen/60'}`}
            style={{ paddingBottom: 1, textShadow: '0 0 6px rgba(0,0,0,0.9), 0 0 2px rgba(0,0,0,0.9)' }}
          >
            {name}
          </span>
        ))}
        {ways.map((w, i) => (
          <div key={w.id} ref={(el) => { wayRefs.current[i] = el; }} className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 transition-[left] duration-100">
            {/* A feather. */}
            <svg width="13" height="24" viewBox="0 0 13 24" aria-hidden="true" style={{ filter: 'drop-shadow(0 0 2px rgba(0,0,0,0.9))' }}>
              <path d="M7 1 C12 5 12 13 7 19 L6.4 19 C1.4 14 2 6 7 1 Z" fill="#e0c9a0" />
              <path d="M7 3 L6.5 23.5" stroke="#5d432a" strokeWidth="1.1" strokeLinecap="round" />
              <path d="M9.9 8 L7.6 10 M9.6 12 L7.4 14 M3.6 9.5 L6.2 12" stroke="#7a5a39" strokeWidth="0.9" />
            </svg>
          </div>
        ))}
        {compass && (
          <div ref={markerRef} className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 transition-[left] duration-100">
            <div className="lumina-marker h-3.5 w-3.5" />
          </div>
        )}
      </div>
      {(asked || (compass && compass.distance < 60)) && (
        <div className="grove-fade-in mt-0.5 font-display text-[15px] text-lumina">
          {compass ? <>{label}, <span className="grove-num">{dist}</span></> : <span className="text-lichen/70">No sleeping oak near here</span>}
        </div>
      )}
      {way !== null && <div className="grove-fade-in mt-0.5 font-display text-[15px]" style={{ color: '#e6d3ae' }}>Way marker, <span className="grove-num">{way < 1000 ? `${way} m` : `${(way / 1000).toFixed(1)} km`}</span></div>}
    </div>
  );
};

const ToastItem: React.FC<{ toast: GroveToast }> = ({ toast }) => {
  const dismiss = useGroveStore((s) => s.dismissToast);
  useEffect(() => {
    const handle = window.setTimeout(() => dismiss(toast.id), TOAST_LIFETIME_MS);
    return () => window.clearTimeout(handle);
  }, [toast.id, dismiss]);

  // A short musical motif marks the moment (AudioManager handles vc-music-cue).
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('vc-music-cue', { detail: { kind: toast.notice.kind satisfies MusicCue } }));
  }, [toast.id, toast.notice.kind]);

  const touchMode = useSettingsStore((s) => s.inputMode) === 'touch';
  const n = toast.notice;
  let eyebrow = '';
  let title = '';
  let detail: React.ReactNode = '';
  let tone = '#9dbd62';
  switch (n.kind) {
    case 'quest-complete':
      eyebrow = 'Path complete'; title = n.title; detail = `+${n.essence} essence`; tone = '#b5d178';
      break;
    case 'quest-start':
      eyebrow = 'A new path'; title = n.title; detail = renderHint(touchMode && n.touchHint ? n.touchHint : n.hint); tone = '#a4f2e4';
      break;
    case 'rank-up':
      eyebrow = 'You are now'; title = n.title; detail = `Keeper's Stride +${Math.round(STRIDE_PER_RANK * 100)}%. The Grove remembers your name`; tone = '#f2cf7c';
      break;
    case 'discovery':
      eyebrow = n.detail; title = n.title; detail = ''; tone = '#d7dcb6';
      break;
    case 'offering':
      eyebrow = 'The hollow drinks the light'; title = `${n.left} more`; detail = 'It is not enough yet to wake it'; tone = '#a4f2e4';
      break;
    case 'voice':
      eyebrow = 'A root takes the light'; title = n.lit < VOICES ? `${n.lit} of ${VOICES} voices` : 'Seven voices'; detail = n.lit < VOICES ? 'Its limb remembers' : 'Stand back, and look up'; tone = '#a4f2e4';
      break;
    case 'gift':
      eyebrow = 'The hollow gives you'; title = n.title; detail = n.does; tone = '#f2cf7c';
      break;
    case 'verse':
      // Lore stays out of the way: it waits in the book for whoever wants it.
      eyebrow = 'A page for your book'; title = n.title; tone = '#a4f2e4';
      detail = touchMode ? 'Read it from the settings' : renderHint('Read it with B');
      break;
  }

  return (
    <div className="grove-toast grove-veil grove-text-shadow flex min-w-[300px] max-w-[460px] flex-col items-center px-6 text-center">
      <div className="grove-eyebrow" style={{ color: tone }}>{eyebrow}</div>
      <div className="mt-0.5 font-display text-[30px] font-semibold leading-tight text-parchment">{title}</div>
      <VineRule className="my-1 opacity-90" width={150} />
      {detail && <div className="text-[16px] text-parchment/95">{detail}</div>}
    </div>
  );
};

const ToastStack: React.FC = () => {
  const toasts = useGroveStore((s) => s.toasts);
  // Held while the pause/begin screen is up (it has its own centred title);
  // the queue plays once the player is in the world, since a toast's timer
  // starts when it mounts.
  const paused = useHudPresence((s) => !!s.holds.paused);
  if (paused) return null;
  // One at a time, in order: a burst (quest done, rank up, new quest) plays as
  // a short sequence instead of stacking mid-screen. Each dismisses itself.
  const shown = toasts.slice(0, 1);
  return (
    <div className="absolute left-1/2 top-[18%] flex -translate-x-1/2 flex-col items-center gap-7">
      {shown.map((t) => <ToastItem key={t.id} toast={t} />)}
    </div>
  );
};

const CONTROL_ROWS: Array<[string[], string]> = [
  [['W', 'A', 'S', 'D'], 'Walk'],
  [['Space'], 'Jump'],
  [['Shift'], 'Run'],
  [['Z'], 'Crouch (hold)'],
  [['Shift'], 'Dive when swimming'],
  [['Left click'], 'Dig, chop, saw or strike'],
  [['Right click'], 'Place, throw or use'],
  [['Right click'], 'Throw a hook, pull it tight, let go'],
  [['Q'], 'Gather; lift or set down a log'],
  [['Right click'], 'Lay a stick on a fire'],
  [['R'], 'Turn a carried log (or scroll)'],
  [['M'], 'Your map'],
  [['J'], 'Building sketches'],
  [['N'], 'Field notes'],
  [['B'], 'Book of the Grove'],
  [['C'], 'Craft (with a stick selected)'],
  [['1–9'], 'Choose item (or scroll)'],
  [['Esc'], 'Pause'],
];

const CONTROLS_SEEN_KEY = 'vc-controls-seen-v1';

const ControlsHelp: React.FC = () => {
  // The full list opens by itself only the very first time; after that it
  // waits behind H (it filled the right side on every world entry).
  const [open, setOpen] = useState(() => {
    try { return !window.localStorage.getItem(CONTROLS_SEEN_KEY); } catch { return true; }
  });
  const hold = useHudPresence((s) => s.hold);
  useEffect(() => hold('controls', open), [open, hold]);
  useEffect(() => () => hold('controls', false), [hold]);

  useEffect(() => {
    // First-time players see controls briefly; afterwards H toggles them.
    try { window.localStorage.setItem(CONTROLS_SEEN_KEY, '1'); } catch { /* storage blocked */ }
    const auto = window.setTimeout(() => setOpen(false), 20000);
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'h' && !e.repeat) setOpen((o) => !o);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(auto);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  if (!open) {
    return (
      <div className="grove-text-shadow text-[14px] text-lichen/70">
        <span className="grove-key">H</span> controls
      </div>
    );
  }

  return (
    <div className="grove-text-shadow text-[15px]">
      <div className="grove-eyebrow mb-1.5 text-right">Controls</div>
      {CONTROL_ROWS.map(([keys, action]) => (
        <div key={action} className="flex items-center justify-end gap-3 leading-[28px]">
          <span className="text-right font-medium text-parchment">{action}</span>
          <span className="min-w-[88px] whitespace-nowrap text-right">{keys.map((k) => <span key={k} className="grove-key">{k}</span>)}</span>
        </div>
      ))}
      <div className="mt-1.5 text-right text-[13.5px] text-lichen/75"><span className="grove-key">H</span> to hide</div>
    </div>
  );
};

export const GroveHUD: React.FC<{ showControls?: boolean }> = ({ showControls = true }) => {
  const awake = useHudPresence((s) => s.awake);
  const paused = useHudPresence((s) => !!s.holds.paused);
  return (
    <>
      <div className="absolute left-7 top-6" style={presenceStyle(awake && !paused, 0)}>
        <QuestTracker />
      </div>
      <div className="absolute left-1/2 top-3 -translate-x-1/2" style={presenceStyle(awake && !paused, paused ? 0 : 0.5)}>
        <LuminaCompass />
      </div>
      <ToastStack />
      {showControls && (
        <div className="absolute bottom-6 right-6 max-w-[360px]" style={presenceStyle(awake && !paused, 0)}>
          <ControlsHelp />
        </div>
      )}
    </>
  );
};
