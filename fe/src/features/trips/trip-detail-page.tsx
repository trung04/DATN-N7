import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { List, Map as MapIcon, MessageSquareText, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { Toast } from '@/components/ui/toast'
import { EmptyState, ErrorState, FormField, LoadingState } from '@/components/common'
import { TravelAssistantChatPanel } from '@/features/ai-assistant/chat-panel'
import { useUnsavedChangesGuard } from '@/lib/use-unsaved-changes-guard'
import { addDay, errorMessage, nights, uid } from '@/lib/utils'
import { repo } from '@/services'
import { useMyItineraries, usePublicPlace } from '@/hooks/data'
import { useSession } from '@/stores/session'
import { useTripDraftStore } from '@/stores/trip-draft'
import type { Destination, Itinerary, Stopover, TravelActivity } from '@/types/domain'
import { ItineraryMap } from './itinerary-map-adapter'
import { ItineraryTray, type DeleteTarget } from './itinerary-tray'
import {
  defaultActivityTimes,
  defaultStopTimes,
  stopOverlapsDay,
  validateActivitySchedule,
  validateStopSchedule,
} from './trip-schedule'

export function TripDetailPage() {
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
  const routingDays = useTripDraftStore(s => s.routingDays)
  const conversationId = useTripDraftStore(s => s.conversationId)
  const messages = useTripDraftStore(s => s.messages)
  const chatOpen = useTripDraftStore(s => s.chatOpen)
  const plannerInterests = useTripDraftStore(s => s.plannerInterests)
  const loadSavedTrip = useTripDraftStore(s => s.loadSavedTrip)
  const setChatOpen = useTripDraftStore(s => s.setChatOpen)
  const updateTripMeta = useTripDraftStore(s => s.updateTripMeta)
  const upsertStop = useTripDraftStore(s => s.upsertStop)
  const deleteStopFromDraft = useTripDraftStore(s => s.deleteStop)
  const upsertActivity = useTripDraftStore(s => s.upsertActivity)
  const deleteActivityFromDraft = useTripDraftStore(s => s.deleteActivity)
  const appendMessage = useTripDraftStore(s => s.appendMessage)
  const setConversationId = useTripDraftStore(s => s.setConversationId)
  const applyAiPreview = useTripDraftStore(s => s.applyAiPreview)
  const resetChatSession = useTripDraftStore(s => s.resetChatSession)
  const markSaved = useTripDraftStore(s => s.markSaved)
  const clearDraft = useTripDraftStore(s => s.clearDraft)

  useEffect(() => {
    syncOwner(ownerKey)
  }, [ownerKey, syncOwner])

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

  const activeDraftReady = isDraftRoute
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
  const selectedPlace = usePublicPlace(selectedPlaceId)
  const requestSeqRef = useRef(0)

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

  const shouldGuardExit = activeDraftReady && dirty && !savingPlan
  const exitBlocker = useUnsavedChangesGuard(
    shouldGuardExit,
    () => {
      const state = useTripDraftStore.getState()
      const ready = isDraftRoute
        ? state.mode === 'new' && Boolean(state.trip)
        : Boolean(state.trip) && state.draftKey === id
      return ready && state.dirty
    },
  )

  const days = useMemo(
    () =>
      trip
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
        'Lập lịch trình Đà Nẵng 1 ngày cho 2 người',
        'Lập lịch trình Đà Nẵng 2 ngày cho 2 người',
        'Lập lịch trình Đà Nẵng 3 ngày cho 4 người',
      ]
    }
    return [
      `Lập lịch trình ${days.length} ngày ở ${trip.city}`,
      `Lập lịch trình ${days.length} ngày ở ${trip.city} từ 08:30 đến 17:30`,
      'Không đi bảo tàng',
    ]
  }, [activeDayKey, activeDayNumber, days.length, stops, trip])

  if (!isDraftRoute && isLoading) return <LoadingState />
  if (!isDraftRoute && error) {
    return (
      <div className="container-app section-pad">
        <ErrorState message={errorMessage(error)} />
      </div>
    )
  }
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

  const handleSavePlan = async (redirectOnNew = true): Promise<Itinerary | null> => {
    if (!user || user.role !== 'tourist') {
      showToast('Vui lòng đăng nhập bằng tài khoản du khách để lưu lịch trình.', 'error')
      return null
    }
    if (!trip.city.trim() || stops.length === 0) {
      showToast('Hãy chat với Trợ lý AI để tạo lịch trình hoặc chọn điểm đến trước khi lưu.', 'error')
      return null
    }
    setSavingPlan(true)
    try {
      const saved = await repo.saveItineraryPlan(user.id, {
        trip,
        stops,
        activities,
        ...(mode === 'existing' && expectedUpdatedAt ? { expectedUpdatedAt } : {}),
      })
      markSaved(saved)
      await queryClient.invalidateQueries({ queryKey: ['my-itineraries', user.id] })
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

  const sendChatMessage = async (text: string, action?: { id: string; values: import('@/types/domain').ChatActionValues }) => {
    if (chatBusy) return
    if (action && dirtySinceAi) { showToast('Bạn vừa chỉnh lịch thủ công. Gửi tin nhắn để đồng bộ trước khi dùng gợi ý.', 'error'); return }
    const requestSeq = ++requestSeqRef.current
    appendMessage({
      id: uid('msg'),
      role: 'user',
      text,
      createdAt: Date.now(),
    })
    setChatBusy(true)
    try {
      const catalogStops = stops
        .filter(stop => Boolean(stop.placeId))
        .map(stop => ({
          placeId: stop.placeId!,
          start: stop.start,
          end: stop.end,
          ...(stop.note?.trim() ? { note: stop.note.trim() } : {}),
        }))

      const hasSnapshotContext = stops.length > 0 || Boolean(trip.city.trim())
      const response = await repo.chat({
        requestId: crypto.randomUUID(),
        intent: 'trip_planning',
        message: text,
        ...(action ? {actionId: action.id, actionValues: action.values} : {}),
        ...(conversationId ? { conversationId } : {}),
        ...(aiDraftId ? { draftId: aiDraftId } : {}),
        ...(aiDraftVersion ? { expectedVersion: aiDraftVersion } : {}),
        ...(hasSnapshotContext && (!conversationId || dirtySinceAi || (!aiDraftId && catalogStops.length > 0))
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
        suggestedActions: response.suggestedActions,
      })

      if (response.result.preview) {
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
    setChatBusy(false)
    resetChatSession()
    showToast('Đã bắt đầu cuộc hội thoại mới cho bản nháp hiện tại.', 'success')
  }

  const desktopGridClass = chatOpen
    ? 'lg:grid-cols-[clamp(300px,24vw,360px)_minmax(0,1fr)_clamp(380px,32vw,460px)]'
    : 'lg:grid-cols-[minmax(0,1fr)_clamp(400px,35vw,500px)]'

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
      <div className="sticky top-16 z-20 flex items-center gap-1 border-b border-slate-200 bg-white px-3 py-2 lg:hidden">
        {(
          [
            ['chat', 'Trợ lý AI', MessageSquareText],
            ['map', 'Bản đồ', MapIcon],
            ['tray', `Lịch trình (${stops.length})`, List],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setMobileTab(key)}
            className={
              'flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition ' +
              (mobileTab === key
                ? 'bg-[#1E3A5F] text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200')
            }
          >
            <Icon size={14} />
            {label}
          </button>
        ))}
      </div>

      <div
        className={
          'grid min-h-0 gap-3 bg-slate-100 p-3 lg:fixed lg:inset-x-0 lg:bottom-0 lg:top-16 lg:z-30 ' +
          desktopGridClass
        }
      >
        {/* Cột trái: Chatbot chỉnh sửa bản nháp (bật/tắt qua nút nổi góc dưới trái) */}
        <div
          className={
            mobileTab === 'chat'
              ? 'block min-h-0'
              : chatOpen
                ? 'hidden min-h-0 lg:block'
                : 'hidden min-h-0'
          }
        >
          <TravelAssistantChatPanel
            collectTripAnswers={!aiDraftId && stops.length === 0}
            title="Trợ lý AI Lịch trình"
            subtitle="Tạo và chỉnh sửa trực tiếp bản nháp"
            placeholder="Ví dụ: Lập lịch đi Đà Nẵng 2 ngày, hoặc Bỏ tên địa điểm ở ngày 1..."
            quickChips={quickChips}
            messages={messages}
            busy={chatBusy}
            onSend={sendChatMessage}
            onAction={(action, values) => sendChatMessage(action.label, {id: action.id, values})}
            actionDisabledReason={dirtySinceAi ? 'Bạn vừa chỉnh lịch thủ công. Gửi tin nhắn để đồng bộ trước khi dùng gợi ý.' : undefined}
            onReset={handleResetChat}
            onClose={() => setChatOpen(false)}
            emptyGuide={
              <div className="rounded-2xl border border-[#D7E3EE] bg-[#EAF0F6]/70 p-3.5 text-xs leading-5 text-slate-700">
                <p className="text-sm font-semibold text-[#1E3A5F]">
                  Mô tả chuyến đi bạn muốn lập
                </p>
                <p className="mt-1 text-slate-600">
                  Để AI xếp lịch sát nhất, bạn nên cho biết:
                </p>
                <ul className="mt-1.5 list-disc space-y-1 pl-4 text-slate-700">
                  <li>
                    <strong>Điểm đến:</strong> thành phố muốn đi (vd: Đà Nẵng, Huế, Đà Lạt)
                  </li>
                  <li>
                    <strong>Thời gian:</strong> số ngày (1–14 ngày) và ngày khởi hành
                  </li>
                  <li>
                    <strong>Số người &amp; sở thích:</strong> đi mấy người, ưu tiên biển, ẩm thực hay văn hóa
                  </li>
                </ul>
                <p className="mt-2 border-t border-[#D7E3EE] pt-2 text-[11px] text-slate-600">
                  Sau khi có lịch, bạn có thể nhắn để thêm/bớt/đổi điểm, chỉnh khung giờ từng ngày hoặc gõ{' '}
                  <strong>Hoàn tác thay đổi vừa rồi</strong>.
                </p>
              </div>
            }
            footerNote={
              <p className="text-[11px] text-slate-500">
                Thay đổi từ AI chỉ áp dụng lên bản nháp hiện tại, không tự lưu cho đến khi bạn bấm <strong>Lưu</strong>.
              </p>
            }
          />
        </div>

        {/* Cột giữa (hoặc trái khi đóng chat): Bản đồ tương tác */}
        <section
          aria-label="Bản đồ lịch trình"
          className={
            (mobileTab === 'map' ? 'block' : 'hidden lg:block') +
            ' relative min-h-[560px] min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 shadow-sm lg:h-full lg:min-h-0'
          }
        >
          <ItineraryMap
            city={trip.city}
            stops={stops}
            activeDay={activeDayKey}
            activeStopId={activeStopId}
            selectedPlaceId={selectedPlaceId}
            selectedPlace={selectedPlace.data}
            selectedPlaceLoading={selectedPlace.isFetching}
            selectedPlaceError={selectedPlace.error ? errorMessage(selectedPlace.error) : undefined}
            onMapClick={handleMapClick}
            onChoosePlaceId={selectPlaceById}
            onSelectStop={selectStop}
            onAddSelectedPlace={place => openStopForm(activeDayKey, place)}
            onCloseSelectedPlace={() => setSelectedPlaceId(undefined)}
          />
        </section>

        {/* Cột phải: Khay lịch trình (luôn ở bên phải để không nhảy layout) */}
        <div className={mobileTab === 'tray' ? 'block min-h-0' : 'hidden min-h-0 lg:block'}>
          <ItineraryTray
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
            totalDistanceKm={dirtySinceAi ? null : totalDistanceKm}
            routingDays={routingDays}
            routingCurrent={!dirtySinceAi}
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
          />
        </div>
      </div>

      {/* Nút nổi ghim ở góc cuối bên trái: Bật khung Chatbot AI */}
      {!chatOpen && (
        <button
          type="button"
          aria-label="Mở Trợ lý AI chỉnh sửa lịch trình"
          onClick={() => setChatOpen(true)}
          className="fixed bottom-5 left-5 z-40 hidden items-center gap-2 rounded-full bg-[#1E3A5F] px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-[#1E3A5F]/30 ring-1 ring-white/20 transition-all hover:-translate-y-0.5 hover:bg-[#294E7B] lg:inline-flex"
        >
          <Sparkles size={16} />
          <span>Trợ lý AI</span>
        </button>
      )}

      {/* Dialog xóa điểm dừng / hoạt động trên bản nháp */}
      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={open => !open && setDeleteTarget(null)}
      >
        <DialogContent
          title="Xác nhận xóa khỏi bản nháp"
          description={`Bạn có chắc muốn xóa ${deleteTarget?.kind === 'stop' ? 'điểm dừng' : 'hoạt động'} này khỏi bản nháp?`}
        >
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDeleteTarget(null)}>
              Hủy
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                if (!deleteTarget) return
                if (deleteTarget.kind === 'stop') {
                  deleteStopFromDraft(deleteTarget.id)
                  setActiveStopId(undefined)
                } else {
                  deleteActivityFromDraft(deleteTarget.id)
                }
                setDeleteTarget(null)
                showToast('Đã xóa khỏi bản nháp.', 'success')
              }}
            >
              Xóa
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog sửa nhanh thông tin chuyến đi ngay trên bản nháp */}
      <Dialog open={Boolean(metaForm)} onOpenChange={open => !open && setMetaForm(null)}>
        <DialogContent
          title="Sửa thông tin chuyến đi"
          description="Thay đổi chỉ áp dụng cho bản nháp cho đến khi bạn bấm Lưu."
        >
          {metaForm && (
            <form
              className="grid gap-3"
              onSubmit={event => {
                event.preventDefault()
                handleSaveMeta()
              }}
            >
              <FormField label="Tên chuyến đi">
                <input
                  required
                  value={metaForm.name}
                  onChange={e => setMetaForm({ ...metaForm, name: e.target.value })}
                />
              </FormField>
              <div className="grid grid-cols-2 gap-3">
                <FormField label="Bắt đầu">
                  <input
                    type="date"
                    required
                    value={metaForm.startDate}
                    onChange={e => setMetaForm({ ...metaForm, startDate: e.target.value })}
                  />
                </FormField>
                <FormField label="Kết thúc">
                  <input
                    type="date"
                    required
                    min={metaForm.startDate}
                    value={metaForm.endDate}
                    onChange={e => setMetaForm({ ...metaForm, endDate: e.target.value })}
                  />
                </FormField>
                <FormField label="Người lớn">
                  <input
                    type="number"
                    min="1"
                    max="100"
                    value={metaForm.adults}
                    onChange={e => setMetaForm({ ...metaForm, adults: Number(e.target.value) })}
                  />
                </FormField>
                <FormField label="Trẻ em">
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={metaForm.children}
                    onChange={e => setMetaForm({ ...metaForm, children: Number(e.target.value) })}
                  />
                </FormField>
              </div>
              <FormField label="Ngân sách (VND)">
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={metaForm.budget}
                  onChange={e => setMetaForm({ ...metaForm, budget: Number(e.target.value) })}
                />
              </FormField>
              <FormField label="Ghi chú">
                <textarea
                  value={metaForm.note}
                  onChange={e => setMetaForm({ ...metaForm, note: e.target.value })}
                />
              </FormField>
              <div className="mt-2 flex justify-end gap-2">
                <Button type="button" variant="secondary" onClick={() => setMetaForm(null)}>
                  Hủy
                </Button>
                <Button type="submit">Áp dụng vào bản nháp</Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Alert Dialog chặn rời trang khi còn thay đổi chưa lưu */}
      <Dialog
        open={exitBlocker.state === 'blocked'}
        onOpenChange={open => {
          if (!open) exitBlocker.reset()
        }}
      >
        <DialogContent
          title="Bạn có thay đổi chưa lưu"
          description="Lịch trình hiện đang ở chế độ bản nháp. Bạn muốn lưu lại hay hủy bỏ các thay đổi trước khi rời khỏi trang?"
        >
          <div className="mt-2 flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              disabled={savingPlan}
              onClick={() => exitBlocker.reset()}
            >
              Ở lại chỉnh sửa
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={savingPlan}
              onClick={() => {
                clearDraft()
                exitBlocker.proceed()
              }}
            >
              Hủy thay đổi & thoát
            </Button>
            <Button
              type="button"
              disabled={savingPlan}
              className="bg-[#1E3A5F] hover:bg-[#294E7B]"
              onClick={async () => {
                const saved = await handleSavePlan(false)
                if (saved) exitBlocker.proceed()
                else exitBlocker.reset()
              }}
            >
              {savingPlan ? 'Đang lưu...' : 'Lưu & thoát'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
