import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { WizardData } from '@/types/profile'

export interface WizardState {
  step: number
  data: WizardData
  setStep: (step: number) => void
  updateData: (data: Partial<WizardData>) => void
  reset: () => void
}

const initialData: WizardData = {
  firstName: undefined,
  lastName: undefined,
  middleName: undefined,
  addresses: [],
  phones: [],
  emails: [],
}

export const useWizardStore = create<WizardState>()(
  persist(
    (set) => ({
      step: 1,
      data: initialData,
      setStep: (step) => set({ step }),
      updateData: (data) =>
        set((state) => ({
          data: { ...state.data, ...data },
        })),
      reset: () => set({ step: 1, data: initialData }),
    }),
    { name: 'onboarding-wizard' }
  )
)
