import { create } from 'zustand';

/** Which papers the Keeper is reading: the building sketches (J), the Book of the Grove (B) or the field notes (N). */
export type Paper = 'sketches' | 'verses' | 'notes';

interface SketchbookState {
  open: boolean;
  paper: Paper;
  page: number;
  setOpen: (open: boolean, paper?: Paper) => void;
  setPage: (page: number) => void;
}

export const useSketchbookStore = create<SketchbookState>((set) => ({
  open: false,
  paper: 'sketches',
  page: 0,
  setOpen: (open, paper = 'sketches') => set(open ? { open, paper } : { open }),
  setPage: (page) => set({ page }),
}));

export const isSketchbookOpen = (): boolean => useSketchbookStore.getState().open;
