import { create } from 'zustand';

/** The freshers' first-week checklist in the Campus Guide: which steps you've ticked off. */
type GuideState = {
  done: Record<string, boolean>;
  toggle: (step: string) => void;
};

export const useGuideChecklist = create<GuideState>((set) => ({
  done: {},
  toggle: (step) => set((s) => ({ done: { ...s.done, [step]: !s.done[step] } })),
}));
