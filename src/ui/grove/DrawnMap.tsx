import { brooks } from '@features/terrain/logic/brooks';
import { leftIn } from '@/state/openMouths';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { WATER_LEVEL } from '@/constants';
import { isPointerCaptured } from '@core/input/pointerCapture';
import { lastStood, playerState } from '@core/player/PlayerState';
import { ringsNear } from '@features/grove/FindsLying';
import { drawnMap } from '@features/map/drawnMap';
import { landmarks } from '@features/map/landmarks';
import type { MapMessage, MapReply } from '@features/map/map.worker';
import { Painter, STICK_COLOURS } from '@features/map/painter';
import { onPaper } from '@features/map/pen';
import { rub, thin, WORDS_LONG, type Stick, type Stroke } from '@features/map/sketch';
import { WorldType } from '@features/terrain/logic/BiomeManager';
import { columnInfo } from '@features/terrain/logic/terrainShape';
import type { Tile } from '@features/map/land';
import { useSettingsStore } from '@/state/SettingsStore';
import { useSketchbookStore } from '@/state/SketchbookStore';

/** Milliseconds between looks about while walking. */
const EVERY = 1500;
/** This far under the ground one sees nothing of the land (m). */
const UNDER = 7;
const CLOSEST = 6, FURTHEST = 0.5;

/** What the hand holds: nothing (it moves the sheet), a stick of colour, a pen for words, or a crumb of bread to rub out with. */
type Hold = 'hand' | Stick | 'words' | 'rub';
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Tiles already drawn in this world; the land does not change, so they are kept while it is played. */
const sheet = { of: '', tiles: new Map<string, Tile>() };

const Stub: React.FC<{ colour: string }> = ({ colour }) => (
  <svg viewBox="0 0 44 14" className="h-[14px] w-[44px]" aria-hidden>
    <path d="M2 8.5 L8 4.2 L24 2.8 L41 3.6 L42.4 7 L41 10.8 L22 12 L9 11.4 Z" fill={colour} />
    <path d="M8 4.2 L24 2.8 L41 3.6 L40 6 L23 5.6 L9.5 7 Z" fill="#fff" opacity="0.14" />
    <path d="M12 9.5 L20 9 M26 10 L36 9.2" stroke="#000" strokeWidth="0.8" opacity="0.25" fill="none" />
  </svg>
);
const Drawing: React.FC<{ d: string; fill?: string }> = ({ d, fill = 'none' }) => (
  <svg viewBox="0 0 30 18" className="h-[18px] w-[30px]" aria-hidden><path d={d} fill={fill} stroke="#3a2a1b" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
const HOLDS: { hold: Hold; word: string; says: string; look: React.ReactNode }[] = [
  { hold: 'hand', word: 'Move', says: 'Move the map', look: <Drawing d="M15 1.6 L15.2 16.4 M15 1.6 L12.6 4.4 M15 1.6 L17.6 4.2 M15.2 16.4 L12.8 13.8 M15.2 16.4 L17.4 13.6 M4 9.2 L26.4 8.8 M4 9.2 L7 6.8 M4 9.2 L7.2 11.4 M26.4 8.8 L23.4 6.6 M26.4 8.8 L23.6 11.2" /> },
  { hold: 'charcoal', word: 'Charcoal', says: 'Draw with charcoal', look: <Stub colour={STICK_COLOURS.charcoal} /> },
  { hold: 'ochre', word: 'Ochre', says: 'Draw with ochre', look: <Stub colour={STICK_COLOURS.ochre} /> },
  { hold: 'berry', word: 'Berry', says: 'Draw with berry juice', look: <Stub colour={STICK_COLOURS.berry} /> },
  { hold: 'words', word: 'Words', says: 'Write a few words', look: <Drawing d="M5 15.6 C6 11 10 5 24.6 1.8 C22 8 15 12.4 7.4 13 M5 15.6 C9 9.6 14 6.4 20 4.4" /> },
  { hold: 'rub', word: 'Rub out', says: 'Rub out what you drew', look: <Drawing fill="#f3e9cc" d="M5 11 C4 7 8 3.4 14 3.6 C20 2.6 26 5 25.6 9.4 C26 13.6 20 15 14.6 14.6 C9.6 15.4 5.4 14.4 5 11 Z M10 8 L10.4 8.2 M16 10.6 L16.5 10.8 M19.6 7 L20 7.3" /> },
];

/**
 * The map the player draws as they walk (M). It shows only land they have been
 * near, in ink from memory (`features/map`), and takes strokes and words of
 * their own on top. Closed, it only looks about every second and a half.
 */
export const DrawnMap: React.FC<{ seed: number; worldType: WorldType }> = ({ seed, worldType }) => {
  const open = useSketchbookStore((s) => s.open && s.paper === 'map');

  useEffect(() => {
    const release = drawnMap.bind(seed, worldType), world = `${seed}:${worldType}`;
    if (sheet.of !== world) { sheet.of = world; sheet.tiles.clear(); }
    // The last land's place is still there until the player has stood in this one.
    const steps = lastStood.steps;
    const look = () => {
      if (lastStood.steps - steps < 30) return;
      const { x, y, z } = playerState;
      if (worldType !== WorldType.SKY_ISLANDS && y < Math.max(WATER_LEVEL, columnInfo(x, z).height) - UNDER) return;
      drawnMap.walk(x, z, ringsNear.all());
    };
    const timer = window.setInterval(look, EVERY);
    return () => { window.clearInterval(timer); release(); };
  }, [seed, worldType]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.target instanceof HTMLInputElement) return;
      const st = useSketchbookStore.getState(), reading = st.open && st.paper === 'map';
      if (e.code === 'KeyM' && !e.metaKey && !e.ctrlKey) {
        if (reading) { st.setOpen(false); return; }
        if (!st.open && (!isPointerCaptured() || useSettingsStore.getState().isSettingsOpen)) return;
        document.exitPointerLock?.();
        st.setOpen(true, 'map');
      } else if (reading && e.code === 'Escape') st.setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as { __map?: unknown }).__map = drawnMap;
  }, []);

  return open ? <Sheet seed={seed} worldType={worldType} /> : null;
};

