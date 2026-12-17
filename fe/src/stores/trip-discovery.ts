import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { ExploreResultTurn } from '@/features/ai-assistant/types'

interface DiscoveryState {
  scopeKey: string
  turns: ExploreResultTurn[]
  activeId: string | null
  visible: boolean
  selectedId: string | null
  pendingMode: 'search' | 'recommendation' | null
  conversationIds: Partial<Record<'search' | 'recommendation', string>>
  syncScope: (scopeKey: string) => void
  addTurn: (turn: ExploreResultTurn, mode: 'search' | 'recommendation', conversationId: string, needsClarification?: boolean) => void
  openTurn: (id: string) => void
  showItinerary: () => void
  selectPoi: (id: string | null) => void
  reset: () => void
}

const empty = { turns: [] as ExploreResultTurn[], activeId: null, visible: false, selectedId: null, conversationIds: {}, pendingMode: null }

export const useTripDiscoveryStore = create<DiscoveryState>()(persist(set => ({
  scopeKey: '', ...empty,
  syncScope: scopeKey => set(state => state.scopeKey === scopeKey ? state : { scopeKey, ...empty }),
  addTurn: (turn, mode, conversationId, needsClarification = false) => set(state => ({
    turns: [...state.turns, turn].slice(-10), activeId: turn.id, visible: true, selectedId: null,
    conversationIds: conversationId ? { ...state.conversationIds, [mode]: conversationId } : state.conversationIds,
    pendingMode: needsClarification ? mode : null,
  })),
  openTurn: id => set(state => state.turns.some(turn => turn.id === id) ? { activeId: id, visible: true, selectedId: null } : {}),
  showItinerary: () => set({ visible: false, selectedId: null, pendingMode: null }),
  selectPoi: selectedId => set({ selectedId }),
  reset: () => set({ ...empty }),
}), { name: 'smarttravel.trip-discovery', storage: createJSONStorage(() => sessionStorage) }))
