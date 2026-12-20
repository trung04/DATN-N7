import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { ExploreResultTurn } from '@/features/ai-assistant/types'

export const DISCOVERY_PAGE_SIZE = 10

interface DiscoveryState {
  scopeKey: string
  turns: ExploreResultTurn[]
  activeId: string | null
  visible: boolean
  selectedId: string | null
  pendingMode: 'search' | 'recommendation' | null
  conversationIds: Partial<Record<'search' | 'recommendation', string>>
  visibleCounts: Record<string, number>
  showMore: () => void
  syncScope: (scopeKey: string) => void
  addTurn: (turn: ExploreResultTurn, mode: 'search' | 'recommendation', conversationId: string, needsClarification?: boolean) => void
  openTurn: (id: string) => void
  showItinerary: () => void
  selectPoi: (id: string | null) => void
  reset: () => void
}

const empty = { turns: [] as ExploreResultTurn[], activeId: null, visible: false, selectedId: null, conversationIds: {}, pendingMode: null, visibleCounts: {} }

export const useTripDiscoveryStore = create<DiscoveryState>()(persist(set => ({
  scopeKey: '', ...empty,
  syncScope: scopeKey => set(state => state.scopeKey === scopeKey ? state : { scopeKey, ...empty }),
  addTurn: (turn, mode, conversationId, needsClarification = false) => set(state => ({
    turns: [...state.turns, turn].slice(-10), activeId: turn.id, visible: true, selectedId: null,
    visibleCounts: Object.fromEntries([...state.turns, turn].slice(-10).map(item => [item.id, item.id === turn.id ? DISCOVERY_PAGE_SIZE : state.visibleCounts[item.id] ?? DISCOVERY_PAGE_SIZE])),
    conversationIds: conversationId ? { ...state.conversationIds, [mode]: conversationId } : state.conversationIds,
    pendingMode: needsClarification ? mode : null,
  })),
  openTurn: id => set(state => state.turns.some(turn => turn.id === id) ? { activeId: id, visible: true, selectedId: null } : {}),
  showMore: () => set(state => {
    const turn = state.turns.find(item => item.id === state.activeId)
    return turn ? { visibleCounts: { ...state.visibleCounts, [turn.id]: Math.min(turn.pois.length, (state.visibleCounts[turn.id] ?? DISCOVERY_PAGE_SIZE) + DISCOVERY_PAGE_SIZE) } } : {}
  }),
  showItinerary: () => set({ visible: false, selectedId: null, pendingMode: null }),
  selectPoi: selectedId => set({ selectedId }),
  reset: () => set({ ...empty }),
}), { name: 'smarttravel.trip-discovery', storage: createJSONStorage(() => sessionStorage) }))
