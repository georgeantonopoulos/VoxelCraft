import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { useThree } from '@react-three/fiber';
import { ItemStage } from '@ui/grove/ItemStage';
import { Paper, Place, Sign } from '@ui/grove/Carved';
import { Vector2, AdditiveBlending, CanvasTexture } from 'three';

import { useCraftingStore } from '@/state/CraftingStore';
import { useInventoryStore } from '@/state/InventoryStore';
import { STICK_SLOTS, slotTurn } from '../CraftingData';
import { useMaterialsStore } from '@/state/MaterialsStore';
import { isHook, ROPE } from '@features/rope/rope';
import { netAttachmentDebit, resolveFinish } from '../craftingTransaction';
import { ItemType, CustomTool } from '@/types';
import { getToolCapabilities, toolDisplayName } from '@/features/interaction/logic/ToolCapabilities';

import { StickMesh, StoneMesh, ShardMesh, FloraMesh, LashingMesh, RopeCoilMesh } from '@/features/interaction/components/UniversalTool';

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

/**
 * ToolStatsPanel - Shows preview of tool capabilities before crafting is complete.
 * Helps players understand what they're building.
 */
const ToolStatsPanel: React.FC<{ attachedItems: Record<string, ItemType> }> = ({ attachedItems }) => {
  // Create a mock tool to compute capabilities
  const previewTool: CustomTool = useMemo(() => ({
    id: 'preview',
    baseType: ItemType.STICK,
    attachments: attachedItems
  }), [attachedItems]);

  const caps = useMemo(() => getToolCapabilities(previewTool), [previewTool]);
  const attachmentCount = Object.keys(attachedItems).length;

  // What this would be called if bound now.
  const formName = useMemo(() => toolDisplayName(previewTool), [previewTool]);

  const statRow = (label: string, value: string, color: string) => (
    <div className="flex items-baseline gap-3">
      <span className="h-2 w-2 translate-y-[-1px] rounded-[0_70%]" style={{ background: color }} />
      <span className="text-parchment/90">{label}</span>
      <span className="grove-num ml-auto text-lichen/75">{value}</span>
    </div>
  );

  const ropeInHand = useCraftingStore((s) => s.draggedItem === ItemType.ROPE);
  const hook = isHook(previewTool), roped = attachedItems.tail === ItemType.ROPE;

  return (
    <Paper plain className="work-note left-6 w-[300px]">
      {attachmentCount === 0 ? (
        <>
          <h2>Shape a tool</h2>
          <p className="mt-2 text-[16.5px] leading-snug">{ropeInHand ? 'Tie the rope to the foot of the stick, then bind a flint to the side of its head.' : 'Pick up a stone, a shard or a plant below, then a glowing point of the stick to bind it there.'}</p>
        </>
      ) : (
        <>
          <div className="mb-3 border-b border-lichen/15 pb-3">
            <h2>{formName}</h2>
          </div>

          <div className="space-y-1.5 text-[16px]">
            {hook && statRow('Climbing', `${ROPE.length} m of rope`, '#7d5f2e')}
            {caps.canDig && statRow('Mining', caps.digPower.toFixed(1), '#f2cf7c')}
            {caps.canChop && statRow('Chopping', caps.woodDamage.toFixed(1), '#9dbd62')}
            {caps.canSmash && statRow('Smashing', caps.shatterForce.toFixed(1), '#f0b3a3')}
            {caps.canSaw && statRow('Sawing', 'felled trees', '#d9b98a')}
            {caps.isLuminaTool && statRow('Lumina', `×${caps.luminaCount}`, '#a4f2e4')}
            {caps.isLuminaTool && (
              <p className="pl-4 font-display text-[15px] italic text-lumina">In a cave, tap three times to follow the light out.</p>
            )}
            {!hook && !caps.canDig && !caps.canChop && !caps.canSmash && !caps.canSaw && (
              <>
                {statRow('Against wood', caps.woodDamage.toFixed(1), 'rgba(215,220,182,0.5)')}
                {statRow('Against stone', caps.stoneDamage.toFixed(1), 'rgba(215,220,182,0.5)')}
              </>
            )}
          </div>

          {roped && !hook ? (
            <p className="mt-3 font-display text-[15px] italic text-lichen">Bind a flint to the side of its head and it hooks onto ledges.</p>
          ) : !hook && !caps.canDig && !caps.canChop && attachmentCount < 2 && (
            <p className="mt-3 font-display text-[15px] italic text-lichen">More shards will give it purpose.</p>
          )}
          <p className="mt-3 text-[14px] text-lichen">Click a bound part to take it off.</p>
        </>
      )}
      <RopeMaking hasRope={roped} />
    </Paper>
  );
};


