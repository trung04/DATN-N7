import { create } from 'zustand'

interface NavDrawerState {
  open: boolean
  setOpen: (open: boolean) => void
  toggle: () => void
}

export const useNavDrawerStore = create<NavDrawerState>(set => ({
  open: false,
  setOpen: open => set({ open }),
  toggle: () => set(state => ({ open: !state.open })),
}))
