import { create } from 'zustand'
import { emptyEntries, type ProfileEntries } from '@/lib/profile/entries'

export const WIZARD_STEPS = [
  'Name',
  'Where you live',
  'Addresses',
  'Phone numbers',
  'Email addresses',
  'Review and save',
] as const

export interface WizardState {
  /** 1 to 6: see `WIZARD_STEPS`. */
  step: number
  /** What has been entered so far, exactly as typed. */
  entries: ProfileEntries
  /** True once any step has been filled in: there is something to lose. */
  started: boolean
  setStep: (step: number) => void
  /** Stores one step's entries. */
  update: (entries: Partial<ProfileEntries>) => void
  reset: () => void
}

// In memory only: personal data must never be written to localStorage or
// sessionStorage. A page reload restarts the wizard, and the wizard clears
// this store when it is left.
export const useWizardStore = create<WizardState>()((set) => ({
  step: 1,
  entries: emptyEntries(),
  started: false,
  setStep: (step) => set({ step }),
  update: (entries) => set((state) => ({ entries: { ...state.entries, ...entries }, started: true })),
  reset: () => set({ step: 1, entries: emptyEntries(), started: false }),
}))
