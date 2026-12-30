import React, { useEffect, useMemo, useState, useCallback } from 'react';
import * as THREE from 'three';
import { ItemStage } from '@ui/grove/ItemStage';
import { Paper, Place, Sign } from '@ui/grove/Carved';
import { useCarpentryStore } from '@/state/CarpentryStore';
import { useLogStore, type LogData, type NotchFormation } from '@/state/LogStore';
import { useMaterialsStore } from '@/state/MaterialsStore';
import { useInventoryStore } from '@/state/InventoryStore';
import { getToolCapabilities } from '@features/interaction/logic/ToolCapabilities';
import type { CustomTool } from '@/types';
import { emitImpact } from '@features/interaction/components/ImpactFX';
import { cutsFor, missingFor, applyCut, needsSawFor, type Cut, type CutId, type CarpentryTools, type PieceTemplate } from '../logic/carpentry';
import { workpieceOn } from '../logic/benches';
import { frameOf, lyingQuat } from '../logic/pieceFrame';
import { NestBoxMesh } from '@features/making/NestBoxMesh';
import { MADE, sawnLine } from '@features/making/makings';
import { tellOnce } from '@features/making/atHand';
import { PieceMesh } from './PieceMeshes';
import { pieceName } from '../buildModeStore';
import { isBoard, ruleOf } from '../logic/pieces';

/**
 * The carpentry menu: opens when a log or plank is set on a workbench
 * (BuildPreview sends vc-carpentry-open), or on right click at a bench with
 * a piece on it. Choose a cut, its notches and lengths; the preview shows
 * what comes off the bench. Cutting replaces the workpiece with the new
 * pieces, left lying on the bench to be carried away (Q).
 */

const common = { fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, stroke: '#d8bb8a', strokeWidth: 1.5 };

const CutGlyph: React.FC<{ id: CutId }> = ({ id }) => {
  let body: React.ReactNode;
  switch (id) {
    case 'wall': body = (<g {...common}><path d="M4 12 H28 M4 20 H28" /><path d="M8 12 C8 15,11 15,11 12 M21 20 C21 17,24 17,24 20" /></g>); break;
    case 'post': body = (<g {...common}><path d="M12 28 V8 H20 V28 Z" /><path d="M14 8 V5 H18 V8" /></g>); break;
    case 'tall': body = (<g {...common}><path d="M7 5 V27 M13 5 V27 M19 5 V27 M25 5 V27" /></g>); break;
    case 'short': body = (<g {...common}><path d="M7 7 V15 M13 7 V15 M19 7 V15 M7 18 V26 M13 18 V26 M19 18 V26" /></g>); break;
    case 'roof': body = (<g {...common}><path d="M4 24 L16 8 L28 24" /><path d="M8 24 L17 12" opacity={0.6} /></g>); break;
    case 'gable': body = (<g {...common}><path d="M4 25 V20 L16 7 L28 20 V25 Z" /><path d="M10 25 V14 M16 25 V7 M22 25 V14" opacity={0.6} /></g>); break;
    case 'door': body = (<g {...common}><path d="M9 28 V5 H23 V28" /><path d="M9 11 H14 M9 22 H14" stroke="#c47a45" /><circle cx="20" cy="17" r="1" /></g>); break;
    case 'bed': body = (<g {...common}><path d="M5 27 V8 M27 27 V15 M5 22 H27 M5 17 H27" /><path d="M7 17 C9 13,12 15,14 14 C18 12,22 15,26 15" stroke="#c9b26a" /></g>); break;
    case 'table': body = (<g {...common}><path d="M4 11 H28 V14 H4 Z M7 14 V27 M25 14 V27" /><path d="M7 21 H25" opacity={0.6} /></g>); break;
    case 'stools': body = (<g {...common}><path d="M3 14 H14 C13 18,4 18,3 14 M5 17 L4 26 M12 17 L13 26" /><path d="M18 14 H29 C28 18,19 18,18 14 M20 17 L19 26 M27 17 L28 26" /></g>); break;
    case 'stairs': body = (<g {...common}><path d="M4 27 H10 V21 H16 V15 H22 V9 H28" /><path d="M7 28 L28 12" opacity={0.6} /></g>); break;
    case 'shelf': body = (<g {...common}><path d="M4 12 H28 V15 H4 Z" /><path d="M9 15 V25 L16 15 M23 15 V25 L27 15" opacity={0.7} /></g>); break;
    case 'nestbox': body = (<g {...common}><path d="M9 12 V27 H23 V12 M6 13 L16 6 L26 13" /><circle cx="16" cy="17" r="3" /><path d="M16 23 V22" /></g>); break;
    case 'window': body = (<g {...common}><path d="M7 6 H25 V26 H7 Z M5 26 H27" /><path d="M16 6 V26 M7 16 H25" stroke="#9fc3a4" /></g>); break;
    case 'cut': body = (<g {...common}><path d="M4 16 H28" /><path d="M16 8 V24" strokeDasharray="2 2" /></g>); break;
    case 'apart': body = (<g {...common}><path d="M8 6 V26 M16 6 V26 M24 6 V26" /><path d="M5 16 H27" opacity={0.4} /></g>); break;
  }
  return <svg viewBox="0 0 32 32" className="h-7 w-7 shrink-0" aria-hidden="true">{body}</svg>;
};

