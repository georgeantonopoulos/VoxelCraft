import { create } from 'zustand';
import { note } from '@core/log/gameLog';
import { playerState } from '@core/player/PlayerState';
import { useEnvironmentStore } from './EnvironmentStore';
import { inThePack } from './inThePack';
import { useInventoryStore } from './InventoryStore';

/** The command line (key /) and what its commands switch on. Nothing here is saved: a new visit starts plain. */
interface CommandState {
  open: boolean;
  flying: boolean;
}

export const useCommandStore = create<CommandState>(() => ({ open: false, flying: false }));

export const isCommandOpen = (): boolean => useCommandStore.getState().open;

/** Enough to stand in the same place, look the same way and see the same. */
const whereWeAre = (): Record<string, unknown> => {
  const { x, y, z, rotation } = playerState, inv = useInventoryStore.getState(), page = globalThis as { __vcDynamicResolution?: number; __aurora?: { get: () => { hour: number } } }, round = (n: number) => Math.round(n * 100) / 100;
  return {
    at: [x, y, z].map(round), facing: round(rotation), hour: round(page.__aurora?.get().hour ?? -1), under: round(useEnvironmentStore.getState().undergroundBlend),
    hand: inv.inventorySlots[inv.selectedSlotIndex] ?? null,
    sharpness: page.__vcDynamicResolution,
  };
};

/** Every command: its word, and what it does. Returns what to tell the player. */
const COMMANDS: Record<string, (rest: string) => string> = {
  fly: () => {
    const flying = !useCommandStore.getState().flying;
    useCommandStore.setState({ flying });
    return flying ? 'Flying. Space rises, Shift sinks. Type /fly again to come down' : 'Back on your feet';
  },
  bug: (rest) => {
    if (!rest) return 'Say what is wrong after it: /bug the copper will not come out';
    note('bug', { text: rest, ...whereWeAre(), ...inThePack() }, true);
    return 'Written down, with what the game knows about it';
  },
};

/** Runs what was typed (with or without the slash); null for an empty line. */
export const runCommand = (typed: string): string | null => {
  const [first, ...others] = typed.trim().replace(/^\/+/, '').split(/\s+/), word = first.toLowerCase();
  if (!word) return null;
  return Object.hasOwn(COMMANDS, word) ? COMMANDS[word](others.join(' ')) : `There is no command "${word}". Try ${Object.keys(COMMANDS).map((c) => `/${c}`).join(', ')}`;
};
