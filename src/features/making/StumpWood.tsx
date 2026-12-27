import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { ItemType } from '@/types';
import type { MaterialId } from '@/state/MaterialsStore';
import { ITEM_REGISTRY } from '@features/interaction/logic/ItemRegistry';
import { UniversalTool } from '@features/interaction/components/UniversalTool';
import { ItemPicture } from '@ui/grove/ItemPicture';
import { POUCH_PICTURES } from '@ui/grove/Pouch';
import { wanting, type Laid, type OnTheWood } from './stump';
import type { Making } from './makings';
import { HingePair } from './HingePair';

/** What lies on the stump, and what comes of it (rules: `stump.ts`). The finished thing is the game's own, in the stage; what it is made of are its pictures. */

export const nameOf = (thing: Laid): string => (thing in ITEM_REGISTRY ? ITEM_REGISTRY[thing as ItemType].name : `${thing[0].toUpperCase()}${thing.slice(1)}`);

export const ThingPicture: React.FC<{ thing: Laid; className?: string }> = ({ thing, className }) =>
  thing in POUCH_PICTURES ? <img src={POUCH_PICTURES[thing as Exclude<MaterialId, 'mined'>]} alt="" draggable={false} className={className} /> : <ItemPicture item={thing} className={className} />;

/** Where the finished things stand in the stage, and how much of it the window's height shows (camera 2.5 off, 45 degrees). */
const APART = 0.46, UP = 0.3, TALL = 5 * Math.tan(Math.PI / 8);
/** So many to choose from that they need the whole wood: each says itself what it is for, and the paper beside them is away. */
export const tellsItself = (wood: OnTheWood): boolean => wood.becomes.length > 2;
const across = (i: number, n: number): number => (i - (n - 1) / 2) * 2 * APART;

const box = new THREE.Box3(), size = new THREE.Vector3(), mid = new THREE.Vector3();
/** A thing as thin as a rod is a hair on the dark wood: it lies aslant, longer and stouter than it is. */
const LEAN = 0.35, THIN = { from: 6, stout: 2.4, aslant: -0.85, long: 1.35 };
/** Any thing, large or small, comes together to the same size and turns slowly. */
const Finished: React.FC<{ item: Laid; x: number }> = ({ item, x }) => {
  const slant = useRef<THREE.Group>(null), place = useRef<THREE.Group>(null), thing = useRef<THREE.Group>(null), age = useRef(0), fit = useRef(0);
  useFrame((_, dt) => {
    const p = place.current, t = thing.current, lean = slant.current;
    if (!p || !t || !lean) return;
    if (!fit.current) {
      p.scale.setScalar(1);
      p.rotation.y = 0;
      // Upright first: leaning towards the eye, nothing long is thin.
      lean.rotation.x = 0;
      p.updateWorldMatrix(true, true);
      box.setFromObject(t, true).getSize(size);
      const thin = size.y > THIN.from * Math.max(size.x, size.z);
      lean.rotation.x = LEAN;
      p.updateWorldMatrix(true, true);
      box.setFromObject(t, true);
      if (box.isEmpty()) return;
      box.getSize(size);
      box.getCenter(mid);
      fit.current = 0.68 / Math.max(size.x, size.y, size.z);
      t.position.copy(p.worldToLocal(mid)).negate();
      if (thin) {
        fit.current *= THIN.long;
        lean.rotation.z = THIN.aslant;
        t.scale.set(THIN.stout, 1, THIN.stout);
        t.position.x *= THIN.stout;
        t.position.z *= THIN.stout;
      }
    }
    age.current += Math.min(dt, 0.05);
    const k = Math.min(1, age.current / 0.55), out = 1 - (1 - k) ** 3;
    p.scale.setScalar(Math.max(1e-3, fit.current * out));
    p.rotation.y = -0.5 - (1 - out) * 2.2 + age.current * 0.35;
  });
  return (
    <group position={[x, UP, 0]}><group ref={slant} rotation={[LEAN, 0, 0]}><group ref={place} scale={1e-3}><group ref={thing}>
      {item === 'hinges' ? <HingePair /> : <UniversalTool item={item as ItemType} isThumbnail />}
    </group></group></group></group>
  );
};

export const FinishedThings: React.FC<{ wood: OnTheWood }> = ({ wood }) => (
  <>{wood.becomes.map((b, i) => b.ready && <Finished key={b.making.gives} item={b.making.gives} x={across(i, wood.becomes.length)} />)}</>
);

const Pile: React.FC<{ part: OnTheWood['parts'][number]; onPress: () => void }> = ({ part, onPress }) => {
  const there = part.laid ? Math.min(part.n, part.have) : 0, short = wanting(part), name = nameOf(part.thing);
  return (
    <button type="button" className="stump-pile" data-part={part.thing} data-laid={part.laid} data-short={!!short} onClick={onPress}
      title={part.laid ? `Take the ${name.toLowerCase()} back` : part.have > 0 ? `Lay down ${name.toLowerCase()}` : undefined}>
      <span className="stump-pile-things">
        {Array.from({ length: part.n }, (_, i) => (
          <span key={i} className="stump-thing" data-there={i < there} style={{ rotate: `${((i * 47) % 23) - 11}deg`, translate: `0 ${((i * 31) % 9) - 4}px`, animationDelay: `${i * 45}ms` }}>
            <ThingPicture thing={part.thing} />
          </span>
        ))}
      </span>
      <span className="stump-word">{short && part.laid ? short : name}</span>
    </button>
  );
};

/** The layer over the stage: piles, faint shapes, and the names to take things up by. */
export const StumpWood: React.FC<{ wood: OnTheWood; onLay: (t: Laid) => void; onTakeBack: (t: Laid) => void; onTake: (m: Making) => void }> = ({ wood, onLay, onTakeBack, onTake }) => {
  const many = tellsItself(wood);
  return <div className="stump-wood" data-testid="stump-wood">
    {wood.becomes.map((b, i) => (
      <button key={b.making.gives} type="button" className="stump-made" data-made={b.making.gives} data-ready={b.ready} disabled={!b.ready} onClick={() => onTake(b.making)}
        style={{ left: `calc(50% + ${(across(i, wood.becomes.length) / TALL) * 100}vh)`, top: `${50 - (UP / TALL) * 100}%` }}>
        <span className="stump-made-place">{!b.ready && <ThingPicture thing={b.making.gives} />}</span>
        <span className="stump-name">{nameOf(b.making.gives)}</span>
        <span className="stump-word" data-does={many}>{!b.ready ? b.lacks.join(', ') : many ? b.making.does : 'Take it up'}</span>
      </button>
    ))}
    <div className="stump-parts" data-alone={!wood.becomes.length} data-ready={wood.becomes.some((b) => b.ready)}>
      {wood.parts.map((p) => <Pile key={p.thing} part={p} onPress={() => { if (p.laid) onTakeBack(p.thing); else if (p.have > 0) onLay(p.thing); }} />)}
    </div>
  </div>;
};

/** What was picked up goes with the pointer until it is laid down. */
export const InHand: React.FC<{ thing: Laid | null }> = ({ thing }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!thing) return;
    const go = (e: PointerEvent) => {
      const el = ref.current;
      if (!el) return;
      el.style.opacity = e.pointerType === 'mouse' ? '1' : '0';
      el.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
    };
    window.addEventListener('pointermove', go);
    return () => window.removeEventListener('pointermove', go);
  }, [thing]);
  // Over everything, the pack it comes from too.
  return thing ? createPortal(<div ref={ref} className="stump-in-hand" style={{ opacity: 0 }}><ThingPicture thing={thing} /></div>, document.body) : null;
};
