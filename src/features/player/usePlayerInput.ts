import { useKeyboardControls } from '@react-three/drei';
import { useInputStore } from '@/state/InputStore';
import { useSettingsStore } from '@/state/SettingsStore';
import { useCraftingStore } from '@/state/CraftingStore';
import { isCarpentryOpen } from '@/state/CarpentryStore';
import { isSketchbookOpen } from '@/state/SketchbookStore';
import { isAsleep } from '@features/rest/sleep';
import { isCommandOpen } from '@/state/CommandStore';

const NO_INPUT = { move: { x: 0, z: 0 }, jump: false, shift: false, crouch: false } as const;

export const usePlayerInput = () => {
  const inputMode = useSettingsStore(s => s.inputMode);
  const [, getKeys] = useKeyboardControls();

  return () => {
    // Menus own the keyboard: the player must not walk while crafting, in settings or asleep.
    if (isAsleep() || useCraftingStore.getState().isOpen || isCarpentryOpen() || isSketchbookOpen() || isCommandOpen() || useSettingsStore.getState().isSettingsOpen) {
      return { move: { ...NO_INPUT.move }, jump: false, shift: false, crouch: false };
    }
    if (inputMode === 'touch') {
      const { moveVector, isJumping } = useInputStore.getState();
      // Joystick Y is negative when dragging UP (screen coords).
      // We want Forward (Negative Z) when dragging UP.
      // So Z = Y.
      return {
        move: { x: moveVector.x, z: moveVector.y },
        jump: isJumping,
        shift: false,
        crouch: false
      };
    } else {
      const { forward, backward, left, right, jump, shift, crouch } = getKeys();
      const x = (right ? 1 : 0) - (left ? 1 : 0);
      const z = (backward ? 1 : 0) - (forward ? 1 : 0);
      return {
        move: { x, z },
        jump,
        shift,
        crouch
      };
    }
  };
};
