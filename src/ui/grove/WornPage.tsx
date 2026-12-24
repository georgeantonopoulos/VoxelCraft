import React, { useEffect, useRef } from 'react';

const PAPER_NOISE = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='220' height='220'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0.35 0 0 0 0 0.25 0 0 0 0 0.12 0 0 0 0.22 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")`;

/** One old sheet of paper over the darkened world: the sketches and the Book of the Grove. */
export const WornPage: React.FC<{ label: string; onClose: () => void; children: React.ReactNode }> = ({ label, onClose, children }) => {
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => { page.current?.focus({ preventScroll: true }); }, []);
  return (
  <div className="absolute inset-0 z-[56] flex items-center justify-center p-4" style={{ background: 'radial-gradient(ellipse at center, rgba(7,11,10,0.55), rgba(7,11,10,0.88))' }}
    onClick={onClose}>
    <div ref={page} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}
      className="relative max-h-full w-full max-w-[640px] overflow-y-auto overflow-x-hidden rounded-[3px] outline-none px-7 pb-6 pt-5 text-[#3a2a1b] sm:px-10"
      style={{
        transform: 'rotate(-0.6deg)',
        background: `${PAPER_NOISE}, radial-gradient(circle at 82% 18%, rgba(120,80,40,0.18) 0 7%, transparent 7.5% 100%), radial-gradient(circle at 12% 88%, rgba(110,70,35,0.12) 0 11%, transparent 12%), radial-gradient(ellipse at center, #efe4c8 0%, #e3d3ad 70%, #c9b385 100%)`,
        boxShadow: 'inset 0 0 60px rgba(90,60,30,0.45), inset 0 0 6px rgba(60,40,20,0.5), 0 18px 60px rgba(0,0,0,0.6)',
        clipPath: 'polygon(0% 1%, 3% 0%, 18% 0.6%, 40% 0%, 63% 0.8%, 86% 0%, 100% 1.2%, 99.4% 22%, 100% 48%, 99.3% 77%, 100% 99%, 81% 100%, 57% 99.3%, 30% 100%, 8% 99.4%, 0% 100%, 0.6% 70%, 0% 41%, 0.7% 17%)',
      }}
      onClick={(e) => e.stopPropagation()}
    >
      {/* The old fold across the middle. */}
      <div className="pointer-events-none absolute inset-x-0 top-1/2 h-px" style={{ background: 'linear-gradient(90deg, transparent, rgba(80,55,30,0.35), rgba(255,250,235,0.4), rgba(80,55,30,0.3), transparent)' }} />
      {children}
    </div>
  </div>
  );
};
