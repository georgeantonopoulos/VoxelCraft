import React, { useEffect, useRef } from 'react';

/**
 * Small shared pieces of The Grove's visual language: vine rules, realm
 * glyphs and the firefly field used behind menus.
 */

/** Thin horizontal rule with a leaf bud in the middle. */
export const VineRule: React.FC<{ className?: string; width?: number }> = ({ className = '', width = 180 }) => (
  <svg
    className={className}
    width={width}
    height="14"
    viewBox="0 0 180 14"
    fill="none"
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="vr-fade" x1="0" x2="1" y1="0" y2="0">
        <stop offset="0" stopColor="#d7dcb6" stopOpacity="0" />
        <stop offset="0.5" stopColor="#d7dcb6" stopOpacity="0.55" />
        <stop offset="1" stopColor="#d7dcb6" stopOpacity="0" />
      </linearGradient>
    </defs>
    <path d="M0 7 H78 M102 7 H180" stroke="url(#vr-fade)" strokeWidth="1" />
    <path d="M78 7 C82 3, 86 3, 90 7 C86 11, 82 11, 78 7 Z" fill="#9dbd62" fillOpacity="0.85" />
    <path d="M102 7 C98 3, 94 3, 90 7 C94 11, 98 11, 102 7 Z" fill="#9dbd62" fillOpacity="0.55" />
    <circle cx="90" cy="7" r="1.6" fill="#f2cf7c" />
  </svg>
);

interface Firefly {
  x: number; y: number;
  vx: number; vy: number;
  phase: number; speed: number;
  size: number; hue: 'ember' | 'lumina';
  depth: number;
}

/**
 * Drifting, blinking fireflies on a 2D canvas. Cheap (one draw per fly with
 * a pre-rendered glow sprite) and paused when the tab is hidden.
 */
export const FireflyField: React.FC<{ count?: number; className?: string }> = ({ count = 60, className = '' }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    const makeSprite = (inner: string, outer: string) => {
      const s = document.createElement('canvas');
      s.width = s.height = 64;
      const g = s.getContext('2d')!;
      const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.12, inner);
      grad.addColorStop(0.4, outer);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
      return s;
    };
    const sprites = {
      ember: makeSprite('rgba(246, 219, 140, 1)', 'rgba(242, 190, 90, 0.18)'),
      lumina: makeSprite('rgba(180, 246, 234, 1)', 'rgba(110, 220, 210, 0.16)'),
    };

    let w = 0, h = 0;
    const resize = () => {
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.max(1, Math.floor(w));
      canvas.height = Math.max(1, Math.floor(h));
    };
    resize();
    window.addEventListener('resize', resize);

    const flies: Firefly[] = Array.from({ length: count }, () => {
      const depth = 0.35 + Math.random() * 0.65;
      return {
        x: Math.random(), y: 0.25 + Math.random() * 0.75,
        vx: (Math.random() - 0.5) * 0.012, vy: (Math.random() - 0.5) * 0.008,
        phase: Math.random() * Math.PI * 2, speed: 0.4 + Math.random() * 0.9,
        size: (5 + Math.random() * 9) * depth,
        hue: Math.random() < 0.78 ? 'ember' : 'lumina',
        depth,
      };
    });

    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'lighter';
      const t = now / 1000;
      for (const f of flies) {
        if (!reduced) {
          // Wandering drift: smooth random steering plus a slow upward lift.
          f.vx += Math.sin(t * 0.37 * f.speed + f.phase * 3.1) * 0.0009 * dt * 60;
          f.vy += Math.cos(t * 0.29 * f.speed + f.phase * 1.7) * 0.0006 * dt * 60 - 0.00005;
          f.vx *= 0.985; f.vy *= 0.985;
          f.x += f.vx * dt * f.depth;
          f.y += f.vy * dt * f.depth;
          if (f.x < -0.05) f.x = 1.05; else if (f.x > 1.05) f.x = -0.05;
          if (f.y < 0.1) f.y = 1.05; else if (f.y > 1.08) f.y = 0.15;
        }
        // Blink: mostly dim, brief warm pulses.
        const pulse = Math.pow(Math.max(0, Math.sin(t * f.speed * 1.3 + f.phase)), 6);
        const alpha = (0.12 + 0.88 * pulse) * (0.45 + 0.55 * f.depth);
        const size = f.size * (0.8 + 0.5 * pulse) * 2.4;
        ctx.globalAlpha = alpha;
        ctx.drawImage(sprites[f.hue], f.x * w - size / 2, f.y * h - size / 2, size, size);
      }
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(tick);
    };

    const onVisibility = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) { last = performance.now(); raf = requestAnimationFrame(tick); }
    };
    document.addEventListener('visibilitychange', onVisibility);
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [count]);

  return <canvas ref={canvasRef} className={`pointer-events-none absolute inset-0 h-full w-full ${className}`} aria-hidden="true" />;
};
