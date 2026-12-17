import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { useTripDiscoveryStore } from './trip-discovery'
import type { AssistantMessage } from '@/features/ai-assistant/types'
import { mergeAiPreviewIntoDraft } from '@/features/trips/draft-merge'
import { buildAiRoutingSummary } from '@/features/trips/routing-summary'
import { uid } from '@/lib/utils'
import type {
  Itinerary,
  ItineraryRoutingSummary,
  MapRouteDisplayScope,
  PlannerResult,
  RoutingProfile,
  Stopover,
  TravelActivity,
} from '@/types/domain'

export interface TripDraftState {
  ownerKey: string
  draftKey: string | null
  mode: 'new' | 'existing'
  trip: Itinerary | null
  stops: Stopover[]
  activities: TravelActivity[]
  dirty: boolean
  dirtySinceAi: boolean
  expectedUpdatedAt?: string
  aiDraftId?: string
  aiDraftVersion?: number
  totalDistanceKm: number | null
  routingSummary: ItineraryRoutingSummary | null
  routingProfile: RoutingProfile
  routeDisplayScope: MapRouteDisplayScope
  conversationId?: string
  messages: AssistantMessage[]
  chatOpen: boolean
  explanation: string
  warnings: string[]
  plannerInterests: string[]

  syncOwner: (ownerKey: string) => void
  initFromAiPreview: (
    ownerKey: string,
    preview: PlannerResult,
    meta: {
      conversationId?: string
      userPrompt?: string
      assistantMessage: string
      degraded?: boolean
      interests?: string[]
    },
  ) => void
  initFromManualForm: (
    ownerKey: string,
    trip: Itinerary,
    initialStop?: Stopover,
  ) => void
  initBlankAiDraft: (ownerKey: string) => void
  loadSavedTrip: (
    ownerKey: string,
    trip: Itinerary,
    stops: Stopover[],
    activities: TravelActivity[],
    force?: boolean,
  ) => void
  setChatOpen: (open: boolean) => void
  setRoutingSummary: (summary: ItineraryRoutingSummary | null, markDirty?: boolean) => void
  setRoutingProfile: (profile: RoutingProfile) => void
  setRouteDisplayScope: (scope: MapRouteDisplayScope) => void
  updateTripMeta: (patch: Partial<Itinerary>) => void
  upsertStop: (stop: Stopover) => Stopover
  deleteStop: (stopId: string) => void
  upsertActivity: (activity: TravelActivity) => TravelActivity
  deleteActivity: (activityId: string) => void
  appendMessage: (message: AssistantMessage) => void
  setConversationId: (id: string | undefined) => void
  applyAiPreview: (
    preview: PlannerResult,
  ) => { droppedCustomStopsCount: number; updatedDay: number | null }
  resetChatSession: () => void
  markSaved: (savedTrip: Itinerary) => void
  clearDraft: () => void
}

const emptyDraft = {
  draftKey: null as string | null,
  mode: 'new' as const,
  trip: null as Itinerary | null,
  stops: [] as Stopover[],
  activities: [] as TravelActivity[],
  dirty: false,
  dirtySinceAi: false,
  expectedUpdatedAt: undefined as string | undefined,
  aiDraftId: undefined as string | undefined,
  aiDraftVersion: undefined as number | undefined,
  totalDistanceKm: null as number | null,
  routingSummary: null as ItineraryRoutingSummary | null,
  routingProfile: 'driving' as RoutingProfile,
  routeDisplayScope: 'active_day' as MapRouteDisplayScope,
  conversationId: undefined as string | undefined,
  messages: [] as AssistantMessage[],
  chatOpen: false,
  explanation: '',
  warnings: [] as string[],
  plannerInterests: [] as string[],
}

