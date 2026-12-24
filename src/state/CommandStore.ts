import { create } from 'zustand';

/** The command line (key /) and what its commands switch on. Nothing here is saved: a new visit starts plain. */
interface CommandState {
  open: boolean;
  flying: boolean;
}

export const useCommandStore = create<CommandState>(() => ({ open: false, flying: false }));

export const isCommandOpen = (): boolean => useCommandStore.getState().open;

/** Every command: its word, and what it does. Returns what to tell the player. */
const COMMANDS: Record<string, () => string> = {
  fly: () => {
    const flying = !useCommandStore.getState().flying;
    useCommandStore.setState({ flying });
    return flying ? 'Flying. Space rises, Shift sinks. Type /fly again to come down' : 'Back on your feet';
  },
};

/** Runs what was typed (with or without the slash); null for an empty line. */
export const runCommand = (typed: string): string | null => {
  const word = typed.trim().replace(/^\/+/, '').toLowerCase();
  if (!word) return null;
  return Object.hasOwn(COMMANDS, word) ? COMMANDS[word]() : `There is no command "${word}". Try ${Object.keys(COMMANDS).map((c) => `/${c}`).join(', ')}`;
};
