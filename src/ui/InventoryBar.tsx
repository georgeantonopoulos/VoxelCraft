import { ruleOf } from '@features/building/logic/pieces';
import React, { useEffect, useState } from 'react';

/** Name of the selected item, shown above the hotbar for a moment after switching. */
const SelectedName: React.FC<{ name: string; slot: number }> = ({ name, slot }) => {
    const [visible, setVisible] = useState(false);
    useEffect(() => {
        if (!name) { setVisible(false); return; }
        setVisible(true);
        const id = window.setTimeout(() => setVisible(false), 1800);
        return () => window.clearTimeout(id);
    }, [name, slot]);
    return (
        <div
            className="grove-text-shadow mb-3 h-6 font-display text-[20px] font-medium text-parchment transition-opacity duration-500"
            style={{ opacity: visible ? 1 : 0 }}
        >
            {name}
        </div>
    );
};
/** A passing note above the hotbar (vc-hud-note { text }): copper found, and the like. */
const HudNote: React.FC = () => {
    const [note, setNote] = useState<{ text: string; at: number } | null>(null);
    useEffect(() => {
        const on = (e: Event) => {
            const text = (e as CustomEvent<{ text: string }>).detail?.text;
            if (text !== undefined) setNote(text ? { text, at: performance.now() } : null);
        };
        window.addEventListener('vc-hud-note', on);
        return () => window.removeEventListener('vc-hud-note', on);
    }, []);
    useEffect(() => {
        if (!note) return;
        const id = window.setTimeout(() => setNote(null), noteSeconds(note.text) * 1000);
        return () => window.clearTimeout(id);
    }, [note]);
    return (
        <div className="grove-text-shadow mb-1 min-h-5 max-w-[92vw] text-center font-display text-[19px] leading-tight italic text-[#f0c79c] transition-opacity duration-500" style={{ opacity: note ? 1 : 0 }}>
            {note?.text ?? ''}
        </div>
    );
};
import { toolDisplayName } from '@features/interaction/logic/ToolCapabilities';
import { useBuildModeStore, placeModeOf, pieceName } from '@features/building/buildModeStore';
import { useLogStore } from '@/state/LogStore';
import { useInventoryStore, InventoryItemId } from '@/state/InventoryStore';
import { useCraftingStore } from '@/state/CraftingStore';
import { COUNT_KEYS, getItemMetadata, ITEM_REGISTRY } from '@/features/interaction/logic/ItemRegistry';
import { ItemType } from '@/types';
import { useHudPresence } from '@/state/HudPresenceStore';
import { ItemPicture } from '@/ui/grove/ItemPicture';
import { Pouch } from '@/ui/grove/Pouch';
import { fits, type Laid } from '@features/making/stump';
import { noteSeconds } from '@/ui/hudNote';

