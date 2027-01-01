import React, { useEffect, useRef } from 'react';
import sign1 from '@assets/ui/sign-1.webp';
import sign2 from '@assets/ui/sign-2.webp';
import sign3 from '@assets/ui/sign-3.webp';
import board from '@assets/ui/board.webp';
import forest from '@assets/ui/forest.webp';
import stump from '@assets/ui/stump.webp';
import paper from '@assets/ui/paper.webp';
import note from '@assets/ui/note.webp';

/**
 * The menus are made of things from the forest: carved boards to press, worn
 * paper to read, and two places to be (a clearing at first light, the top of a
 * stump by candle). The pictures come from scripts/hyperreal/cut_ui.py; words,
 * light and movement are live.
 */

const BOARDS = { 'sign-1': sign1, 'sign-2': sign2, 'sign-3': sign3, board };
/** How large the pictures are (px): a sign keeps its place before its board has come over a slow line, or the words lie on one another. */
const SIZES = { 'sign-1': [502, 102], 'sign-2': [502, 102], 'sign-3': [502, 102], board: [469, 104] } as const;

/** What wood sounds like when a finger knocks on it. */
export const knock = (): void => { window.dispatchEvent(new CustomEvent('vc-audio-gather', { detail: { what: 'stick', fromGround: false } })); };

export const Sign: React.FC<{
  cut?: keyof typeof BOARDS;
  /** A smaller line under the word. */
  note?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'>> = ({ cut = 'board', note, className = '', children, onClick, ...rest }) => (
  <button type="button" {...rest} className={`carved-sign ${className}`} style={{ ['--wood' as string]: `url(${BOARDS[cut]})` }} onClick={(e) => { knock(); onClick?.(e); }}>
    <img src={BOARDS[cut]} alt="" width={SIZES[cut][0]} height={SIZES[cut][1]} draggable={false} />
    <span className="carved-sign-glow" aria-hidden="true" />
    <span className="carved-sign-words">
      <span className="carved-word">{children}</span>
      {note && <span className="carved-note">{note}</span>}
    </span>
  </button>
);

/** Up and down move between the entries of a menu, as in any game. */
export const menuKeys = (e: React.KeyboardEvent<HTMLElement>): void => {
  const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
  if (!step || (e.target as HTMLElement).tagName === 'INPUT') return;
  const entries = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
  if (!entries.length) return;
  e.preventDefault();
  entries[(entries.indexOf(document.activeElement as HTMLButtonElement) + step + entries.length) % entries.length].focus();
};

/** A sheet of handmade paper (`plain`: without the pressed fern); what is on it scrolls inside its torn edges. */
export const Paper: React.FC<{ plain?: boolean; className?: string; children: React.ReactNode } & React.HTMLAttributes<HTMLDivElement>> = ({ plain, className = '', children, ...rest }) => (
  <div {...rest} className={`worn-paper ${className}`} style={{ borderImageSource: `url(${plain ? note : paper})` }}>
    <div className="worn-paper-text">{children}</div>
  </div>
);

/** Lights in the pictures, in percent of them: they move while the picture is still. */
const PLACES = {
  forest: { src: forest, lights: [
    { kind: 'lumina', x: 88.4, y: 57.5, size: 15 },
    { kind: 'shafts', x: 66, y: 36, size: 62 },
  ] },
  stump: { src: stump, lights: [
    { kind: 'candle', x: 8.6, y: 13, size: 58 },
    { kind: 'lumina', x: 94.6, y: 69, size: 16 },
  ] },
} as const;

/** A place that fills the window, leaning a little with the pointer. */
export const Place: React.FC<{ where: keyof typeof PLACES; dim?: boolean }> = ({ where, dim }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0, x = 0, y = 0, tx = 0, ty = 0;
    const move = () => {
      x += (tx - x) * 0.05; y += (ty - y) * 0.05;
      el.style.setProperty('--lean', `${(-x * 1.1).toFixed(3)}%, ${(-y * 0.8).toFixed(3)}%`);
      raf = Math.abs(tx - x) + Math.abs(ty - y) > 0.002 ? requestAnimationFrame(move) : 0;
    };
    const on = (e: PointerEvent) => {
      tx = (e.clientX / window.innerWidth) * 2 - 1; ty = (e.clientY / window.innerHeight) * 2 - 1;
      if (!raf) raf = requestAnimationFrame(move);
    };
    window.addEventListener('pointermove', on);
    return () => { window.removeEventListener('pointermove', on); cancelAnimationFrame(raf); };
  }, []);
  return (
    <div className="menu-place" aria-hidden="true">
      <div ref={ref} className="menu-place-picture">
        <img src={PLACES[where].src} alt="" draggable={false} />
        {PLACES[where].lights.map((l) => (
          <span key={l.kind + l.x} className={`menu-light menu-light-${l.kind}`} style={{ left: `${l.x}%`, top: `${l.y}%`, width: `${l.size}%` }} />
        ))}
      </div>
      <div className="grove-mist absolute inset-0" />
      <div className="menu-place-edge" style={{ opacity: dim ? 1 : 0.55 }} />
    </div>
  );
};
