import React, { useEffect, useRef, useState, useCallback } from 'react';
import { useThree } from '@react-three/fiber';
import { ItemStage } from '@ui/grove/ItemStage';
import { Place } from '@ui/grove/Carved';
import { Vector2, Vector3, AdditiveBlending, CanvasTexture } from 'three';

import { useCraftingStore } from '@/state/CraftingStore';
import { useInventoryStore } from '@/state/InventoryStore';
import { useMaterialsStore } from '@/state/MaterialsStore';
import { STICK_SLOTS, slotTurn } from '../CraftingData';
import { FinishedThings, InHand, StumpWood } from '@features/making/StumpWood';
import { layOn, onlyBinds, onTheWood, towards, laidAs, type Laid } from '@features/making/stump';
import { atHand, make } from '@features/making/atHand';
import { amountOf, type Making } from '@features/making/makings';
import { StumpPaper } from './StumpPaper';
import { cameLoose, fibreToBind, netAttachmentDebit, resolveFinish, setAside, type PutBack } from '../craftingTransaction';
import { ItemType } from '@/types';
import { toolDisplayName } from '@/features/interaction/logic/ToolCapabilities';

import { BoundItem, StickMesh, LashingMesh } from '@/features/interaction/components/UniversalTool';

/** Radial glow for empty attachment points (shared by all slots). */
let slotGlowTexture: CanvasTexture | null = null;
const getSlotGlowTexture = (): CanvasTexture => {
  if (slotGlowTexture) return slotGlowTexture;
  const size = 64;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.18, 'rgba(255,255,255,0.75)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.18)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  slotGlowTexture = new CanvasTexture(c);
  return slotGlowTexture;
};

