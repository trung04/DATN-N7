import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, List, Map as MapIcon, MessageSquareText } from 'lucide-react'
import { AppErrorBoundary } from '@/app/error-boundary'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Toast } from '@/components/ui/toast'
import { EmptyState, ErrorState, LoadingState } from '@/components/common'
import { workspacePaneClass } from '@/components/shared/workspace-layout'
import { WorkspaceGrid, WorkspaceMobileTabs } from '@/components/shared/workspace-shell'
import { TravelAssistantChatPanel } from '@/features/ai-assistant/chat-panel'
import { PoiResultsMap } from '@/features/ai-assistant/poi-results-map'
import { recommendationToPoi } from '@/features/public/explore/explore-mappers'
import { useUnsavedChangesGuard } from '@/lib/use-unsaved-changes-guard'
import { addDay, errorMessage, nights, uid } from '@/lib/utils'
import { api } from '@/services/api/client'
import { queryKeys } from '@/services/query-keys'
import { useMyItineraries, usePublicPlace } from '@/hooks/data'
import { useSession } from '@/stores/session'
import { useTripDraftStore } from '@/stores/trip-draft'
import { DISCOVERY_PAGE_SIZE, useTripDiscoveryStore } from '@/stores/trip-discovery'
import type {
  ChatActionValues,
  Destination,
  Itinerary,
  Stopover,
  SuggestedChatAction,
  TravelActivity,
  TravelChatResponse,
} from '@/types/domain'
import { TripChatEmptyGuide } from './components/trip-chat-guide'
import { TripExitGuardDialog } from './components/trip-exit-dialog'
import { TripMetaDialog } from './components/trip-meta-dialog'
import { WorkspaceNavRail } from './components/workspace-nav-rail'
import { TripDiscoveryResults } from './components/trip-discovery-results'
import { ItineraryMap } from './itinerary-map-adapter'
import { ItineraryTray, type DeleteTarget } from './itinerary-tray'
import {
  isDayRoutingCurrent,
  mergeCalculatedRoutingSummary,
  orderedDayStopsWithCoords,
} from './routing-summary'
import {
  defaultActivityTimes,
  defaultStopTimes,
  stopOverlapsDay,
  validateActivitySchedule,
  validateStopSchedule,
} from './trip-schedule'