const describe = (p: Pick<LogData, 'kind' | 'length' | 'radius' | 'notches'>): string => {
  if (p.kind === 'stairs') return `${pieceName(p.kind)}, made to measure`;
  const size = ruleOf(p.kind).upright ? `${p.length.toFixed(2)} m tall` : `${p.length.toFixed(1)} m`;
  return `${pieceName(p.kind, p.notches)}, ${size}`;
};

/** Pieces laid out for the preview: lying across the view, one above another (a door stands). */
const PreviewPieces: React.FC<{ pieces: PieceTemplate[] }> = ({ pieces }) => {
  const shown = pieces.slice(0, 8);
  const gap = (p: PieceTemplate) => ruleOf(p.kind).furniture?.height ?? p.rise ?? (isBoard(p.kind) ? 0.1 : p.radius * 2 + 0.08);
  // Furniture stands side by side, everything else lies one above another.
  const standing = shown.filter((p) => ruleOf(p.kind).furniture), row = standing.length ? standing[0].length + 0.25 : 0;
  const total = shown.reduce((h, p) => h + (standing.indexOf(p) > 0 ? 0 : gap(p)), 0);
  let y = total / 2;
  // Long pieces are scaled down to fit the frame (a 3 m log is wider than the view).
  const longest = shown.reduce((m, p) => Math.max(m, ruleOf(p.kind).upright ? p.length * 1.3 : p.length), 0);
  const fit = Math.min(1, 2.5 / Math.max(longest, total * 1.4, 0.1));
  return (
    <group rotation={[0.3, 0, 0]} scale={fit}>
      {shown.map((p, i) => {
        const h = gap(p), beside = standing.indexOf(p);
        if (beside <= 0) y -= h;
        if (ruleOf(p.kind).upright) return <group key={i}><PieceMesh piece={p} seed={i + 1} /></group>;
        // Stairs climb away from the viewer, seen a little from the side.
        if (p.rise) return <group key={i} rotation={[0, 0.75, 0]}><group rotation={[-Math.PI / 2, 0, 0]}><PieceMesh piece={p} seed={i + 1} /></group></group>;
        return (
          // Furniture stands; boards lie face up, tilted toward the viewer so their faces show.
          <group key={i} position={[beside < 0 ? 0 : (beside - (standing.length - 1) / 2) * row, y + h / 2, 0]} rotation={[ruleOf(p.kind).furniture ? -1.45 : isBoard(p.kind) ? -1.1 : 0, 0, Math.PI / 2]}>
            <PieceMesh piece={p} seed={i + 1} />
          </group>
        );
      })}
    </group>
  );
};

const ownedTools = (customTools: Record<string, CustomTool>): CarpentryTools => {
  let saw = false, axe = false;
  for (const t of Object.values(customTools)) {
    const c = getToolCapabilities(t);
    saw ||= c.canSaw;
    axe ||= c.canChop;
  }
  return { saw, axe };
};