const Sheet: React.FC<{ seed: number; worldType: WorldType }> = ({ seed, worldType }) => {
  const canvas = useRef<HTMLCanvasElement>(null), page = useRef<HTMLDivElement>(null);
  const [hold, setHold] = useState<Hold>('hand');
  const [canUndo, setCanUndo] = useState(drawnMap.canTakeBack);
  const [writing, setWriting] = useState<{ left: number; top: number; x: number; z: number; size: number; px: number } | null>(null);
  const touch = useSettingsStore((s) => s.inputMode === 'touch');
  const held = useRef<Hold>(hold);
  held.current = hold;
  const lastStick = useRef<Stick>('charcoal');
  if (hold !== 'hand' && hold !== 'words' && hold !== 'rub') lastStick.current = hold;
  /** Asks for another frame; set once the sheet is on the table. */
  const wake = useRef<() => void>(() => undefined), painter = useRef<Painter | null>(null);

  const close = () => useSketchbookStore.getState().setOpen(false);
  const drawn = useCallback(() => {
    if (painter.current) painter.current.sketch = drawnMap.sketch;
    setCanUndo(drawnMap.canTakeBack);
    wake.current();
  }, []);
  const undo = useCallback(() => { drawnMap.takeBack(); drawn(); }, [drawn]);

  useEffect(() => {
    page.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'KeyZ' || !(e.metaKey || e.ctrlKey) || e.target instanceof HTMLInputElement) return;
      e.preventDefault();
      undo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo]);

  useEffect(() => {
    const el = canvas.current!, p = painter.current = new Painter(el, drawnMap.seen);
    p.tiles = sheet.tiles;
    p.marks = landmarks(drawnMap);
    p.sketch = drawnMap.sketch;
    // Roughly: nobody knows to the metre where they stand.
    const near = (v: number) => Math.round(v / 10) * 10;
    p.me = drawnMap.seen.count ? onPaper(near(playerState.x), near(playerState.z)) : null;

    // --- Where to look first: at all of it while it is small, at oneself later ---
    const box = el.getBoundingClientRect();
    const fit = () => { const w = el.clientWidth, h = el.clientHeight; p.size(w, h, Math.min(2, window.devicePixelRatio || 1)); return [w, h]; };
    const [w, h] = fit();
    const bounds = drawnMap.seen.bounds(), [ax, az] = onPaper(bounds.x0, bounds.z0), [bx, bz] = onPaper(bounds.x1, bounds.z1);
    const whole = Math.min((w - 90) / Math.max(40, bx - ax), (h - 190) / Math.max(40, bz - az)), me = p.me ?? [0, 0];
    if (whole > 0.85) p.view = { x: (ax + bx) / 2, z: (az + bz) / 2 + 14 / whole, zoom: Math.min(2.8, whole) };
    else {
      // Oneself well inside the picture, and as much as possible of the rest.
      const zoom = 1.05, dx = (w / 2 - 170) / zoom, dz = (h / 2 - 170) / zoom;
      p.view = { x: clamp((ax + bx) / 2, me[0] - dx, me[0] + dx), z: clamp((az + bz) / 2, me[1] - dz, me[1] + dz), zoom };
    }
    const settle = () => { p.view.zoom = clamp(p.view.zoom, FURTHEST, CLOSEST); p.view.x = clamp(p.view.x, ax - 150, bx + 150); p.view.z = clamp(p.view.z, az - 150, bz + 150); };

    // --- The land, drawn by a worker while the sheet is open ---
    const worker = new Worker(new URL('../../features/map/map.worker.ts', import.meta.url), { type: 'module' });
    const send = (m: MapMessage) => worker.postMessage(m);
    send({ type: 'CONFIGURE', payload: { seed, worldType, found: [...brooks.found], shut: [...brooks.shut], runs: [...brooks.runs], left: seed === undefined ? [] : leftIn(worldType, seed) } });
    const asked = new Set<string>();
    let onItsWay = 0, came = 0;
    const ask = () => {
      for (const [x, z] of p.needed()) {
        if (onItsWay >= 2) break;
        const k = `${x},${z}`;
        if (p.tiles.has(k) || asked.has(k)) continue;
        asked.add(k); onItsWay++;
        send({ type: 'TILE', payload: { x, z } });
      }
    };
    worker.onmessage = ({ data }: MessageEvent<MapReply>) => {
      onItsWay--;
      if (data.error) console.error('[Map]', data.error); else p.tiles.set(`${data.x},${data.z}`, data.tile);
      came = performance.now();
      ask();
      wake.current();
    };
    // A worker that cannot start must not leave the sheet waiting.
    worker.onerror = () => { onItsWay = 0; };

    // --- What was seen since the last look is drawn before one's eyes, in the order it was seen ---
    const news = drawnMap.news.filter((c) => drawnMap.seen.has(c));
    drawnMap.news = [];
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!still) for (const c of news) p.arriving.set(c, 0);
    const long = clamp(900 + news.length * 26, 1500, 6000);
    let begun = 0;

    // --- Frames, only while something moves ---
    let frame = 0, busyUntil = 0, painted = 0;
    const fingers = new Map<number, { x: number; y: number }>();
    const tick = (now: number) => {
      frame = 0;
      const waiting = onItsWay > 0;
      if (p.arriving.size) {
        if (!begun && !waiting && now - came > 120) begun = now + 250;
        if (begun) {
          const t = (now - begun) / long;
          let done = true;
          news.forEach((c, i) => { const share = clamp((t - (i / news.length) * 0.9) / 0.1, 0, 1); p.arriving.set(c, share); if (share < 1) done = false; });
          if (done) { p.arriving.clear(); p.again(); }
        }
      }
      // New tiles are painted in together, a few times a second.
      if (came > painted && (!waiting || now - painted > 700)) { painted = now; p.again(); }
      const more = p.frame(now, now < busyUntil || (fingers.size > 0 && moving));
      if (more || p.arriving.size || waiting || now < busyUntil) wake.current();
    };
    let gone = false, moving = false;
    wake.current = () => { if (!frame && !gone) frame = requestAnimationFrame(tick); };
    ask();
    wake.current();
    void document.fonts?.load('italic 500 20px Alegreya').then(() => { p.sketch = { ...drawnMap.sketch }; wake.current(); });

    // --- Hands: what is held decides what a drag does; two fingers or the other button always move the sheet ---
    const at = (e: { clientX: number; clientY: number }): [number, number] => { const b = el.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    let stroke: { stick: Stick; w: number; line: number[] } | null = null, rubbing = false, rubbed = false, apart = 0;
    const show = () => { p.now = stroke ? { ...stroke } : null; };
    const finish = () => {
      if (stroke) {
        const s = stroke, { zoom } = p.view, line = thin(s.line, 0.45 / zoom);
        stroke = null; p.now = null;
        const kept: Stroke = { stick: s.stick, w: s.w, line };
        drawnMap.draw({ ...drawnMap.sketch, strokes: [...drawnMap.sketch.strokes, kept] });
        drawn();
      }
      rubbing = false;
    };
    const rubAt = (x: number, y: number) => {
      const [sx, sz] = p.toSheet(x, y), to = rub(drawnMap.sketch, sx, sz, 11 / p.view.zoom);
      if (to === drawnMap.sketch) return;
      drawnMap.draw(to, rubbed);
      rubbed = true;
      drawn();
    };
    const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    const middle = () => { const all = [...fingers.values()]; return [all.reduce((s, f) => s + f.x, 0) / all.length, all.reduce((s, f) => s + f.y, 0) / all.length]; };
    const zoomAt = (x: number, y: number, by: number) => {
      const [sx, sz] = p.toSheet(x, y), zoom = clamp(p.view.zoom * by, FURTHEST, CLOSEST);
      p.view = { x: sx - (x - el.clientWidth / 2) / zoom, z: sz - (y - el.clientHeight / 2) / zoom, zoom };
      settle();
    };
    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && fingers.size) return;
      e.preventDefault();
      (document.activeElement as HTMLElement | null)?.blur?.();
      page.current?.focus({ preventScroll: true });
      const [x, y] = at(e);
      try { el.setPointerCapture(e.pointerId); } catch { /* already lifted */ }
      fingers.set(e.pointerId, { x, y });
      if (fingers.size === 2) {
        // A second finger: the first was not meant to draw.
        stroke = null; p.now = null; rubbing = false;
        moving = true; apart = spread();
      } else if (fingers.size === 1) {
        const tool = held.current;
        moving = tool === 'hand' || e.button !== 0;
        if (!moving) {
          const [sx, sz] = p.toSheet(x, y);
          if (tool === 'words') {
            fingers.delete(e.pointerId);
            const px = 19, wide = Math.min(250, el.clientWidth - 24);
            setWriting({ left: clamp(x, wide / 2 + 8, el.clientWidth - wide / 2 - 8), top: y, x: sx, z: sz, size: px / p.view.zoom, px });
          } else if (tool === 'rub') { rubbing = true; rubbed = false; rubAt(x, y); }
          else if (tool !== 'hand') { stroke = { stick: tool, w: 3.1 / p.view.zoom, line: [sx, sz] }; show(); }
        }
      }
      wake.current();
    };
    const move = (e: PointerEvent) => {
      const f = fingers.get(e.pointerId);
      if (!f) return;
      if (moving) {
        const [mx, my] = middle(), [x, y] = at(e);
        f.x = x; f.y = y;
        const [nx, ny] = middle();
        p.view = { ...p.view, x: p.view.x - (nx - mx) / p.view.zoom, z: p.view.z - (ny - my) / p.view.zoom };
        if (fingers.size === 2) { const to = spread(); if (apart > 0) zoomAt(nx, ny, to / apart); apart = to; }
        settle();
      } else {
        for (const one of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) {
          const [x, y] = at(one);
          f.x = x; f.y = y;
          if (rubbing) rubAt(x, y);
          else if (stroke) {
            const [sx, sz] = p.toSheet(x, y), l = stroke.line, n = l.length;
            if (Math.hypot(sx - l[n - 2], sz - l[n - 1]) * p.view.zoom > 1.5) l.push(sx, sz);
          }
        }
        show();
      }
      wake.current();
    };
    const up = (e: PointerEvent) => {
      if (!fingers.delete(e.pointerId)) return;
      if (fingers.size === 0) { if (!moving) finish(); else busyUntil = performance.now() + 60; moving = false; } else { apart = 0; }
      wake.current();
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const [x, y] = at(e), px = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      zoomAt(x, y, Math.exp(-clamp(px, -120, 120) * (e.ctrlKey ? 0.012 : 0.0022)));
      busyUntil = performance.now() + 160;
      ask();
      wake.current();
    };
    const lifted = (e: PointerEvent) => { up(e); ask(); };
    const noMenu = (e: Event) => e.preventDefault();
    const again = new ResizeObserver(() => { if (Math.abs(el.clientWidth - box.width) + Math.abs(el.clientHeight - box.height) < 0.5 && el.width > 1) { wake.current(); return; } fit(); ask(); wake.current(); });
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', lifted);
    el.addEventListener('pointercancel', lifted);
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('contextmenu', noMenu);
    again.observe(el);
    return () => {
      gone = true;
      finish();
      cancelAnimationFrame(frame);
      worker.terminate();
      again.disconnect();
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', lifted);
      el.removeEventListener('pointercancel', lifted);
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('contextmenu', noMenu);
      painter.current = null;
    };
  }, [seed, worldType, drawn]);

  const write = (text: string) => {
    const words = text.trim().slice(0, WORDS_LONG);
    if (writing && words) {
      drawnMap.draw({ ...drawnMap.sketch, words: [...drawnMap.sketch.words, { stick: lastStick.current, x: writing.x, z: writing.z, size: writing.size, text: words }] });
      drawn();
    }
    setWriting(null);
  };

  const how = touch ? 'Drag to move, pinch to look closer. Take a colour to draw; two fingers still move the map.' : 'Drag to move, scroll to look closer. Take a colour to draw; the right button still moves the map.';
  return (
    <div className="absolute inset-0 z-[56] flex items-center justify-center p-2 sm:p-4" style={{ background: 'radial-gradient(ellipse at center, rgba(7,11,10,0.5), rgba(7,11,10,0.86))' }} onClick={close}>
      <div ref={page} role="dialog" aria-modal="true" aria-label="Your map" tabIndex={-1} onClick={(e) => e.stopPropagation()}
        className="grove-map relative h-full max-h-[820px] w-full max-w-[1160px] overflow-hidden text-[#3a2a1b] outline-none">
        <canvas ref={canvas} data-map className="absolute inset-0 h-full w-full select-none" style={{ touchAction: 'none', cursor: hold === 'hand' ? 'grab' : hold === 'words' ? 'text' : 'crosshair' }} />
        <div className="grove-map-edge pointer-events-none absolute inset-0" />

        <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between px-6 pt-4 font-display text-[15px] italic sm:px-9 sm:pt-5">
          <span className="opacity-80">Your map</span>
          <button type="button" className="pointer-events-auto opacity-80 hover:opacity-100" onClick={close}>{touch ? 'close' : 'close (M)'}</button>
        </div>
        <North />

        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-1 px-4 pb-3 sm:pb-4">
          <div className="pointer-events-auto flex flex-wrap items-end justify-center gap-x-1 sm:gap-x-2" role="toolbar" aria-label="What you hold">
            {HOLDS.map(({ hold: h, word, says, look }) => (
              <button key={h} type="button" aria-label={says} aria-pressed={hold === h} data-hold={h} onClick={() => setHold(h)} className="grove-map-hold">
                {look}<span>{word}</span>
              </button>
            ))}
            <button type="button" aria-label="Take back the last stroke" data-hold="undo" disabled={!canUndo} onClick={undo} className="grove-map-hold">
              <Drawing d="M8 6.4 C13 2.6 22.4 3.4 23.6 9.2 C24 13.4 19 15.8 13.6 15 M8 6.4 L8.8 1.8 M8 6.4 L12.8 7.6" /><span>Take back</span>
            </button>
          </div>
          <p className="m-0 text-center font-display text-[13px] italic leading-tight opacity-75">{how}</p>
        </div>

        {writing && (
          // A box of its own for every place, or the words of the last one stand in it again.
          <input key={`${writing.x},${writing.z}`} autoFocus maxLength={WORDS_LONG} aria-label="Words for the map" placeholder="a few words"
            className="absolute w-[250px] -translate-x-1/2 -translate-y-1/2 border-0 bg-transparent text-center font-display italic outline-none placeholder:text-[#3a2a1b]/45"
            style={{ left: writing.left, top: writing.top, fontSize: writing.px, color: STICK_COLOURS[lastStick.current], fontWeight: 500, borderBottom: '1px dashed rgba(58,42,27,0.35)' }}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') write(e.currentTarget.value);
              else if (e.key === 'Escape') { e.preventDefault(); setWriting(null); }
            }}
            onBlur={(e) => write(e.currentTarget.value)} />
        )}
      </div>
    </div>
  );
};

