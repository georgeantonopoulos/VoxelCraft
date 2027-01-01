import React, { useEffect, useRef } from 'react';
import { glass, shutAt, useGlass } from './spyglass';

/** What the eye sees of the tube: a round window with a soft dark rim, a breath of colour where the crystal bends the light at its edge. */
export const GlassRim: React.FC = () => {
  const up = useGlass((s) => s.up);
  const rim = useRef<HTMLDivElement>(null), dark = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let frame = 0;
    const draw = () => {
      if (rim.current) rim.current.style.opacity = glass.raised > 0.5 ? '1' : '0';
      if (dark.current) dark.current.style.opacity = String(shutAt(glass.raised));
      frame = up || glass.raised > 0 ? requestAnimationFrame(draw) : 0;
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [up]);
  const R = 43; // vmin
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" data-glass={up}>
      <div ref={rim} className="absolute inset-0" style={{ opacity: 0, background: [
        `radial-gradient(circle at 50% 50%, transparent ${R - 9}vmin, rgba(6,5,3,.16) ${R - 4}vmin, rgba(5,4,2,.55) ${R - 0.9}vmin, #050402 ${R}vmin)`,
        `radial-gradient(circle at 50% 50%, transparent ${R - 2.6}vmin, rgba(255,150,70,.13) ${R - 1.8}vmin, rgba(90,150,255,.16) ${R - 0.8}vmin, transparent ${R}vmin)`,
      ].join(',') }} />
      <div ref={dark} className="absolute inset-0" style={{ opacity: 0, background: '#050402' }} />
    </div>
  );
};