export function TripDetailPage({ embeddedChat = false, onEmbeddedClose, onDiscoveryResults }: {
  embeddedChat?: boolean
  onEmbeddedClose?: () => void
  onDiscoveryResults?: (response: TravelChatResponse, query: string) => void
} = {}) {
  const { id } = useParams()
  const isDraftRoute = !id
  const location = useLocation()
  const navigate = useNavigate()
  const user = useSession(state => state.user)
  const ownerKey = user?.id ?? 'guest'

  const { data, isLoading, error } = useMyItineraries()
  const queryClient = useQueryClient()

  const syncOwner = useTripDraftStore(s => s.syncOwner)
  const draftKey = useTripDraftStore(s => s.draftKey)
  const mode = useTripDraftStore(s => s.mode)
  const draftTrip = useTripDraftStore(s => s.trip)
  const draftStops = useTripDraftStore(s => s.stops)
  const draftActivities = useTripDraftStore(s => s.activities)
  const dirty = useTripDraftStore(s => s.dirty)
  const dirtySinceAi = useTripDraftStore(s => s.dirtySinceAi)
  const expectedUpdatedAt = useTripDraftStore(s => s.expectedUpdatedAt)
  const aiDraftId = useTripDraftStore(s => s.aiDraftId)
  const aiDraftVersion = useTripDraftStore(s => s.aiDraftVersion)
  const totalDistanceKm = useTripDraftStore(s => s.totalDistanceKm)
  const routingSummary = useTripDraftStore(s => s.routingSummary)
  const routingProfile = useTripDraftStore(s => s.routingProfile)
  const routeDisplayScope = useTripDraftStore(s => s.routeDisplayScope)
  const conversationId = useTripDraftStore(s => s.conversationId)
  const messages = useTripDraftStore(s => s.messages)
  const chatOpen = useTripDraftStore(s => s.chatOpen)
  const plannerInterests = useTripDraftStore(s => s.plannerInterests)
  const loadSavedTrip = useTripDraftStore(s => s.loadSavedTrip)
  const setChatOpen = useTripDraftStore(s => s.setChatOpen)
  const setRoutingSummary = useTripDraftStore(s => s.setRoutingSummary)
  const setRoutingProfile = useTripDraftStore(s => s.setRoutingProfile)
  useEffect(() => {
    if (routingProfile !== 'driving') setRoutingProfile('driving')
  }, [routingProfile, setRoutingProfile])
  const setRouteDisplayScope = useTripDraftStore(s => s.setRouteDisplayScope)
  const updateTripMeta = useTripDraftStore(s => s.updateTripMeta)
  const upsertStop = useTripDraftStore(s => s.upsertStop)
  const deleteStopFromDraft = useTripDraftStore(s => s.deleteStop)
  const upsertActivity = useTripDraftStore(s => s.upsertActivity)
  const deleteActivityFromDraft = useTripDraftStore(s => s.deleteActivity)
  const appendMessage = useTripDraftStore(s => s.appendMessage)
  const setConversationId = useTripDraftStore(s => s.setConversationId)
  const applyAiPreview = useTripDraftStore(s => s.applyAiPreview)
  const initBlankAiDraft = useTripDraftStore(s => s.initBlankAiDraft)
  const markSaved = useTripDraftStore(s => s.markSaved)
  const clearDraft = useTripDraftStore(s => s.clearDraft)

  useEffect(() => {
    syncOwner(ownerKey)
  }, [ownerKey, syncOwner])

  useEffect(() => {
    if (embeddedChat && !useTripDraftStore.getState().trip) initBlankAiDraft(ownerKey)
  }, [embeddedChat, ownerKey, initBlankAiDraft])

  const savedTrip = useMemo(
    () => (id ? data?.trips.find(item => item.id === id) : undefined),
    [data?.trips, id],
  )
  const savedStops = useMemo(
    () =>
      savedTrip
        ? [...(data?.stops.filter(stop => stop.tripId === savedTrip.id) ?? [])].sort((a, b) =>
            a.start.localeCompare(b.start),
          )
        : [],
    [data?.stops, savedTrip],
  )
  const savedActivities = useMemo(() => {
    if (!savedTrip) return []
    const stopIds = new Set(savedStops.map(stop => stop.id))
    return (data?.activities ?? []).filter(act => stopIds.has(act.stopId))
  }, [data?.activities, savedStops, savedTrip])

  useEffect(() => {
    if (!id || !savedTrip) return
    loadSavedTrip(ownerKey, savedTrip, savedStops, savedActivities)
  }, [id, loadSavedTrip, ownerKey, savedActivities, savedStops, savedTrip])

  const activeDraftReady = embeddedChat ? Boolean(draftTrip) : isDraftRoute
    ? mode === 'new' && Boolean(draftTrip)
    : Boolean(draftTrip) && draftKey === id

  const trip = activeDraftReady ? draftTrip : savedTrip ?? null
  const stops = useMemo(
    () =>
      activeDraftReady
        ? [...draftStops].sort((a, b) => a.start.localeCompare(b.start))
        : savedStops,
    [activeDraftReady, draftStops, savedStops],
  )
  const activities = activeDraftReady ? draftActivities : savedActivities

  const [activeDay, setActiveDay] = useState('')
  const [activeStopId, setActiveStopId] = useState<string>()
  const [stopForm, setStopForm] = useState<Stopover | null>(null)
  const [activityForm, setActivityForm] = useState<TravelActivity | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null)
  const [metaForm, setMetaForm] = useState<Itinerary | null>(null)
  const [selectedPlaceId, setSelectedPlaceId] = useState<string>()
  const [mobileTab, setMobileTab] = useState<'chat' | 'map' | 'tray'>(() =>
    isDraftRoute && draftStops.length === 0 && !draftTrip?.city?.trim() ? 'chat' : 'tray',
  )
  const [chatBusy, setChatBusy] = useState(false)
  const [savingPlan, setSavingPlan] = useState(false)
  const [calculatingRoute, setCalculatingRoute] = useState(false)
  const selectedPlace = usePublicPlace(selectedPlaceId)
  const requestSeqRef = useRef(0)
  const discovery = useTripDiscoveryStore()
  const syncDiscoveryScope = useTripDiscoveryStore(state => state.syncScope)
  const discoveryScope = `${ownerKey}:${draftKey ?? id ?? 'new'}`
  useEffect(() => {
    let resetTimer: number | undefined
    if (useTripDiscoveryStore.getState().scopeKey !== discoveryScope) {
      requestSeqRef.current += 1
      resetTimer = window.setTimeout(() => setChatBusy(false), 0)
    }
    syncDiscoveryScope(discoveryScope)
    return () => window.clearTimeout(resetTimer)
  }, [syncDiscoveryScope, discoveryScope])
  const discoveryVisible = discovery.scopeKey === discoveryScope && discovery.visible
  const activeDiscovery = discovery.scopeKey === discoveryScope ? discovery.turns.find(turn => turn.id === discovery.activeId) : undefined
  const discoveryVisibleCount = (activeDiscovery && discovery.visibleCounts[activeDiscovery.id]) ?? DISCOVERY_PAGE_SIZE
  const discoveryItems = useMemo(() => activeDiscovery?.pois.slice(0, discoveryVisibleCount).map(recommendationToPoi) ?? [], [activeDiscovery, discoveryVisibleCount])

  const initialNotice = (location.state as { notice?: string } | null)?.notice
  const [toast, setToast] = useState<{
    id: number
    message: string
    kind: 'success' | 'error'
  } | null>(() =>
    initialNotice
      ? { id: 0, message: initialNotice, kind: initialNotice.startsWith('Đã') ? 'success' : 'error' }
      : null,
  )
  const toastId = useRef(0)
  const closeToast = useCallback(() => setToast(null), [])
  const showToast = useCallback(
    (message: string, kind: 'success' | 'error') =>
      setToast({ id: ++toastId.current, message, kind }),
    [],
  )

  const shouldGuardExit = !embeddedChat && activeDraftReady && dirty && !savingPlan
  const exitBlocker = useUnsavedChangesGuard(
    shouldGuardExit,
    () => {
      if (embeddedChat) return false
      const state = useTripDraftStore.getState()
      const ready = isDraftRoute
        ? state.mode === 'new' && Boolean(state.trip)
        : Boolean(state.trip) && state.draftKey === id
      return ready && state.dirty
    },
  )

  const days = useMemo(
    () =>
      trip?.startDate && trip.endDate
        ? Array.from(
            { length: Math.max(1, nights(trip.startDate, trip.endDate) + 1) },
            (_, index) => addDay(trip.startDate, index),
          )
        : [],
    [trip],
  )
  const activeDayKey = trip
    ? days.includes(activeDay)
      ? activeDay
      : (days[0] ?? trip.startDate)
    : ''
  const activeDayNumber = Math.max(1, days.indexOf(activeDayKey) + 1)

  const quickChips = useMemo(() => {
    if (!trip) return []
    const dayCatalogStops = stops.filter(
      stop => stop.placeId && stopOverlapsDay(stop, activeDayKey),
    )
    const firstCatalogStop = dayCatalogStops[0]
    if (firstCatalogStop) {
      return [
        `Bỏ ${firstCatalogStop.name} ở ngày ${activeDayNumber}`,
        `Đổi ${firstCatalogStop.name} sang quán hải sản`,
        `Ngày ${activeDayNumber} tối đa 2 điểm`,
        'Hoàn tác thay đổi vừa rồi',
      ]
    }
    if (stops.some(stop => stop.placeId)) {
      return [
        `Ngày ${activeDayNumber} tối đa 2 điểm`,
        `Ngày ${activeDayNumber} từ 08:30 đến 17:00`,
        'Không đi bảo tàng',
        'Hoàn tác thay đổi vừa rồi',
      ]
    }
    if (!trip.city.trim()) {
      return [
        'Lập lịch Đà Nẵng 2 ngày',
        'Lập lịch Hội An 2 ngày',
        'Lập lịch Huế 3 ngày',
      ]
    }
    return [
      `Lập lịch ${trip.city} 1 ngày`,
      `Lập lịch ${trip.city} 2 ngày`,
      `Lập lịch ${trip.city} 3 ngày`,
    ]
  }, [activeDayKey, activeDayNumber, stops, trip])

  const canCalculateRoute = useMemo(
    () => days.some(date => orderedDayStopsWithCoords(stops, date).length >= 2),
    [days, stops],
  )

  const routeNeedsUpdate = useMemo(
    () =>
      days.some(date => {
        if (orderedDayStopsWithCoords(stops, date).length < 2) return false
        const existing = routingSummary?.days.find(d => d.date === date)
        return (
          !isDayRoutingCurrent(existing, stops, date, routingProfile) ||
          existing?.source !== 'mapbox_directions' ||
          !existing.geometry
        )
      }),
    [days, routingProfile, routingSummary, stops],
  )

  if (!isDraftRoute && isLoading) return <LoadingState />
  if (!isDraftRoute && error) {
    return (
      <div className="container-app section-pad">
        <ErrorState message={errorMessage(error)} />
      </div>
    )
  }
  if (embeddedChat && !trip) return <LoadingState />
  if (!trip) {
    return (
      <div className="container-app section-pad">
        <EmptyState
          title={isDraftRoute ? 'Chưa có bản nháp lịch trình' : 'Không tìm thấy chuyến đi'}
          description={
            isDraftRoute
              ? 'Hãy tạo bản nháp mới bằng AI hoặc tạo thủ công từ trang Chuyến đi.'
              : 'Chuyến đi không tồn tại hoặc đã bị xóa.'
          }
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button asChild>
                <Link to="/ai/trip-planner">Tạo bằng AI</Link>
              </Button>
              <Button asChild variant="secondary">
                <Link to="/trips/new">Tạo thủ công</Link>
              </Button>
            </div>
          }
        />
      </div>
    )
  }

  const openStopForm = (date: string, place?: Destination) => {
    const times = defaultStopTimes(date, stops, activities)
    setActiveDay(date)
    setActiveStopId(undefined)
    setActivityForm(null)
    setSelectedPlaceId(undefined)
    setMobileTab('tray')
    setStopForm({
      id: '',
      tripId: trip.id || 'draft',
      placeId: place?.id,
      name: place?.name ?? '',
      address: place?.region || place?.city || '',
      lat: place?.lat,
      lng: place?.lng,
      ...times,
      order: stops.length + 1,
      note: '',
    })
  }

  const openCustomStopForm = (name: string, point: [number, number], address?: string) => {
    const times = defaultStopTimes(activeDayKey, stops, activities)
    setActiveStopId(undefined)
    setActivityForm(null)
    setSelectedPlaceId(undefined)
    setMobileTab('tray')
    setStopForm({
      id: '',
      tripId: trip.id || 'draft',
      name,
      address: address ?? '',
      lat: point[1],
      lng: point[0],
      ...times,
      order: stops.length + 1,
      note: '',
    })
  }

  const selectStop = (stopId: string, preferredDay?: string) => {
    const stop = stops.find(item => item.id === stopId)
    if (stop) {
      setActiveDay(
        preferredDay && stopOverlapsDay(stop, preferredDay)
          ? preferredDay
          : stop.start.slice(0, 10),
      )
    }
    setSelectedPlaceId(undefined)
    setActiveStopId(stopId)
  }

  const selectPlaceById = (placeId: string) => {
    const stop = stops.find(item => item.placeId === placeId)
    if (stop) {
      selectStop(stop.id)
      return
    }
    setActiveStopId(undefined)
    setSelectedPlaceId(placeId)
  }

  const handleMapClick = (
    point: [number, number],
    customStopName?: string,
    customStopAddress?: string,
  ) => {
    if (stopForm && !stopForm.placeId && !customStopName) {
      setStopForm({ ...stopForm, lat: point[1], lng: point[0] })
      showToast('Đã cập nhật tọa độ điểm dừng trên bản đồ.', 'success')
      return
    }
    openCustomStopForm(customStopName || 'Điểm dừng tùy chỉnh', point, customStopAddress)
  }

  const saveStopToDraft = () => {
    if (!stopForm) return
    const validationError = validateStopSchedule(trip, stopForm, stops)
    if (validationError) return showToast(validationError, 'error')
    const creating = !stopForm.id
    const saved = upsertStop(stopForm)
    setActiveDay(stopOverlapsDay(saved, activeDayKey) ? activeDayKey : saved.start.slice(0, 10))
    setActiveStopId(saved.id)
    setStopForm(null)
    showToast(
      creating
        ? 'Đã thêm điểm dừng vào bản nháp (chưa lưu).'
        : 'Đã cập nhật điểm dừng trên bản nháp.',
      'success',
    )
  }

  const addActivity = (stop: Stopover, date: string) => {
    const times = defaultActivityTimes(stop, activities, date)
    setActiveDay(date)
    setStopForm(null)
    setActivityForm({
      id: '',
      stopId: stop.id,
      name: '',
      ...times,
      order: activities.filter(item => item.stopId === stop.id).length + 1,
      note: '',
      cost: 0,
    })
  }

  const saveActivityToDraft = () => {
    if (!activityForm) return
    const stop = stops.find(item => item.id === activityForm.stopId)
    const validationError = stop
      ? validateActivitySchedule(stop, activityForm, activities)
      : 'Không tìm thấy điểm dừng của hoạt động.'
    if (validationError) return showToast(validationError, 'error')
    const creating = !activityForm.id
    upsertActivity(activityForm)
    setActivityForm(null)
    showToast(
      creating
        ? 'Đã thêm hoạt động vào bản nháp.'
        : 'Đã cập nhật hoạt động trên bản nháp.',
      'success',
    )
  }

  const handleSaveMeta = () => {
    if (!metaForm) return
    if (
      !metaForm.name.trim() ||
      !metaForm.city.trim() ||
      metaForm.startDate > metaForm.endDate ||
      metaForm.adults < 1 ||
      metaForm.budget <= 0
    ) {
      showToast('Kiểm tra tên, điểm đến, thời gian, số khách và ngân sách.', 'error')
      return
    }
    const outside = stops.some(
      stop =>
        stop.start.slice(0, 10) < metaForm.startDate ||
        stop.end.slice(0, 10) > metaForm.endDate,
    )
    if (outside) {
      showToast('Khoảng ngày mới không bao gồm hết các điểm dừng hiện có trong bản nháp.', 'error')
      return
    }
    updateTripMeta({
      name: metaForm.name.trim(),
      startDate: metaForm.startDate,
      endDate: metaForm.endDate,
      adults: metaForm.adults,
      children: metaForm.children,
      budget: metaForm.budget,
      note: metaForm.note,
    })
    setMetaForm(null)
    showToast('Đã cập nhật thông tin chuyến đi trên bản nháp.', 'success')
  }

  const handleDiscardInPage = () => {
    if (!isDraftRoute && savedTrip) {
      loadSavedTrip(ownerKey, savedTrip, savedStops, savedActivities, true)
      setStopForm(null)
      setActivityForm(null)
      showToast('Đã hoàn tác về phiên bản đã lưu.', 'success')
    }
  }

  const handleCalculateRoute = async () => {
    if (!trip || calculatingRoute) return
    const targetDays = days
      .map(date => ({
        date,
        coords: orderedDayStopsWithCoords(stops, date),
      }))
      .filter(({ date, coords }) => {
        if (coords.length < 2) return false
        const existing = routingSummary?.days.find(d => d.date === date)
        return (
          !isDayRoutingCurrent(existing, stops, date, routingProfile) ||
          existing?.source !== 'mapbox_directions' ||
          !existing.geometry
        )
      })

    if (!targetDays.length) {
      showToast('Đường đi cho tất cả các ngày đã được cập nhật.', 'success')
      return
    }

    setCalculatingRoute(true)
    try {
      const calculated = await api.calculateItineraryRoute({
        profile: routingProfile,
        days: targetDays.map(({ date, coords }) => ({
          date,
          stops: coords.map(({ stopOrder, latitude, longitude }) => ({
            stopOrder,
            latitude,
            longitude,
          })),
        })),
      })
      const merged = mergeCalculatedRoutingSummary(
        routingSummary,
        calculated,
        days,
        stops,
      )
      setRoutingSummary(merged, true)
      showToast(
        `Đã tính đường đi cho ${targetDays.length} ngày. Bấm Lưu để giữ vào lịch trình.`,
        'success',
      )
    } catch (routeError) {
      showToast(errorMessage(routeError), 'error')
    } finally {
      setCalculatingRoute(false)
    }
  }

  const handleSavePlan = async (redirectOnNew = true): Promise<Itinerary | null> => {
    if (!user || user.role !== 'tourist') {
      showToast('Vui lòng đăng nhập bằng tài khoản du khách để lưu lịch trình.', 'error')
      return null
    }
    if (!trip.city.trim() || stops.length === 0) {
      showToast(
        trip.source === 'manual'
          ? 'Hãy chọn điểm đến và thêm ít nhất một điểm dừng trước khi lưu.'
          : 'Hãy chat với Trợ lý AI để tạo lịch trình hoặc chọn điểm đến trước khi lưu.',
        'error',
      )
      return null
    }
    setSavingPlan(true)
    try {
      const freshRoutingDays = (routingSummary?.days ?? []).filter(
        day => days.includes(day.date) && isDayRoutingCurrent(day, stops, day.date),
      )
      const persistedRoutingSummary =
        routingSummary && freshRoutingDays.length > 0
          ? {
              ...routingSummary,
              days: freshRoutingDays,
              totalDistanceKm: freshRoutingDays.some(d => d.totalDistanceKm !== null)
                ? Math.round(
                    freshRoutingDays.reduce((s, d) => s + (d.totalDistanceKm ?? 0), 0) * 100,
                  ) / 100
                : null,
              totalTravelMinutes: freshRoutingDays.some(d => d.totalTravelMinutes !== null)
                ? Math.round(
                    freshRoutingDays.reduce((s, d) => s + (d.totalTravelMinutes ?? 0), 0) * 10,
                  ) / 10
                : null,
            }
          : null

      const saved = await api.saveItineraryPlan(user.id, {
        trip,
        stops,
        activities,
        routingSummary: persistedRoutingSummary,
        ...(mode === 'existing' && expectedUpdatedAt ? { expectedUpdatedAt } : {}),
      })
      markSaved(saved)
      await queryClient.invalidateQueries({ queryKey: queryKeys.myItineraries(user.id) })
      showToast('Đã lưu lịch trình thành công.', 'success')
      if (isDraftRoute && redirectOnNew) {
        navigate(`/trips/${saved.id}`, {
          replace: true,
          state: { notice: 'Đã lưu lịch trình thành công.' },
        })
      }
      return saved
    } catch (saveError) {
      showToast(errorMessage(saveError), 'error')
      return null
    } finally {
      setSavingPlan(false)
    }
  }

  const sendChatMessage = async (
    text: string,
    action?: { id: string; values: ChatActionValues },
    selectedPlaceCommand?: string,
  ) => {
    const requestSeq = ++requestSeqRef.current
    appendMessage({
      id: uid('msg'),
      role: 'user',
      text,
      createdAt: Date.now(),
    })
    setChatBusy(true)
    const discoveryCommand = /^\/(search|recommend)\s+([\s\S]+)$/i.exec(text.trim())
      ?? (!action && discoveryVisible && discovery.pendingMode && !text.trim().startsWith('/')
        ? ['', discovery.pendingMode === 'search' ? 'search' : 'recommend', text.trim()] : null)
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
        if (requestSeq !== requestSeqRef.current) return
        onDiscoveryResults?.(response, discoveryCommand[2].trim())
        const places = response.result.type === 'recommendation' ? response.result.pois : []
        const resultTurn = { id: uid('search'), query: discoveryCommand[2].trim(), message: response.message, pois: places, degraded: response.degraded }
        discovery.addTurn(resultTurn, discoveryMode, response.conversationId, response.status === 'needs_clarification')
        setMobileTab('tray')
        appendMessage({ id: uid('msg'), role: 'assistant', createdAt: Date.now(),
          text: response.message,
          degraded: response.degraded,
          resultTurnId: resultTurn.id, resultLabel: resultTurn.query, resultCount: Math.min(DISCOVERY_PAGE_SIZE, places.length),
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
      const requestId =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : undefined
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

      if (requestSeq !== requestSeqRef.current) return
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
        ...(response.suggestedActions?.length
          ? { suggestedActions: response.suggestedActions }
          : {}),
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
      if (requestSeq !== requestSeqRef.current) return
      const errText = errorMessage(chatError)
      if (discoveryCommand?.[2]) {
        discovery.addTurn({ id: uid('search-error'), query: discoveryCommand[2].trim(), message: errText, pois: [], degraded: true }, discoveryCommand[1]?.toLowerCase() === 'search' ? 'search' : 'recommendation', '')
        setMobileTab('tray')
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
      if (requestSeq === requestSeqRef.current) setChatBusy(false)
    }
  }

  const handleResetChat = () => {
    requestSeqRef.current += 1
    discovery.reset()
    setChatBusy(false)
    initBlankAiDraft(ownerKey)
    setActiveDay('')
    setActiveStopId(undefined)
    setSelectedPlaceId(undefined)
    setStopForm(null)
    setActivityForm(null)
    setMetaForm(null)
    setDeleteTarget(null)
    setMobileTab('chat')
    if (!isDraftRoute) navigate('/trips/draft', { replace: true })
    showToast('Đã bắt đầu hội thoại và chuyến đi mới.', 'success')
  }

  const assistantChat = (
          <TravelAssistantChatPanel
            city={trip.city}
            className={embeddedChat ? "!min-h-0 flex-1" : undefined}
            headerAddon={embeddedChat && stops.length > 0 ? <Link to={mode === 'existing' && draftKey ? `/trips/${draftKey}` : '/trips/draft'} className="inline-flex rounded-full border border-[#879c8b] px-3 py-1.5 text-xs font-medium text-[#003b1d]">Xem lịch trình đang làm →</Link> : undefined}
            title={embeddedChat ? "Trợ lý du lịch AI" : "Trợ lý AI Lịch trình"}
            subtitle="Tạo và chỉnh sửa trực tiếp bản nháp"
            placeholder="Nhập yêu cầu hoặc gõ /"
            quickChips={quickChips}
            messages={messages}
            busy={chatBusy}
            activeResultTurnId={discoveryVisible ? discovery.activeId : null}
            onOpenResultTurn={embeddedChat ? undefined : turnId => { discovery.openTurn(turnId); setMobileTab('tray') }}
            showTripAnswers={stops.length === 0}
            hasItinerary={stops.length > 0}
            actionDisabledReason={
              dirtySinceAi
                ? 'Bạn vừa chỉnh lịch thủ công — gửi tin nhắn để đồng bộ trước khi dùng gợi ý hành động.'
                : undefined
            }
            onAction={(action: SuggestedChatAction, values: ChatActionValues) =>
              sendChatMessage(action.label, { id: action.id, values })
            }
            onSend={msg => sendChatMessage(msg)}
            onReset={handleResetChat}
            onClose={embeddedChat ? onEmbeddedClose : () => setChatOpen(false)}
            emptyGuide={<TripChatEmptyGuide />}
          />
  )

  if (embeddedChat) return <div className="flex h-full min-h-[540px] flex-col lg:min-h-0">{assistantChat}</div>

  const isManualTrip = !embeddedChat && trip.source === 'manual'
  const showChatPane = !isManualTrip && chatOpen
  const effectiveMobileTab = isManualTrip && mobileTab === 'chat' ? 'tray' : mobileTab
  const desktopGridClass = showChatPane
    ? 'lg:grid-cols-[56px_clamp(340px,28vw,410px)_minmax(0,0.95fr)_minmax(390px,1fr)]'
    : 'lg:grid-cols-[56px_minmax(0,0.95fr)_minmax(400px,1fr)]'

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-slate-100">
      {toast && (
        <Toast
          key={toast.id}
          message={toast.message}
          kind={toast.kind}
          placement="bottom"
          onClose={closeToast}
        />
      )}

      {/* Thanh chuyển tab cho màn hình nhỏ */}
      <WorkspaceMobileTabs
        tabs={[
          ...(!isManualTrip ? [{ key: 'chat' as const, label: 'Trợ lý AI', Icon: MessageSquareText }] : []),
          { key: 'map', label: 'Bản đồ', Icon: MapIcon },
          { key: 'tray', label: `Lịch trình (${stops.length})`, Icon: List },
        ]}
        activeTab={effectiveMobileTab}
        onChange={setMobileTab}
      />

      <WorkspaceGrid desktopGridClass={desktopGridClass}>
        {/* Thanh điều hướng dọc tối giản bên trái màn hình + nút bật/tắt Trợ lý AI */}
        <WorkspaceNavRail
          chatOpen={chatOpen}
          onToggleChat={() => setChatOpen(!chatOpen)}
          showAiToggle={!isManualTrip}
        />

        {/* Cột trái: Chatbot chỉnh sửa bản nháp (ẩn ở luồng lập lịch trình thủ công) */}
        {!isManualTrip && (
          <div
            className={workspacePaneClass({
              mobileActive: effectiveMobileTab === 'chat',
              desktopOpen: chatOpen,
            })}
          >
            {assistantChat}
          </div>
        )}

        {/* Cột giữa: Bản đồ tương tác */}
        <section
          aria-label="Bản đồ lịch trình"
          className={workspacePaneClass({
            mobileActive: effectiveMobileTab === 'map',
            className:
              'relative min-h-[560px] min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 shadow-sm lg:h-full lg:min-h-0',
          })}
        >
          <AppErrorBoundary compact title="Không thể hiển thị bản đồ lịch trình">
            {discoveryVisible && activeDiscovery ? <PoiResultsMap items={discoveryItems} activeId={discovery.selectedId} onSelectPoi={discovery.selectPoi} /> : <ItineraryMap
              city={trip.city}
              stops={stops}
              days={days}
              activeDay={activeDayKey}
              activeStopId={activeStopId}
              selectedPlaceId={selectedPlaceId}
              selectedPlace={selectedPlace.data}
              selectedPlaceLoading={selectedPlace.isFetching}
              selectedPlaceError={selectedPlace.error ? errorMessage(selectedPlace.error) : undefined}
              routingSummary={routingSummary}
              routeDisplayScope={routeDisplayScope}
              onChangeRouteDisplayScope={setRouteDisplayScope}
              onMapClick={handleMapClick}
              onChoosePlaceId={selectPlaceById}
              onSelectStop={selectStop}
              onAddSelectedPlace={place => openStopForm(activeDayKey, place)}
              onCloseSelectedPlace={() => setSelectedPlaceId(undefined)}
            />}
          </AppErrorBoundary>
        </section>

        {/* Cột phải: Lịch trình và các điểm dừng */}
        <div className={workspacePaneClass({ mobileActive: effectiveMobileTab === 'tray', display: 'flex', className: '@container min-h-0 flex-col overflow-hidden rounded-2xl bg-white' })}>
          {!discoveryVisible && activeDiscovery && <header className="flex shrink-0 items-center gap-2 bg-white px-3 py-3 sm:px-4" aria-label="Chuyển trang lịch trình và kết quả">
            <Button variant="ghost" size="icon" aria-label="Trang trước" disabled><ChevronLeft size={18} /></Button>
            <span className="shrink-0 text-sm font-semibold">1 / {discovery.turns.length + 1}</span>
            <Button variant="ghost" size="icon" aria-label="Kết quả tìm kiếm tiếp theo" onClick={() => { const first = discovery.turns[0]; if (first) discovery.openTurn(first.id) }}><ChevronRight size={18} /></Button>
            <h2 className="text-sm font-semibold text-[#1E3A5F]">Lịch trình của bạn</h2>
          </header>}
          {discoveryVisible ? <TripDiscoveryResults onClose={discovery.showItinerary} turns={discovery.turns} activeId={discovery.activeId} selectedId={discovery.selectedId} dayCount={days.length} busy={chatBusy} existingIds={stops.flatMap(stop => stop.placeId ? [stop.placeId] : [])} visibleCount={discoveryVisibleCount} onShowMore={discovery.showMore} onOpen={discovery.openTurn} onSelect={discovery.selectPoi} onAdd={(item, day) => sendChatMessage(`/add ${item.name} vào ngày ${day}`, undefined, `/add [place:${item.id}] day:${day}`)} /> : <div className="min-h-0 flex-1 overflow-hidden"><ItineraryTray
            trip={trip}
            stops={stops}
            activities={activities}
            days={days}
            activeDay={activeDayKey}
            activeStopId={activeStopId}
            stopForm={stopForm}
            activityForm={activityForm}
            isNewDraft={mode === 'new'}
            dirty={dirty}
            savingPlan={savingPlan}
            totalDistanceKm={totalDistanceKm}
            routingSummary={routingSummary}
            routingProfile={routingProfile}
            routeDisplayScope={routeDisplayScope}
            calculatingRoute={calculatingRoute}
            canCalculateRoute={canCalculateRoute}
            routeNeedsUpdate={routeNeedsUpdate}
            onChangeRoutingProfile={setRoutingProfile}
            onChangeRouteDisplayScope={setRouteDisplayScope}
            onCalculateRoute={handleCalculateRoute}
            onSavePlan={() => {
              void handleSavePlan(true)
            }}
            onDiscardDraft={mode === 'existing' ? handleDiscardInPage : undefined}
            onEditTripMeta={() => setMetaForm({ ...trip })}
            onChangeDay={setActiveDay}
            onAddStop={openStopForm}
            onEditStop={(stop, date) => {
              setActiveDay(date)
              setActivityForm(null)
              setStopForm(stop)
            }}
            onChangeStop={setStopForm}
            onSaveStop={saveStopToDraft}
            onCancelStop={() => setStopForm(null)}
            onAddActivity={addActivity}
            onEditActivity={setActivityForm}
            onChangeActivity={setActivityForm}
            onSaveActivity={saveActivityToDraft}
            onCancelActivity={() => setActivityForm(null)}
            onLocateStop={(stop, date) => {
              selectStop(stop.id, date)
              setMobileTab('map')
            }}
            onDelete={setDeleteTarget}
          /></div>}
        </div>

      </WorkspaceGrid>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={open => { if (!open) setDeleteTarget(null) }}
        title="Xác nhận xóa khỏi bản nháp"
        description={`Bạn có chắc muốn xóa ${deleteTarget?.kind === 'stop' ? 'điểm dừng' : 'hoạt động'} này khỏi bản nháp?`}
        confirmLabel="Xóa"
        onConfirm={() => {
          if (!deleteTarget) return
          if (deleteTarget.kind === 'stop') {
            deleteStopFromDraft(deleteTarget.id)
            setActiveStopId(undefined)
            if (activityForm?.stopId === deleteTarget.id) setActivityForm(null)
          } else {
            deleteActivityFromDraft(deleteTarget.id)
            if (activityForm?.id === deleteTarget.id) setActivityForm(null)
          }
          setDeleteTarget(null)
          showToast('Đã xóa khỏi bản nháp.', 'success')
        }}
      />

      <TripMetaDialog
        value={metaForm}
        onChange={setMetaForm}
        onSave={handleSaveMeta}
        onClose={() => setMetaForm(null)}
      />

      <TripExitGuardDialog
        open={exitBlocker.state === 'blocked'}
        saving={savingPlan}
        onStay={() => exitBlocker.reset()}
        onDiscardAndExit={() => {
          clearDraft()
          exitBlocker.proceed()
        }}
        onSaveAndExit={async () => {
          const saved = await handleSavePlan(false)
          if (saved) exitBlocker.proceed()
          else exitBlocker.reset()
        }}
      />
    </div>
  )
}