export const CarpentryInterface: React.FC = () => {
  const benchId = useCarpentryStore((s) => s.benchId);
  const close = useCarpentryStore((s) => s.close);
  const logs = useLogStore((s) => s.logs);
  const copper = useMaterialsStore((s) => s.copper);
  const hinges = useMaterialsStore((s) => s.hinges);
  const glass = useMaterialsStore((s) => s.glass);
  const fibre = useMaterialsStore((s) => s.fibre);
  const piece = benchId ? workpieceOn(benchId, Object.values(logs)) : undefined;
  const cuts = useMemo(() => (piece ? cutsFor(piece) : []), [piece]);
  const [cutId, setCutId] = useState<CutId | null>(null);
  const [formation, setFormation] = useState<NotchFormation>('both');
  const [pieces, setPieces] = useState(1);
  const customTools = useInventoryStore((s) => s.customTools);
  const tools = useMemo(() => ownedTools(customTools), [customTools]);

  // Opened by placing a piece on a bench.
  useEffect(() => {
    const onOpen = (e: Event) => {
      const id = (e as CustomEvent<{ benchId: string }>).detail?.benchId;
      if (!id) return;
      document.exitPointerLock?.();
      useCarpentryStore.getState().open(id);
    };
    window.addEventListener('vc-carpentry-open', onOpen);
    return () => window.removeEventListener('vc-carpentry-open', onOpen);
  }, []);

  // A fresh workpiece starts on its first cut.
  useEffect(() => {
    setCutId(cuts[0]?.id ?? null);
    setFormation('both');
    setPieces(1);
  }, [piece?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Nothing left on the bench (cut, or lifted off): close.
  useEffect(() => { if (benchId && !piece) close(); }, [benchId, piece, close]);

  useEffect(() => {
    if (!benchId) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' || e.key.toLowerCase() === 'c') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [benchId, close]);

  const cut: Cut | undefined = cuts.find((c) => c.id === cutId) ?? cuts[0];
  const opts = { formation: cut?.formations ? formation : undefined, pieces: cut?.lengths ? pieces : undefined };
  // A lengths choice made for another cut may not exist on this one.
  const validPieces = cut?.lengths?.some((l) => Number(l.id) === pieces) ?? true;
  const effOpts = validPieces ? opts : { ...opts, pieces: Number(cut?.lengths?.[0]?.id ?? 1) };
  const missing = cut && piece ? missingFor(cut, piece, tools, { hinges, glass, fibre }, effOpts) : null;
  const result = cut && piece ? applyCut(piece, cut, effOpts) : null;

  const doCut = useCallback(() => {
    if (!cut || !piece || !result || missing || !benchId) return;
    const store = useLogStore.getState();
    const top = store.logs[benchId];
    if (!top) return;
    const f = frameOf(top);
    const along = f.axis.clone().setY(0).normalize();
    const across = f.width.clone().setY(0).normalize();
    const rot = lyingQuat(along);
    const base = new THREE.Vector3(...piece.position);
    const now = Date.now();
    const made: LogData[] = result.pieces.map((t, i) => {
      const row = i % 3, layer = Math.floor(i / 3);
      const p = base.clone()
        .addScaledVector(across, (row - 1) * Math.min(0.2, top.radius * 0.7))
        .addScaledVector(new THREE.Vector3(0, 1, 0), 0.12 + layer * 0.14);
      return {
        ...t,
        id: `pc_${now}_${i}`,
        position: [p.x, p.y, p.z],
        rotation: [rot.x, rot.y, rot.z, rot.w],
        state: 'loose',
      };
    });
    store.removeLog(piece.id);
    if (made.length) store.addLogs(made);
    // Furniture, shelves and stairs go straight into the arms, as much of it as they hold: it would only tumble off the bench.
    for (const m of made) if (ruleOf(m.kind).furniture || ruleOf(m.kind).toArms) store.pickUp(m.id);
    const mats = useMaterialsStore.getState();
    for (const [k, v] of Object.entries(result.materials) as [keyof typeof result.materials, number][]) {
      if (v < 0) mats.spend(k, -v); else if (v > 0) mats.add(k, v);
    }
    if (result.item) {
      useInventoryStore.getState().addItem(result.item, 1);
      tellOnce(`sawn-${result.item}`, sawnLine(result.item)!);
    }
    const sawn = needsSawFor(cut, effOpts);
    window.dispatchEvent(new CustomEvent('vc-audio-woodwork', { detail: { kind: sawn ? 'sawDone' : 'splitDone' } }));
    emitImpact({ position: base.clone().add(new THREE.Vector3(0, 0.1, 0)), direction: new THREE.Vector3(0, 1, 0), kind: 'wood', color: '#d8bb8a', strength: 1.4, floorY: base.y - 0.9 });
    close();
  }, [cut, piece, result, missing, benchId, effOpts, close]);

  const takeBack = () => {
    if (!piece) return;
    if (!useLogStore.getState().pickUp(piece.id)) {
      window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text: 'Your arms are full. Set the load down first' } }));
      return;
    }
    close();
  };

  if (!benchId || !piece || !cut) return null;

  const need = cut.needs;
  const needRow = (label: string, ok: boolean, detail?: string) => (
    <div className="flex items-baseline gap-3 text-[14px]">
      <span className="h-1.5 w-1.5 translate-y-[-1px] rotate-45 rounded-[1px]" style={{ background: ok ? '#9dbd62' : '#b4745f' }} />
      <span className={ok ? 'text-parchment/90' : 'text-[#8c2f1c]'}>{label}</span>
      {detail && <span className="grove-num ml-auto text-lichen/70">{detail}</span>}
    </div>
  );
  const counts = new Map<string, number>();
  for (const p of result?.pieces ?? []) counts.set(describe(p), (counts.get(describe(p)) ?? 0) + 1);

  return (
    <div className="absolute inset-0 z-[55] pointer-events-none">
      <Place where="stump" />

      <div className="absolute inset-0 pointer-events-auto">
        <ItemStage camera={{ position: [0, 0.9, 4.6], fov: 40 }} near={1.6} far={7} spin={0.25} shadow={{ y: -1.1, size: 4 }}>
          {result?.item ? <group scale={5}><NestBoxMesh /></group> : <PreviewPieces pieces={result?.pieces.length ? result.pieces : [piece]} />}
        </ItemStage>
      </div>

      {/* Cuts */}
      <Paper plain className="work-note work-note-tall left-6 w-[340px]">
        <h2>Shape the {pieceName(piece.kind, piece.notches)}</h2>
        <p className="mb-3 mt-1 text-[15px] text-lichen">{describe(piece)}</p>
        <div className="flex flex-col gap-1">
          {cuts.map((c) => {
            const why = missingFor(c, piece, tools, { hinges, glass, fibre }, { formation, pieces: c.lengths ? Number(c.lengths[0]?.id ?? 1) : undefined });
            return (
              <button
                key={c.id}
                onClick={() => setCutId(c.id)}
                data-on={c.id === cut.id}
                className={`grove-choice flex items-center gap-3 rounded-lg px-3 ${cuts.length > 9 ? 'py-1' : 'py-2'} text-left`}
                style={why && c.id !== cut.id ? { opacity: 0.55 } : undefined}
              >
                <CutGlyph id={c.id} />
                <span className="font-display text-[17px] font-semibold leading-tight">{c.title}</span>
              </button>
            );
          })}
        </div>
      </Paper>

      {/* Details */}
      <Paper plain className="work-note work-note-tall right-6 w-[380px]">
        <h2>{cut.title}</h2>
        <p className="mt-1 text-[16px] leading-snug">{cut.blurb}</p>

        {cut.formations && (
          <div className="mt-4">
            <div className="grove-eyebrow mb-1.5">Notches</div>
            <div className="grid grid-cols-3 gap-1.5">
              {cut.formations.map((f) => (
                <button key={f.id} onClick={() => setFormation(f.id)} data-on={formation === f.id} className="grove-choice rounded-lg px-1 py-1.5 text-[14px] font-medium leading-tight">
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        )}
        {cut.lengths && cut.lengths.length > 0 && (
          <div className="mt-3">
            <div className="grove-eyebrow mb-1.5">Lengths</div>
            <div className="flex flex-col gap-1.5">
              {cut.lengths.map((l) => (
                <button key={l.id} onClick={() => setPieces(Number(l.id))} data-on={effOpts.pieces === Number(l.id)} className="grove-choice rounded-lg px-3 py-1.5 text-left text-[15px] font-medium">
                  {l.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="mt-4 border-t border-lichen/15 pt-3">
          <div className="grove-eyebrow mb-1.5">Comes off the bench</div>
          {result?.item && <p className="text-[16px]">1 × {MADE[result.item].name.toLowerCase()}, into your pack</p>}
          {[...counts].map(([label, k]) => <p key={label} className="text-[16px]">{k} × {label}</p>)}
        </div>

        <div className="mt-3 space-y-1.5">
          <div className="grove-eyebrow mb-1">It takes</div>
          {need.axe && needRow('Flint axe', tools.axe)}
          {needsSawFor(cut, effOpts) && needRow('Flint saw', tools.saw)}
          {need.hinges ? needRow('Pair of hinges', hinges >= need.hinges, `${hinges} / ${need.hinges}`) : null}
          {need.glass ? needRow('Glass', glass >= need.glass, `${glass} / ${need.glass}`) : null}
          {need.fibre ? needRow('Handfuls of fibre', fibre >= need.fibre, `${fibre} / ${need.fibre}`) : null}
          {need.minLength ? needRow(`At least ${need.minLength.toFixed(1)} m long`, piece.length >= need.minLength - 1e-6) : null}
          {!need.axe && !needsSawFor(cut, effOpts) && !need.hinges && !need.glass && !need.fibre && needRow('Your hands', true)}
        </div>
        {missing && <p className="mt-3 font-display text-[15px] italic text-[#8c2f1c]">{missing}</p>}
        <p className="mt-3 text-[14px] text-lichen">Pouch: {copper} copper, {hinges} {hinges === 1 ? 'pair' : 'pairs'} of hinges{glass > 0 ? `, ${glass} glass` : ''}{fibre > 0 ? `, ${fibre} fibre` : ''}</p>
      </Paper>

      <div className="work-actions work-actions-between">
        <button type="button" onClick={close} className="menu-back">Leave it on the bench</button>
        <button type="button" onClick={takeBack} className="menu-back">Take it back</button>
        <Sign onClick={doCut} disabled={!!missing}>
          {cut.id === 'apart' ? 'Take apart' : 'Cut'}
        </Sign>
      </div>
    </div>
  );
};