/** Fibre cut from long grass and bark, and the rope it makes. */
const RopeMaking: React.FC<{ hasRope: boolean }> = ({ hasRope }) => {
  const fibre = useMaterialsStore((s) => s.fibre);
  if (fibre === 0) return null;
  const enough = fibre >= ROPE.fibre;
  const twist = () => {
    if (!useMaterialsStore.getState().spend('fibre', ROPE.fibre)) return;
    useInventoryStore.getState().addItem(ItemType.ROPE, 1);
    window.dispatchEvent(new CustomEvent('vc-audio-woodwork', { detail: { kind: 'rope', loudness: 1 } }));
    // In hand at once: the foot of the stick glows for it.
    if (!hasRope) useCraftingStore.getState().setDraggedItem(ItemType.ROPE);
  };
  return (
    <div className="mt-3 border-t border-lichen/15 pt-3 text-[16px]">
      <div className="flex items-baseline gap-3">
        <span className="h-2 w-2 translate-y-[-1px] rounded-[0_70%]" style={{ background: '#7d5f2e' }} />
        <span className="text-parchment/90">Fibre</span>
        <span className="grove-num ml-auto text-lichen/75">{enough ? fibre : `${fibre} of ${ROPE.fibre}`}</span>
      </div>
      {enough
        ? <Sign className="work-note-sign" onClick={twist}>Twist a rope</Sign>
        : <p className="mt-1 text-[14px] text-lichen">Cut long grass or bark with a flint for more.</p>}
    </div>
  );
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

// Internal component to handle native drops via raycasting
const DropManager = ({ onDrop }: { onDrop: (slotId: string, itemType: ItemType) => void }) => {
  const { raycaster, camera, scene } = useThree();
  const draggedItem = useCraftingStore(state => state.draggedItem);

  useEffect(() => {
    const handleDrop = (e: DragEvent) => {
      if (!draggedItem) return;

      const x = (e.clientX / window.innerWidth) * 2 - 1;
      const y = -(e.clientY / window.innerHeight) * 2 + 1;
      raycaster.setFromCamera(new Vector2(x, y), camera);

      const intersects = raycaster.intersectObjects(scene.children, true);
      const slotHit = intersects.find(hit => hit.object.userData?.slotId);

      if (slotHit) {
        onDrop(slotHit.object.userData.slotId, draggedItem);
      }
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
  }, [draggedItem, camera, raycaster, scene, onDrop]);

  return null;
};

export const CraftingInterface: React.FC = () => {
  const { isOpen, closeCrafting, attachedItems, attach, detach, draggedItem, baseItem, editingToolId } = useCraftingStore();
  const hasRope = useInventoryStore((s) => s.ropeCount > 0);
  const { removeItem, addItem, addCustomTool, updateCustomTool, removeCustomTool } = useInventoryStore();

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
    closeCrafting();
  }, [closeCrafting]);

  // Keyboard Exit (C / Escape) cancels the session.
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.key.toLowerCase() === 'c' || e.key === 'Escape') {
        cancelCrafting();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, cancelCrafting]);

  // Interaction Logic
  const handleSlotDrop = (slotId: string, itemType: ItemType) => {
    const slot = STICK_SLOTS.find(s => s.id === slotId);
    if (!slot || !slot.allowedItems.includes(itemType)) return;
    // Tap-to-attach keeps the item in hand: stop once none are left.
    if (useInventoryStore.getState().getItemCount(itemType) <= 0) { useCraftingStore.getState().setDraggedItem(null); return; }

    // If slot is already filled, return previous item to inventory
    if (attachedItems[slotId]) {
      addItem(attachedItems[slotId], 1);
    }

    removeItem(itemType, 1);
    attach(slotId, itemType);
    if (useInventoryStore.getState().getItemCount(itemType) <= 0) useCraftingStore.getState().setDraggedItem(null);
  };

  const handleDetach = (slotId: string, itemType: ItemType) => {
    addItem(itemType, 1);
    detach(slotId);
  };

  const handleFinish = () => {
    const base = baseItem || ItemType.STICK;
    const outcome = resolveFinish(editingToolId, baseItem, attachedItems, useInventoryStore.getState().getItemCount(base));
    switch (outcome.kind) {
      case 'cancel':
        cancelCrafting();
        return;
      case 'update':
        updateCustomTool(editingToolId!, { attachments: { ...attachedItems } });
        break;
      case 'dismantle':
        // Every attachment was detached (and refunded); the base returns too.
        removeCustomTool(editingToolId!);
        addItem(outcome.refundBase, 1);
        break;
      case 'create':
        removeItem(outcome.consumeBase, 1);
        addCustomTool({
          id: `tool_${Date.now()}`,
          baseType: base,
          attachments: { ...attachedItems }
        });
        break;
    }
    closeCrafting();
  };

  if (!isOpen) return null;

  return (
    <div className="absolute inset-0 z-[55] pointer-events-none">
      <Place where="stump" />

      {/* 3D Scene */}
      <div className="w-full h-full pointer-events-auto">
        {/* Framed so the whole stick sits between the title and the buttons. */}
        <ItemStage camera={{ position: [0, 0, 2.5], fov: 45 }} near={1.2} far={3.2} spin={draggedItem ? false : 0.5} shadow={{ y: -0.5, size: 1.6 }}>
          <DropManager onDrop={handleSlotDrop} />
          <group position={[0, 0.08, 0]} rotation={[0, 0, -0.6]}>
            {/* Base Item */}
            <StickMesh />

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
                      e.stopPropagation();
                      handleDetach(slot.id, attachedItems[slot.id]);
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
                    {attachedItems[slot.id] === ItemType.SHARD && <ShardMesh scale={1.2} />}
                    {attachedItems[slot.id] === ItemType.STONE && <StoneMesh scale={0.5} />}
                    {attachedItems[slot.id] === ItemType.STICK && <StickMesh scale={0.4} height={0.5} />}
                    {attachedItems[slot.id] === ItemType.FLORA && <FloraMesh scale={0.4} />}
                    {attachedItems[slot.id] === ItemType.ROPE && <group position={[0, 0, 0.045]}><RopeCoilMesh /></group>}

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
          </group>
        </ItemStage>
      </div>

      <ToolStatsPanel attachedItems={attachedItems} />

      {/* Action Buttons (above the hotbar, which stays usable for dragging) */}
      <div className="work-actions work-actions-beside">
        <Sign
          onClick={handleFinish}
          disabled={!editingToolId && Object.keys(attachedItems).length === 0}
        >
          {editingToolId && Object.keys(attachedItems).length === 0 ? 'Take it apart' : 'Bind the tool'}
        </Sign>
        <button type="button" onClick={cancelCrafting} className="menu-back">Set aside</button>
      </div>
    </div>
  );
};