/** North, as one draws it in a corner. */
const North: React.FC = () => (
  <svg viewBox="0 0 60 92" className="pointer-events-none absolute right-6 top-12 h-[78px] w-[51px] opacity-85 sm:right-10 sm:top-14" aria-label="North is up" fill="none" stroke="#38281a" strokeLinecap="round" strokeLinejoin="round">
    <path d="M30.4 88 C29.8 70 30.8 48 30 25.5" strokeWidth="1.7" />
    <path d="M30 23 C27.6 30 24.6 36.6 21 42.4 C24.6 40.6 27.8 39.8 30.4 40 Z" strokeWidth="1.4" fill="#38281a" />
    <path d="M30 23 C32.8 30.4 35.6 36.4 39.6 42 C36.2 40.4 33.2 39.6 30.4 40" strokeWidth="1.4" />
    <path d="M17.4 62.6 C25 61.4 35 62.8 43 61.6 M24.8 82 L30.4 88.4 L36 81.4 M25 76.6 L30.3 82.6 L35.6 76.2" strokeWidth="1.3" />
    <path d="M24.4 17.4 C24.8 12 24.2 7.6 24.6 3.4 C28 8.4 31.4 12.8 35 17 C35.4 12 34.8 7.4 35.4 2.6" strokeWidth="2" />
  </svg>
);