// The "Ghost" Slot
const SlotIndicator = ({ slot, isFilled, onInteract, draggedItem }: any) => {
  const [hovered, setHover] = useState(false);

  // Is the current dragged item allowed in this slot?
  const isCompatible = draggedItem && slot.allowedItems.includes(draggedItem);
  const isIncompatible = draggedItem && !isCompatible;

  // Don't render ghost if slot is filled
  if (isFilled) return null;

  return (
    <group position={slot.position} rotation={slot.rotation}>
      <mesh
        userData={{ slotId: slot.id }}
        onPointerOver={() => setHover(true)}
        onPointerOut={() => setHover(false)}
        onPointerUp={() => isCompatible && onInteract(slot.id, draggedItem)}
      >
        {/* Generous invisible hit area, small visible seed of light. */}
        <sphereGeometry args={[0.1, 12, 12]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      {/* A soft point of light, not a solid bead: an additive glow sprite. */}
      <sprite scale={(hovered || isCompatible ? 0.2 : 0.14) * (hovered ? 1.2 : 1)}>
        <spriteMaterial
          map={getSlotGlowTexture()}
          color={isCompatible ? (hovered ? "#d9eea0" : "#9dbd62") : (isIncompatible ? "#b4745f" : "#a4f2e4")}
          transparent
          opacity={isIncompatible ? 0.35 : 0.95}
          blending={AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </sprite>
    </group>
  );
};

/** Is this place on the screen so close to a glowing point that it was meant? Then it is a miss, not something laid beside the stick. */
type NearAPoint = React.MutableRefObject<(x: number, y: number) => boolean>;

// Internal component to handle native drops via raycasting
const DropManager = ({ near, onDrop, onLay }: { near: NearAPoint;  onDrop: (slotId: string, itemType: Laid) => void; onLay: (thing: Laid) => void }) => {
  const { raycaster, camera, scene, gl } = useThree();
  const draggedItem = useCraftingStore(state => state.draggedItem);

  useEffect(() => {
    const at = new Vector3();
    const points = () => {
      const { left, top, width, height } = gl.domElement.getBoundingClientRect(), all: { id: string; x: number; y: number }[] = [];
      scene.traverse((o) => {
        if (!o.userData.slotId) return;
        o.getWorldPosition(at).project(camera);
        all.push({ id: o.userData.slotId, x: left + (at.x + 1) / 2 * width, y: top + (1 - at.y) / 2 * height });
      });
      return all;
    };
    near.current = (x, y) => points().some((p) => Math.hypot(p.x - x, p.y - y) < gl.domElement.getBoundingClientRect().height * 0.13);
    const w = window as unknown as { __stumpPoints?: typeof points }; // for the checks: where to click
    w.__stumpPoints = points;
    return () => { delete w.__stumpPoints; };
  }, [near, camera, scene, gl]);

  useEffect(() => {
    const handleDrop = (e: DragEvent) => {
      // Let go over the pack again: it stays there.
      if (!draggedItem || (e.target as Element | null)?.closest?.('.grove-rack-row')) return;

      const x = (e.clientX / window.innerWidth) * 2 - 1;
      const y = -(e.clientY / window.innerHeight) * 2 + 1;
      raycaster.setFromCamera(new Vector2(x, y), camera);

      const intersects = raycaster.intersectObjects(scene.children, true);
      const slotHit = intersects.find(hit => hit.object.userData?.slotId);

      if (slotHit) {
        onDrop(slotHit.object.userData.slotId, draggedItem);
      } else if (!near.current(e.clientX, e.clientY)) onLay(draggedItem);
    };

    const handleDragOver = (e: DragEvent) => {
      e.preventDefault(); // Necessary to allow dropping
    };

    window.addEventListener('drop', handleDrop);
    window.addEventListener('dragover', handleDragOver);
    return () => {
      window.removeEventListener('drop', handleDrop);
      window.removeEventListener('dragover', handleDragOver);
    };
  }, [draggedItem, camera, raycaster, scene, onDrop, onLay]);

  return null;
};

/** Kept outside: a new object would be a new view. */
const STAGE: { position: [number, number, number]; fov: number } = { position: [0, 0, 2.5], fov: 45 }, STICK_SHADOW = { y: -0.5, size: 1.6 };

/** A small knock: something is put on the wood. */
const knock = (pitch: number) => window.dispatchEvent(new CustomEvent('vc-audio-play', { detail: { soundId: 'wood_hit', options: { pitch, volume: 0.22 } } }));

/**
 * The stump, where everything is made by hand. Things picked up in the pack or the pouch are bound to the stick's glowing points,
 * or laid on the wood; what lies there together becomes something (`making/stump.ts`), and that is taken up. No list, no buttons.
 */
export const CraftingInterface: React.FC = () => {
  const { isOpen, closeCrafting, attachedItems, attach, detach, draggedItem, baseItem, editingToolId, laid, setLaid, startAfresh, setDraggedItem } = useCraftingStore();
  const hasRope = useInventoryStore((s) => s.ropeCount > 0);
  const fibre = useMaterialsStore((s) => s.fibre), needed = fibreToBind(useCraftingStore((s) => s.initialAttachments), attachedItems), lacksFibre = fibre < needed;
  /** A rope on a bare stick is good for nothing, and the rope is gone for a ladder. */
  const ropeAlone = attachedItems.tail === ItemType.ROPE && Object.keys(attachedItems).length === 1;
  const { removeItem, addItem, addCustomTool, updateCustomTool, removeCustomTool } = useInventoryStore();
  const tied = Object.keys(attachedItems).length > 0, bareStick = !tied && laid.length === 1 && laid[0] === ItemType.STICK, stickShows = tied || bareStick;
  /** A tool of which everything was taken off. */
  const apart = bareStick && !!editingToolId;
  /** When a glowing point last took something: the click that did it also counts as one beside it. */
  const boundAt = useRef(0), near: NearAPoint = useRef(() => false);
  /** The tool that was put back into the pack with something changed, until something is made. */
  const putBack = useRef<PutBack | null>(null);

  // Drawn again whenever anything in the pack changes; the pouch only changes here.
  useInventoryStore((s) => s.inventorySlots);
  const wood = isOpen && !stickShows ? onTheWood(laid, atHand(editingToolId ? [ItemType.STICK] : [])) : { becomes: [], parts: [] };

  /**
   * Leave without changes: return the inventory to its state at open time
   * (attach/detach debit and refund live, see craftingTransaction.ts).
   */
  const cancelCrafting = useCallback(() => {
    const { initialAttachments, attachedItems: current } = useCraftingStore.getState();
    const inventory = useInventoryStore.getState();
    for (const [item, debit] of netAttachmentDebit(initialAttachments, current)) {
      if (debit > 0) inventory.addItem(item, debit);
      else inventory.removeItem(item, -debit);
    }
    const tool = putBack.current;
    if (tool) {
      for (const item of cameLoose(tool)) inventory.removeItem(item, 1);
      if (Object.keys(tool.after).length) inventory.updateCustomTool(tool.id, { attachments: { ...tool.before } });
      else inventory.addCustomTool({ id: tool.id, baseType: tool.base, attachments: { ...tool.before } });
    }
    putBack.current = null;
    closeCrafting();
  }, [closeCrafting]);

  // Keyboard Exit (C / Escape) cancels the session.
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.key.toLowerCase() === 'c' || e.key === 'Escape') cancelCrafting();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, cancelCrafting]);

  /** The tool on the stump goes back into the pack as it is: what was taken off stays off, what was only just tied on comes loose. */
  const putToolBack = () => {
    const { initialAttachments, attachedItems: now } = useCraftingStore.getState(), { kept, loose } = setAside(initialAttachments, now);
    for (const item of loose) addItem(item, 1);
    if (!editingToolId) return;
    putBack.current = { id: editingToolId, base: baseItem ?? ItemType.STICK, before: initialAttachments, after: kept };
    if (Object.keys(kept).length) updateCustomTool(editingToolId, { attachments: kept });
    else { removeCustomTool(editingToolId); addItem(baseItem ?? ItemType.STICK, 1); }
  };

  /** Down on the wood, beside whatever goes with it. */
  const handleLay = (thing: Laid) => {
    if (performance.now() - boundAt.current < 300) return;
    setDraggedItem(null);
    if (thing !== ItemType.STICK && (!towards([laidAs(thing)]).length || (stickShows && onlyBinds(thing)))) {
      window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text: stickShows ? 'That is bound to a glowing point of the stick' : 'Lay a stick on the wood first, then bind it on' } }));
      return;
    }
    if (tied) { putToolBack(); startAfresh([laidAs(thing)]); } else setLaid(layOn(laid, thing));
    knock(thing === ItemType.STICK ? 1 : 0.75);
  };
  const handleTakeBack = (thing: Laid) => { setLaid(laid.filter((l) => l !== thing)); knock(1.3); };

  const handleSlotDrop = (slotId: string, thing: Laid) => {
    const slot = STICK_SLOTS.find((s) => s.id === slotId), itemType = thing as ItemType;
    if (!slot || !slot.allowedItems.includes(itemType)) return;
    boundAt.current = performance.now();
    // Tap-to-attach keeps the item in hand: stop once none are left.
    if (useInventoryStore.getState().getItemCount(itemType) <= 0) { setDraggedItem(null); return; }
    if (itemType === ItemType.STICK && !editingToolId && useInventoryStore.getState().stickCount < 2) {
      window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text: 'That stick is the handle: it takes another one' } }));
      setDraggedItem(null);
      return;
    }
    // If slot is already filled, return previous item to inventory
    if (attachedItems[slotId]) addItem(attachedItems[slotId], 1);
    removeItem(itemType, 1);
    attach(slotId, itemType);
    knock(1.15);
    if (useInventoryStore.getState().getItemCount(itemType) <= 0) setDraggedItem(null);
  };

  const handleDetach = (slotId: string, itemType: ItemType) => {
    addItem(itemType, 1);
    detach(slotId);
  };

  /** The finished thing is taken up. A rope is for making more with: the stump stays, and the rope is bright in the pack. */
  const handleTake = (m: Making) => {
    putToolBack();
    putBack.current = null;
    if (m.gives === ItemType.ROPE) startAfresh([]); else closeCrafting();
    make(m);
  };

  const handleFinish = () => {
    const base = baseItem || ItemType.STICK;
    if (lacksFibre || ropeAlone || !(tied || apart)) return;
    const outcome = resolveFinish(editingToolId, baseItem, attachedItems, useInventoryStore.getState().getItemCount(base));
    if (outcome.kind === 'cancel') { cancelCrafting(); return; }
    putBack.current = null;
    if (outcome.kind === 'update') updateCustomTool(editingToolId!, { attachments: { ...attachedItems } });
    if (outcome.kind === 'create') {
      removeItem(outcome.consumeBase, 1);
      addCustomTool({ id: `tool_${Date.now()}`, baseType: base, attachments: { ...attachedItems } });
    }
    if (outcome.kind === 'dismantle') { removeCustomTool(editingToolId!); addItem(outcome.refundBase, 1); }
    if (needed) useMaterialsStore.getState().spend('fibre', needed);
    closeCrafting();
  };

  if (!isOpen) return null;

  const take = apart ? { ready: true, word: 'Take up all of it, apart' } : !tied ? null
    : ropeAlone ? { ready: false, word: 'A flint at the side of its head makes it a hook' }
    : lacksFibre ? { ready: false, word: `${amountOf('fibre', needed - fibre)} more to bind it` }
    : { ready: true, word: 'Take it up' };

  return (
    <div className="absolute inset-0 z-[55] pointer-events-none">
      <Place where="stump" />

      {/* 3D Scene */}
      <div className="w-full h-full pointer-events-auto">
        {/* Framed so the whole stick sits between the title and the buttons. */}
        <ItemStage camera={STAGE} near={1.2} far={3.2} spin={draggedItem ? false : 0.5} still={!stickShows} shadow={stickShows ? STICK_SHADOW : undefined} onBeside={(e) => { if (draggedItem && !near.current(e.clientX, e.clientY)) handleLay(draggedItem); }}>
          <DropManager near={near} onDrop={handleSlotDrop} onLay={handleLay} />
          <FinishedThings wood={wood} />
          {stickShows && <group position={[0, 0.08, 0]} rotation={[0, 0, -0.6]}>
            {/* Base Item: with nothing in the hand, a click takes a bare stick off the wood. A tool is only taken up by its name: missing one of its parts closed everything. */}
            <group onClick={(e) => { if (e.delta > 4) return; e.stopPropagation(); if (draggedItem || performance.now() - boundAt.current < 300) return; if (bareStick && !apart) handleTakeBack(ItemType.STICK); }}><StickMesh /></group>

            {/* Lashings - rendered before attachments so they appear underneath */}
            {Object.entries(attachedItems).map(([slotId, itemType]) => (
              <LashingMesh
                key={`lashing-${slotId}`}
                slotId={slotId}
                attachmentType={itemType}
              />
            ))}

            {/* Slots & Attachments */}
            {STICK_SLOTS.map(slot => (
              <group key={slot.id}>
                {/* Render Item if attached */}
                {attachedItems[slot.id] && (
                  <group
                    position={slot.position}
                    rotation={slotTurn(slot, attachedItems)}
                    scale={slot.scale ?? 1}
                    onClick={(e) => {
                      if (e.delta > 4) return;
                      e.stopPropagation();
                      if (performance.now() - boundAt.current > 300) handleDetach(slot.id, attachedItems[slot.id]);
                    }}
                    onPointerOver={(e) => {
                      e.stopPropagation();
                      document.body.style.cursor = 'pointer';
                    }}
                    onPointerOut={(e) => {
                      e.stopPropagation();
                      document.body.style.cursor = 'auto';
                    }}
                  >
                    <BoundItem item={attachedItems[slot.id]} />
                  </group>
                )}

                {/* Render Drop-able Hotspot if empty */}
                {(slot.id !== 'tail' || hasRope) && <group position={slot.id === 'tail' ? [0, -0.1, 0.03] : [0, 0, 0]}>
                  <SlotIndicator
                    slot={slot}
                    isFilled={!!attachedItems[slot.id]}
                    onInteract={handleSlotDrop}
                    draggedItem={draggedItem}
                  />
                </group>}
              </group>
            ))}
          </group>}
        </ItemStage>
      </div>

      {!stickShows && <StumpWood wood={wood} onLay={(t) => handleLay(draggedItem ?? t)} onTakeBack={(t) => (draggedItem ? handleLay(draggedItem) : handleTakeBack(t))} onTake={handleTake} />}
      <StumpPaper wood={wood} bareStick={bareStick} />
      <InHand thing={draggedItem} />

      {/* The tool is taken up by its name, as everything here is. */}
      <div className="work-actions stump-foot">
        {take && (
          <button type="button" className="stump-tool" data-testid="take-tool" data-ready={take.ready} disabled={!take.ready} onClick={handleFinish}>
            <span className="stump-name">{apart ? 'Stick' : toolDisplayName({ id: 'preview', baseType: ItemType.STICK, attachments: attachedItems })}</span>
            <span className="stump-word">{take.word}</span>
          </button>
        )}
        <button type="button" onClick={cancelCrafting} className="menu-back">Back to the land</button>
      </div>
    </div>
  );
};
