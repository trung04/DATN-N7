import { useEffect, useRef, useState } from 'react'
import { errorMessage, uid } from '@/lib/utils'
import { api } from '@/services/api/client'
import type { AssistantMessage } from '@/features/ai-assistant/types'
import { DISCOVERY_PAGE_SIZE, useTripDiscoveryStore } from '@/stores/trip-discovery'
import type {
  ChatActionValues,
  Itinerary,
  PlannerResult,
  Stopover,
  TravelChatResponse,
} from '@/types/domain'

export function useTripChat({
  trip,
  stops,
  conversationId,
  aiDraftId,
  aiDraftVersion,
  dirtySinceAi,
  plannerInterests,
  discoveryScope,
  discoveryVisible,
  appendMessage,
  setConversationId,
  applyAiPreview,
  showToast,
  onDiscoveryResults,
  onOpenTrayTab,
  onResetWorkspace,
}: {
  trip: Itinerary | null
  stops: readonly Stopover[]
  conversationId?: string
  aiDraftId?: string
  aiDraftVersion?: number
  dirtySinceAi: boolean
  plannerInterests: string[]
  discoveryScope: string
  discoveryVisible: boolean
  appendMessage: (message: AssistantMessage) => void
  setConversationId: (id: string | undefined) => void
  applyAiPreview: (preview: PlannerResult) => { droppedCustomStopsCount: number; updatedDay: number | null }
  showToast: (message: string, kind: 'success' | 'error') => void
  onDiscoveryResults?: (response: TravelChatResponse, query: string) => void
  onOpenTrayTab: () => void
  onResetWorkspace: () => void
}) {
  const [isChatBusy, setIsChatBusy] = useState(false)
  const requestSequenceRef = useRef(0)
  const discovery = useTripDiscoveryStore()
  const syncDiscoveryScope = useTripDiscoveryStore(state => state.syncScope)

  useEffect(() => {
    let resetTimer: number | undefined
    if (useTripDiscoveryStore.getState().scopeKey !== discoveryScope) {
      requestSequenceRef.current += 1
      resetTimer = window.setTimeout(() => setIsChatBusy(false), 0)
    }
    syncDiscoveryScope(discoveryScope)
    return () => window.clearTimeout(resetTimer)
  }, [syncDiscoveryScope, discoveryScope])

  const sendChatMessage = async (
    text: string,
    action?: { id: string; values: ChatActionValues },
    selectedPlaceCommand?: string,
  ) => {
    if (!trip) return
    const requestSequence = ++requestSequenceRef.current
    appendMessage({
      id: uid('msg'),
      role: 'user',
      text,
      createdAt: Date.now(),
    })
    setIsChatBusy(true)
    const discoveryCommand = /^\/(search|recommend)\s+([\s\S]+)$/i.exec(text.trim())
      ?? (!action && discoveryVisible && discovery.pendingMode && !text.trim().startsWith('/')
        ? ['', discovery.pendingMode === 'search' ? 'search' : 'recommend', text.trim()]
        : null)

    try {
      if (discoveryCommand?.[2]) {
        const discoveryMode = discoveryCommand[1]?.toLowerCase() === 'search' ? 'search' : 'recommendation'
        const response = await api.exploreChat({
          message: text.trim(),
          mode: discoveryMode,
          ...(trip.city.trim() ? { city: trip.city.trim() } : {}),
          ...(discovery.conversationIds[discoveryMode] ? { conversationId: discovery.conversationIds[discoveryMode] } : {}),
          ...(discoveryMode === 'recommendation' && plannerInterests.length ? { preferences: plannerInterests } : {}),
        })
        if (requestSequence !== requestSequenceRef.current) return
        onDiscoveryResults?.(response, discoveryCommand[2].trim())
        const places = response.result.type === 'recommendation' ? response.result.pois : []
        const resultTurn = {
          id: uid('search'),
          query: discoveryCommand[2].trim(),
          message: response.message,
          pois: places,
          degraded: response.degraded,
        }
        discovery.addTurn(resultTurn, discoveryMode, response.conversationId, response.status === 'needs_clarification')
        onOpenTrayTab()
        appendMessage({
          id: uid('msg'),
          role: 'assistant',
          createdAt: Date.now(),
          text: response.message,
          degraded: response.degraded,
          resultTurnId: resultTurn.id,
          resultLabel: resultTurn.query,
          resultCount: Math.min(DISCOVERY_PAGE_SIZE, places.length),
        })
        return
      }

      const catalogStops = stops
        .filter(stop => Boolean(stop.placeId))
        .map(stop => ({
          placeId: stop.placeId!,
          start: stop.start,
          end: stop.end,
          ...(stop.note?.trim() ? { note: stop.note.trim() } : {}),
        }))

      const hasSnapshotContext = stops.length > 0 || Boolean(trip.city.trim())
      const requestId = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : undefined
        // gửi yêu cầu của người dùng từ frontent tham chiếu hội thoại nếu có qua API đến backend
      const response = await api.chat({
        intent: 'trip_planning',
        message: selectedPlaceCommand ?? text,
        ...(requestId ? { requestId } : {}),
        ...(action ? { actionId: action.id, actionValues: action.values } : {}),
        ...(conversationId ? { conversationId } : {}),
        ...(aiDraftId ? { draftId: aiDraftId } : {}),
        ...(aiDraftVersion ? { expectedVersion: aiDraftVersion } : {}),
        ...(hasSnapshotContext && !action
          ? {
              syncSnapshot: dirtySinceAi || !aiDraftId,
              currentDraft: {
                city: trip.city,
                startDate: trip.startDate,
                endDate: trip.endDate,
                adults: trip.adults,
                children: trip.children,
                budget: trip.budget,
                note: trip.note,
                interests: plannerInterests,
                stops: catalogStops,
              },
            }
          : {}),
      })

      if (requestSequence !== requestSequenceRef.current) return
      if (response.result.type !== 'trip_preview') {
        throw new Error('Phản hồi chỉnh sửa lịch trình không hợp lệ.')
      }

      setConversationId(response.conversationId)
      appendMessage({
        id: uid('msg'),
        role: 'assistant',
        text: response.message,
        createdAt: Date.now(),
        degraded: response.degraded,
        ...(response.suggestedActions?.length ? { suggestedActions: response.suggestedActions } : {}),
      })

      if (response.result.preview) {
        discovery.showItinerary()
        const merged = applyAiPreview(response.result.preview)
        const baseMsg = merged.updatedDay
          ? `Đã cập nhật Ngày ${merged.updatedDay} trên bản nháp. Bấm Lưu khi ưng ý.`
          : 'Đã cập nhật bản nháp lịch trình. Bấm Lưu khi ưng ý.'
        showToast(
          merged.droppedCustomStopsCount > 0
            ? `${baseMsg} (${merged.droppedCustomStopsCount} điểm tùy chỉnh ngoài khung mới đã được bỏ.)`
            : baseMsg,
          'success',
        )
      }
    } catch (chatError) {
      if (requestSequence !== requestSequenceRef.current) return
      const errText = errorMessage(chatError)
      if (discoveryCommand?.[2]) {
        discovery.addTurn(
          { id: uid('search-error'), query: discoveryCommand[2].trim(), message: errText, pois: [], degraded: true },
          discoveryCommand[1]?.toLowerCase() === 'search' ? 'search' : 'recommendation',
          '',
        )
        onOpenTrayTab()
      }
      appendMessage({
        id: uid('msg'),
        role: 'assistant',
        text: errText,
        createdAt: Date.now(),
        error: true,
      })
      showToast(errText, 'error')
    } finally {
      if (requestSequence === requestSequenceRef.current) setIsChatBusy(false)
    }
  }

  const handleResetChat = () => {
    requestSequenceRef.current += 1
    discovery.reset()
    setIsChatBusy(false)
    onResetWorkspace()
    showToast('Đã bắt đầu hội thoại và chuyến đi mới.', 'success')
  }

  return {
    discovery,
    isChatBusy,
    sendChatMessage,
    handleResetChat,
  }
}