export const InventoryBar: React.FC = React.memo(() => {
    const inventorySlots = useInventoryStore(state => state.inventorySlots);
    const selectedSlotIndex = useInventoryStore(state => state.selectedSlotIndex);

    // Drawn again when any count changes, and only then.
    useInventoryStore(state => COUNT_KEYS.map(k => state[k]).join());

    const setDraggedItem = useCraftingStore(state => state.setDraggedItem);
    const isCraftingOpen = useCraftingStore(state => state.isOpen);
    const heldForCrafting = useCraftingStore(state => state.draggedItem);
    const hudAwake = useHudPresence(state => state.awake);
    const paused = useHudPresence(state => !!state.holds.paused) && !isCraftingOpen;

    const getCount = (item: InventoryItemId) => {
        const key = ITEM_REGISTRY[item as ItemType]?.stateKey;
        return key ? useInventoryStore.getState()[key] : 0;
    };

    const handleDragStart = (item: InventoryItemId) => {
        if (!isCraftingOpen || !item) return;

        // Only standard items can be used as attachments for now
        if (Object.values(ItemType).includes(item as ItemType)) {
            setDraggedItem(item as ItemType);
        }
    };

    const laid = useCraftingStore(state => state.laid), attached = useCraftingStore(state => state.attachedItems);
    const handleDragEnd = () => {
        setDraggedItem(null);
    };

    const selectedItem = inventorySlots[selectedSlotIndex];
    const customTools = useInventoryStore(state => state.customTools);
    const carried = useLogStore(state => (state.carriedId ? state.logs[state.carriedId] : null));
    const modes = useBuildModeStore();
    const placeMode = useLogStore(state => (state.carriedId ? placeModeOf(state, modes) : null));
    const loadCount = useLogStore(state => state.carried.length);
    const inHand = carried ? `${pieceName(carried.kind, carried.notches)}${ruleOf(carried.kind).modes.length < 2 ? '' : ` (${placeMode}, R turns)`}` : '';
    const makesBench = placeMode === 'bench' && carried?.kind === 'plank';
    const selectedName = makesBench
        ? 'Boards enough for a workbench. Right click builds it, R keeps them boards'
        : carried
        ? (loadCount > 1
            ? `Carrying ${loadCount} pieces. Right click places the ${inHand}, Q sets the load down`
            : `Carrying a ${inHand}. Right click places it, Q sets it down`)
        : !selectedItem ? ''
        : (typeof selectedItem === 'string' && selectedItem.startsWith('tool_'))
            ? toolDisplayName(customTools[selectedItem])
            : (getItemMetadata(selectedItem)?.name ?? '');

    return (
        <div className={`absolute bottom-5 left-1/2 flex -translate-x-1/2 flex-col items-center transition-all duration-300 ${isCraftingOpen ? 'z-[60] -translate-y-3 scale-110' : 'z-50'}`}>
            <HudNote />
            <SelectedName name={selectedName} slot={selectedSlotIndex} />
            <div className="grove-rack-row pointer-events-auto">
            {!paused && <Pouch awake={hudAwake || isCraftingOpen} />}
            {/* A rack of lashed branches; at rest only what lies in it shows, faintly. */}
            <div className="grove-rack" data-awake={hudAwake || isCraftingOpen} style={{ visibility: paused ? 'hidden' : undefined }}>
            {inventorySlots.map((item, index) => {
                const isSelected = index === selectedSlotIndex;
                const metadata = item ? getItemMetadata(item) : null;
                const isCustom = typeof item === 'string' && item.startsWith('tool_');
                const count = getCount(item);
                const showCount = !isCustom && (metadata?.isStackable ?? false);

                return (
                    <div
                        key={index}
                        draggable={isCraftingOpen && !!item && (count > 0 || isCustom)}
                        onDragStart={() => item && handleDragStart(item)}
                        onDragEnd={handleDragEnd}
                        // Tap/click to select (touch has no number keys or wheel). At the
                        // crafting bench a tap picks the item up instead (tap again to put it
                        // back); then tapping a glowing point on the stick attaches it. Touch
                        // has no drag and drop, and it works with a mouse too.
                        onClick={() => {
                            if (!isCraftingOpen) { useInventoryStore.getState().setSelectedSlotIndex(index); return; }
                            if (item && Object.values(ItemType).includes(item as ItemType) && count > 0) {
                                setDraggedItem(heldForCrafting === item ? null : item as ItemType);
                            }
                        }}
                        data-selected={isCraftingOpen ? heldForCrafting === item && !!item : isSelected}
                        data-empty={!item}
                        data-item={item ?? undefined}
                        data-fits={isCraftingOpen && item ? fits(item as Laid, laid, attached) : undefined}
                        title={metadata?.name}
                        className={`grove-slot
              ${isCraftingOpen && !!item && (count > 0 || isCustom) ? 'cursor-grab active:cursor-grabbing' : ''}
            `}
                    >
                        {item && <ItemPicture item={item} className="grove-slot-item" />}

                        {showCount && count > 1 && <span className="grove-slot-count grove-num">{count}</span>}
                    </div>
                );
            })}
            </div>
            </div>
        </div>
    );
});