export const useTripDraftStore = create<TripDraftState>()(
  persist(
    (set, get) => ({
      ownerKey: 'guest',
      ...emptyDraft,

      syncOwner: ownerKey =>
        set(state => {
          if (state.ownerKey === ownerKey) return state
          return { ownerKey, ...emptyDraft }
        }),

      initFromAiPreview: (ownerKey, preview, meta) => {
        useTripDiscoveryStore.getState().reset()
        const draftTrip: Itinerary = {
          ...preview.trip,
          id: '',
          source: 'demo-planner',
          status: 'DRAFT',
        }
        const stops = preview.stops.map((stop, index) => ({
          ...stop,
          tripId: 'draft',
          order: index + 1,
        }))
        const activities: TravelActivity[] = preview.activities.map((act, index) => ({
          ...act,
          order: act.order ?? index + 1,
          cost: act.cost ?? 0,
        }))
        const initialMessages: AssistantMessage[] = []
        if (meta.userPrompt?.trim()) {
          initialMessages.push({
            id: uid('msg'),
            role: 'user',
            text: meta.userPrompt.trim(),
            createdAt: Date.now() - 1,
          })
        }
        initialMessages.push({
          id: uid('msg'),
          role: 'assistant',
          text: meta.assistantMessage,
          createdAt: Date.now(),
          degraded: meta.degraded,
        })
        set({
          ownerKey,
          draftKey: 'new',
          mode: 'new',
          trip: draftTrip,
          stops,
          activities,
          dirty: true,
          dirtySinceAi: false,
          expectedUpdatedAt: undefined,
          aiDraftId: preview.draftId ?? preview.trip.id,
          aiDraftVersion: preview.draftVersion ?? 1,
          totalDistanceKm: preview.totalDistanceKm ?? null,
          routingSummary: buildAiRoutingSummary(preview, stops, 'driving'),
          routingProfile: 'driving',
          routeDisplayScope: 'active_day',
          conversationId: meta.conversationId,
          messages: initialMessages,
          chatOpen: true,
          explanation: preview.explanation,
          warnings: preview.warnings ?? [],
          plannerInterests: meta.interests ?? preview.input?.interests ?? [],
        })
      },

      initFromManualForm: (ownerKey, trip, initialStop) => {
        const draftTrip: Itinerary = {
          ...trip,
          id: '',
          source: 'manual',
          status: 'DRAFT',
        }
        const stops = initialStop
          ? [{ ...initialStop, id: initialStop.id || uid('stop'), tripId: 'draft', order: 1 }]
          : []
        set({
          ownerKey,
          draftKey: 'new',
          mode: 'new',
          trip: draftTrip,
          stops,
          activities: [],
          dirty: true,
          dirtySinceAi: Boolean(initialStop?.placeId),
          expectedUpdatedAt: undefined,
          aiDraftId: undefined,
          aiDraftVersion: undefined,
          totalDistanceKm: null,
          routingSummary: null,
          routingProfile: 'driving',
          routeDisplayScope: 'active_day',
          conversationId: undefined,
          messages: [],
          chatOpen: false,
          explanation: '',
          warnings: [],
          plannerInterests: [],
        })
      },

      initBlankAiDraft: ownerKey => {
        useTripDiscoveryStore.getState().reset()
        set({
          ownerKey,
          draftKey: 'new',
          mode: 'new',
          trip: {
            id: '',
            userId: ownerKey,
            name: 'Lịch trình AI mới',
            city: '',
            startDate: '',
            endDate: '',
            adults: 2,
            children: 0,
            budget: 5_000_000,
            note: '',
            source: 'demo-planner',
            status: 'DRAFT',
          },
          stops: [],
          activities: [],
          dirty: false,
          dirtySinceAi: false,
          expectedUpdatedAt: undefined,
          aiDraftId: undefined,
          aiDraftVersion: undefined,
          totalDistanceKm: null,
          routingSummary: null,
          routingProfile: 'driving',
          routeDisplayScope: 'active_day',
          conversationId: undefined,
          messages: [],
          chatOpen: true,
          explanation: '',
          warnings: [],
          plannerInterests: [],
        })
      },

      loadSavedTrip: (ownerKey, trip, stops, activities, force = false) =>
        set(state => {
          if (
            !force &&
            state.ownerKey === ownerKey &&
            state.draftKey === trip.id &&
            state.dirty
          ) {
            return state
          }
          const sameTrip = state.ownerKey === ownerKey && state.draftKey === trip.id
          return {
            ownerKey,
            draftKey: trip.id,
            mode: 'existing',
            trip: { ...trip },
            stops: stops.map(stop => ({ ...stop })),
            activities: activities.map(act => ({ ...act })),
            dirty: false,
            dirtySinceAi: false,
            expectedUpdatedAt: trip.updatedAt,
            aiDraftId: sameTrip ? state.aiDraftId : undefined,
            aiDraftVersion: sameTrip ? state.aiDraftVersion : undefined,
            totalDistanceKm: trip.routingSummary?.totalDistanceKm ?? (sameTrip ? state.totalDistanceKm : null),
            routingSummary: trip.routingSummary ?? null,
            routingProfile: trip.routingSummary?.defaultProfile ?? (sameTrip ? state.routingProfile : 'driving'),
            routeDisplayScope: sameTrip ? state.routeDisplayScope : 'active_day',
            conversationId: sameTrip ? state.conversationId : undefined,
            messages: sameTrip ? state.messages : [],
            chatOpen: sameTrip ? state.chatOpen : false,
            explanation: '',
            warnings: [],
            plannerInterests: [],
          }
        }),

      setChatOpen: chatOpen => set({ chatOpen }),

      setRoutingSummary: (routingSummary, markDirty = true) =>
        set(state => ({
          routingSummary,
          totalDistanceKm: routingSummary?.totalDistanceKm ?? state.totalDistanceKm,
          dirty: markDirty ? true : state.dirty,
        })),

      setRoutingProfile: routingProfile => set({ routingProfile }),

      setRouteDisplayScope: routeDisplayScope => set({ routeDisplayScope }),

      updateTripMeta: patch =>
        set(state => {
          if (!state.trip) return state
          return {
            trip: { ...state.trip, ...patch },
            dirty: true,
            dirtySinceAi: true,
          }
        }),

      upsertStop: stop => {
        const state = get()
        const id = stop.id || uid('stop')
        const nextStop: Stopover = {
          ...stop,
          id,
          tripId: state.trip?.id || 'draft',
        }
        const exists = state.stops.some(item => item.id === id)
        const nextStops = (
          exists
            ? state.stops.map(item => (item.id === id ? nextStop : item))
            : [...state.stops, nextStop]
        )
          .sort((a, b) => a.start.localeCompare(b.start))
          .map((item, index) => ({ ...item, order: index + 1 }))
        set({
          stops: nextStops,
          dirty: true,
          dirtySinceAi: true,
        })
        return nextStop
      },

      deleteStop: stopId =>
        set(state => ({
          stops: state.stops
            .filter(stop => stop.id !== stopId)
            .map((stop, index) => ({ ...stop, order: index + 1 })),
          activities: state.activities.filter(act => act.stopId !== stopId),
          dirty: true,
          dirtySinceAi: true,
        })),

      upsertActivity: activity => {
        const state = get()
        const id = activity.id || uid('activity')
        const nextActivity: TravelActivity = { ...activity, id }
        const exists = state.activities.some(item => item.id === id)
        const nextActivities = exists
          ? state.activities.map(item => (item.id === id ? nextActivity : item))
          : [...state.activities, nextActivity]
        set({
          activities: nextActivities,
          dirty: true,
          dirtySinceAi: true,
        })
        return nextActivity
      },

      deleteActivity: activityId =>
        set(state => ({
          activities: state.activities.filter(act => act.id !== activityId),
          dirty: true,
          dirtySinceAi: true,
        })),

      appendMessage: message =>
        set(state => ({
          messages: [...state.messages, message],
        })),

      setConversationId: conversationId => set({ conversationId }),

      applyAiPreview: preview => {
        const state = get()
        if (!state.trip) {
          return { droppedCustomStopsCount: 0, updatedDay: null }
        }
        const merged = mergeAiPreviewIntoDraft({
          currentTrip: state.trip,
          currentStops: state.stops,
          currentActivities: state.activities,
          preview,
        })
        const aiRouting = buildAiRoutingSummary(preview, merged.stops, state.routingProfile)
        set({
          trip: merged.trip,
          stops: merged.stops,
          activities: merged.activities,
          dirty: true,
          dirtySinceAi: false,
          aiDraftId: preview.draftId ?? state.aiDraftId,
          aiDraftVersion: preview.draftVersion ?? state.aiDraftVersion,
          totalDistanceKm: preview.totalDistanceKm ?? aiRouting?.totalDistanceKm ?? state.totalDistanceKm,
          routingSummary: aiRouting ?? state.routingSummary,
          explanation: preview.explanation,
          warnings: preview.warnings ?? [],
        })
        return {
          droppedCustomStopsCount: merged.droppedCustomStopsCount,
          updatedDay: merged.updatedDay,
        }
      },

      resetChatSession: () => {
        useTripDiscoveryStore.getState().reset()
        set({
          conversationId: undefined,
          messages: [],
          aiDraftId: undefined,
          aiDraftVersion: undefined,
          dirtySinceAi: true,
        })
      },

      markSaved: savedTrip =>
        set(state => ({
          draftKey: savedTrip.id,
          mode: 'existing',
          trip: { ...savedTrip },
          dirty: false,
          expectedUpdatedAt: savedTrip.updatedAt,
          routingSummary: savedTrip.routingSummary ?? state.routingSummary,
          totalDistanceKm: savedTrip.routingSummary?.totalDistanceKm ?? state.totalDistanceKm,
          stops: state.stops.map(stop => ({ ...stop, tripId: savedTrip.id })),
        })),

      clearDraft: () => {
        useTripDiscoveryStore.getState().reset()
        set(state => ({ ownerKey: state.ownerKey, ...emptyDraft }))
      },
    }),
    {
      name: 'smarttravel.trip-draft',
      storage: createJSONStorage(() => sessionStorage),
      partialize: state => ({
        ownerKey: state.ownerKey,
        draftKey: state.draftKey,
        mode: state.mode,
        trip: state.trip,
        stops: state.stops,
        activities: state.activities,
        dirty: state.dirty,
        dirtySinceAi: state.dirtySinceAi,
        expectedUpdatedAt: state.expectedUpdatedAt,
        aiDraftId: state.aiDraftId,
        aiDraftVersion: state.aiDraftVersion,
        totalDistanceKm: state.totalDistanceKm,
        routingSummary: state.routingSummary,
        routingProfile: state.routingProfile,
        routeDisplayScope: state.routeDisplayScope,
        conversationId: state.conversationId,
        messages: state.messages.slice(-40),
        chatOpen: state.chatOpen,
        explanation: state.explanation,
        warnings: state.warnings,
        plannerInterests: state.plannerInterests,
      }),
    },
  ),
)
