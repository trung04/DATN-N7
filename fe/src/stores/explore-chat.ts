import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { AssistantMessage, ExploreResultTurn } from '@/features/ai-assistant/types'

interface ExploreChatState {
  ownerKey: string
  chatOpen: boolean
  mapOpen: boolean
  viewMode: 'catalog' | 'ai'
  discoveryMode: 'recommendation' | 'search'
  conversationId?: string
  messages: AssistantMessage[]
  turns: ExploreResultTurn[]
  activeTurnId: string | null
  activePoiId: string | null
  selectedPlannerIds: string[]
  usePreferences: boolean
  exploreTagOverrides: Record<string, boolean>
  syncOwner: (ownerKey: string) => void
  setChatOpen: (open: boolean) => void
  setMapOpen: (open: boolean) => void
  setViewMode: (mode: 'catalog' | 'ai') => void
  setDiscoveryMode: (mode: 'recommendation' | 'search') => void
  setConversationId: (id: string | undefined) => void
  appendMessage: (message: AssistantMessage) => void
  addTurn: (turn: ExploreResultTurn) => void
  setActiveTurnId: (id: string | null) => void
  setActivePoiId: (id: string | null) => void
  setSelectedPlannerIds: (ids: string[]) => void
  togglePlannerId: (id: string) => void
  setUsePreferences: (use: boolean) => void
  setExploreTagOverrides: (
    updater:
      | Record<string, boolean>
      | ((prev: Record<string, boolean>) => Record<string, boolean>),
  ) => void
  resetConversation: () => void
}

const emptyConversation = {
  viewMode: 'catalog' as const,
  conversationId: undefined,
  messages: [] as AssistantMessage[],
  turns: [] as ExploreResultTurn[],
  activeTurnId: null as string | null,
  activePoiId: null as string | null,
  selectedPlannerIds: [] as string[],
}

export const useExploreChatStore = create<ExploreChatState>()(
  persist(
    set => ({
      ownerKey: 'guest',
      chatOpen: false,
      mapOpen: false,
      discoveryMode: 'recommendation',
      ...emptyConversation,
      usePreferences: true,
      exploreTagOverrides: {},
      syncOwner: ownerKey =>
        set(state => {
          if (state.ownerKey === ownerKey) return state
          return {
            ...state,
            ownerKey,
            ...emptyConversation,
            usePreferences: true,
            exploreTagOverrides: {},
          }
        }),
      setChatOpen: chatOpen => set({ chatOpen }),
      setMapOpen: mapOpen => set({ mapOpen }),
      setViewMode: viewMode => set({ viewMode }),
      setDiscoveryMode: discoveryMode => set({ discoveryMode }),
      setConversationId: conversationId => set({ conversationId }),
      appendMessage: message =>
        set(state => ({ messages: [...state.messages, message] })),
      addTurn: turn =>
        set(state => ({
          turns: [...state.turns, turn],
          activeTurnId: turn.id,
          viewMode: 'ai',
          activePoiId: null,
          selectedPlannerIds: [],
        })),
      setActiveTurnId: activeTurnId => set({ activeTurnId }),
      setActivePoiId: activePoiId => set({ activePoiId }),
      setSelectedPlannerIds: selectedPlannerIds => set({ selectedPlannerIds }),
      togglePlannerId: id =>
        set(state => ({
          selectedPlannerIds: state.selectedPlannerIds.includes(id)
            ? state.selectedPlannerIds.filter(item => item !== id)
            : [...state.selectedPlannerIds, id],
        })),
      setUsePreferences: usePreferences => set({ usePreferences }),
      setExploreTagOverrides: updater =>
        set(state => ({
          exploreTagOverrides:
            typeof updater === 'function'
              ? updater(state.exploreTagOverrides)
              : updater,
        })),
      resetConversation: () =>
        set({
          ...emptyConversation,
        }),
    }),
    {
      name: 'smarttravel.explore-chat',
      storage: createJSONStorage(() => sessionStorage),
      partialize: state => ({
        ownerKey: state.ownerKey,
        chatOpen: state.chatOpen,
        mapOpen: state.mapOpen,
        viewMode: state.viewMode,
        discoveryMode: state.discoveryMode,
        conversationId: state.conversationId,
        messages: state.messages.slice(-40),
        turns: state.turns.slice(-10),
        activeTurnId: state.activeTurnId,
        activePoiId: state.activePoiId,
        selectedPlannerIds: state.selectedPlannerIds,
        usePreferences: state.usePreferences,
        exploreTagOverrides: state.exploreTagOverrides,
      }),
    },
  ),
)
