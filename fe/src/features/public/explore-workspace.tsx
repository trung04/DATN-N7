import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  List,
  Map as MapIcon,
  MessageSquareText,
  Plus,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { EmptyState, ErrorState, LoadingState } from '@/components/common'
import { Pagination } from '@/components/pagination'
import { TravelAssistantChatPanel } from '@/features/ai-assistant/chat-panel'
import { ExplorePoiCard } from '@/features/ai-assistant/explore-poi-card'
import { PoiResultsMap } from '@/features/ai-assistant/poi-results-map'
import type {
  AssistantMessage,
  ExplorePoiItem,
  ExploreResultTurn,
} from '@/features/ai-assistant/types'
import {
  useMyPreference,
  usePreferenceOptions,
  usePublicPlaceOptions,
  usePublicPlaces,
} from '@/hooks/data'
import { readPage, readPageSize } from '@/lib/pagination'
import { usePagination } from '@/lib/use-pagination'
import { errorMessage, uid } from '@/lib/utils'
import { isMock, repo } from '@/services'
import { useSession } from '@/stores/session'
import type { Destination, TravelRecommendation } from '@/types/domain'

const EXPLORE_QUICK_CHIPS = [
  'Đà Nẵng đi đâu chơi?',
  'Quán ăn hải sản ngon',
  'Điểm ngắm hoàng hôn đẹp',
]
const MAX_COLLAPSED_PREF_CHIPS = 6

function destinationToPoi(item: Destination): ExplorePoiItem {
  return {
    id: item.id,
    type: 'destination',
    name: item.name,
    city: item.city,
    address: item.region,
    category: item.category,
    lat: item.lat ?? null,
    lng: item.lng ?? null,
    rating: item.rating ?? null,
    reviewCount: item.reviewCount ?? 0,
    image: item.image ?? null,
    price: item.price,
    description: item.description,
    tags: item.tags,
  }
}

function recommendationToPoi(item: TravelRecommendation): ExplorePoiItem {
  return {
    id: item.id,
    type: item.type,
    name: item.name,
    city: item.city,
    address: item.address ?? null,
    category:
      item.category ??
      (item.type === 'hotel'
        ? 'Khách sạn'
        : item.type === 'restaurant'
          ? 'Nhà hàng'
          : 'Điểm tham quan'),
    lat: item.lat ?? null,
    lng: item.lng ?? null,
    rating: item.rating ?? null,
    reviewCount: item.reviewCount ?? 0,
    image: item.image ?? null,
    price: item.price,
    description: item.description,
    reason: item.reason,
    tags: item.tags,
    rawRecommendation: item,
  }
}

export function ExploreWorkspacePage() {
  const user = useSession(s => s.user)
  const setPlannerSeedPois = useSession(s => s.setPlannerSeedPois)
  const navigate = useNavigate()

  const [params, setParams] = useSearchParams()
  const latestParams = useRef(params)
  useLayoutEffect(() => {
    latestParams.current = params
  }, [params])

  const requestedPage = readPage(params)
  const defaultPageSize = 10
  const requestedSize = readPageSize(params, defaultPageSize)
  const q = params.get('q')?.trim() ?? ''
  const city = params.get('city') ?? ''
  const category = params.get('category') ?? ''
  const searchEnabled = Boolean(q) && !isMock
  const selectedSort = params.get('sort')
  const sort =
    selectedSort === 'rating' || selectedSort === 'name'
      ? selectedSort
      : searchEnabled
        ? 'relevance'
        : 'name'
  const [draftKeyword, setDraftKeyword] = useState<{ query: string; value: string } | null>(null)
  const keyword = draftKeyword?.query === q ? draftKeyword.value : q

  const places = usePublicPlaces({
    page: requestedPage,
    limit: requestedSize,
    search: q || undefined,
    city: city || undefined,
    categoryCode: category || undefined,
    sortBy: sort === 'rating' ? 'averageRating' : 'name',
    sortOrder: sort === 'rating' ? 'DESC' : 'ASC',
    ...(sort === 'relevance' && { relevance: true }),
  })
  const options = usePublicPlaceOptions()
  const myPreferenceQuery = useMyPreference()
  const preferenceOptionsQuery = usePreferenceOptions()
  const { page, size, setPage, setSize } = usePagination(
    places.data?.meta.total,
    defaultPageSize,
  )

  const [viewMode, setViewMode] = useState<'catalog' | 'ai'>('catalog')
  const [mobileTab, setMobileTab] = useState<'chat' | 'list' | 'map'>('list')
  const [mapExpanded, setMapExpanded] = useState(false)
  const [filtersOpen, setFiltersOpen] = useState(true)

  const [conversationId, setConversationId] = useState<string | undefined>(undefined)
  const [usePreferences, setUsePreferences] = useState(true)
  const [exploreTagOverrides, setExploreTagOverrides] = useState<Record<string, boolean>>({})
  const [showAllPreferenceTags, setShowAllPreferenceTags] = useState(false)
  const [messages, setMessages] = useState<AssistantMessage[]>([])
  const [turns, setTurns] = useState<ExploreResultTurn[]>([])
  const [activeTurnId, setActiveTurnId] = useState<string | null>(null)
  const [chatBusy, setChatBusy] = useState(false)

  const savedPreferenceNames = useMemo(() => {
    const pref = myPreferenceQuery.data?.preference
    if (!pref) return []
    return [
      ...new Set(
        [...pref.categories, ...pref.topics]
          .map(item => item.name.trim())
          .filter(Boolean),
      ),
    ]
  }, [myPreferenceQuery.data?.preference])

  const savedPreferenceSet = useMemo(
    () => new Set(savedPreferenceNames),
    [savedPreferenceNames],
  )

  const allPreferenceTags = useMemo(() => {
    const sourceCategories =
      preferenceOptionsQuery.data?.categories ?? options.data?.categories ?? []
    const sourceTopics =
      preferenceOptionsQuery.data?.topics ?? options.data?.topics ?? []
    const names = new Set<string>()
    for (const name of savedPreferenceNames) names.add(name)
    for (const item of [...sourceCategories, ...sourceTopics]) {
      const trimmed = item.name.trim()
      if (trimmed) names.add(trimmed)
    }
    return [...names]
      .map(name => ({ name, saved: savedPreferenceSet.has(name) }))
      .sort((a, b) => {
        if (a.saved !== b.saved) return a.saved ? -1 : 1
        return a.name.localeCompare(b.name, 'vi')
      })
  }, [
    options.data?.categories,
    options.data?.topics,
    preferenceOptionsQuery.data?.categories,
    preferenceOptionsQuery.data?.topics,
    savedPreferenceNames,
    savedPreferenceSet,
  ])

  const isPreferenceSelected = (name: string) => {
    if (Object.prototype.hasOwnProperty.call(exploreTagOverrides, name)) {
      return Boolean(exploreTagOverrides[name])
    }
    return user?.role === 'tourist' && usePreferences && savedPreferenceSet.has(name)
  }

  const selectedExplorePreferences = useMemo(
    () =>
      allPreferenceTags
        .filter(tag => {
          if (Object.prototype.hasOwnProperty.call(exploreTagOverrides, tag.name)) {
            return Boolean(exploreTagOverrides[tag.name])
          }
          return user?.role === 'tourist' && usePreferences && tag.saved
        })
        .map(tag => tag.name),
    [allPreferenceTags, exploreTagOverrides, usePreferences, user?.role],
  )

  const orderedPreferenceTags = useMemo(
    () =>
      [...allPreferenceTags].sort((a, b) => {
        const aSelected = selectedExplorePreferences.includes(a.name)
        const bSelected = selectedExplorePreferences.includes(b.name)
        if (aSelected !== bSelected) return aSelected ? -1 : 1
        if (a.saved !== b.saved) return a.saved ? -1 : 1
        return a.name.localeCompare(b.name, 'vi')
      }),
    [allPreferenceTags, selectedExplorePreferences],
  )

  const visiblePreferenceTags = showAllPreferenceTags
    ? orderedPreferenceTags
    : orderedPreferenceTags.slice(0, MAX_COLLAPSED_PREF_CHIPS)
  const hiddenPreferenceCount = Math.max(
    0,
    orderedPreferenceTags.length - MAX_COLLAPSED_PREF_CHIPS,
  )

  const toggleExplorePreferenceTag = (name: string) => {
    const currentlySelected = isPreferenceSelected(name)
    setExploreTagOverrides(previous => ({ ...previous, [name]: !currentlySelected }))
  }

  const handleToggleSavedPreferences = (checked: boolean) => {
    setUsePreferences(checked)
    setExploreTagOverrides(previous => {
      const next = { ...previous }
      for (const name of savedPreferenceNames) {
        delete next[name]
      }
      return next
    })
  }

  const [activePoiId, setActivePoiId] = useState<string | null>(null)
  const [hoveredPoiId, setHoveredPoiId] = useState<string | null>(null)
  const [selectedPlannerIds, setSelectedPlannerIds] = useState<string[]>([])
  const [loginPromptOpen, setLoginPromptOpen] = useState(false)
  const [pendingPlannerUrl, setPendingPlannerUrl] = useState('/ai/trip-planner')

  const listContainerRef = useRef<HTMLDivElement>(null)

  const updateFilter = (key: string, value: string) => {
    const next = new URLSearchParams(latestParams.current)
    if (value) next.set(key, value)
    else next.delete(key)
    next.delete('page')
    latestParams.current = next
    setParams(next)
    setViewMode('catalog')
  }

  const resetFilters = () => {
    setDraftKeyword(null)
    latestParams.current = new URLSearchParams()
    setParams(latestParams.current)
    setViewMode('catalog')
  }

  const activeTurnIndex = useMemo(
    () => turns.findIndex(turn => turn.id === activeTurnId),
    [turns, activeTurnId],
  )
  const activeTurn = activeTurnIndex >= 0 ? turns[activeTurnIndex] : turns.at(-1) ?? null

  const catalogPois = useMemo(
    () => (places.data?.data ?? []).map(destinationToPoi),
    [places.data?.data],
  )
  const aiPois = useMemo(
    () => (activeTurn?.pois ?? []).map(recommendationToPoi),
    [activeTurn],
  )

  const visiblePois = viewMode === 'ai' && activeTurn ? aiPois : catalogPois

  const focusPoi = (poiId: string, scrollList = false) => {
    setActivePoiId(poiId)
    if (scrollList) {
      const target = listContainerRef.current?.querySelector<HTMLElement>(
        `[data-poi-id="${CSS.escape(poiId)}"]`,
      )
      target?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' })
    }
  }

  const sendChatMessage = async (text: string) => {
    const userMessage: AssistantMessage = {
      id: uid('msg'),
      role: 'user',
      text,
      createdAt: Date.now(),
    }
    setMessages(previous => [...previous, userMessage])
    setChatBusy(true)
    try {
      const isTourist = user?.role === 'tourist'
      const response =
        isTourist && !isMock
          ? await repo.chat({
              message: text,
              intent: 'recommendation',
              usePreferences: selectedExplorePreferences.length > 0,
              preferences: selectedExplorePreferences,
              ...(conversationId ? { conversationId } : {}),
            })
          : await repo.exploreChat({
              message: text,
              ...(selectedExplorePreferences.length > 0
                ? { preferences: selectedExplorePreferences }
                : {}),
              ...(conversationId ? { conversationId } : {}),
            })

      if (response.result.type !== 'recommendation') {
        throw new Error('Phản hồi gợi ý không hợp lệ.')
      }

      setConversationId(response.conversationId)
      const pois = response.result.pois
      let turnId: string | undefined

      if (pois.length > 0) {
        turnId = uid('turn')
        const nextTurn: ExploreResultTurn = {
          id: turnId,
          query: text,
          message: response.message,
          pois,
          degraded: response.degraded,
        }
        setTurns(previous => [...previous, nextTurn])
        setActiveTurnId(turnId)
        setViewMode('ai')
        setActivePoiId(pois[0]?.id ?? null)
        setSelectedPlannerIds([])
        setMobileTab('list')
      }

      setMessages(previous => [
        ...previous,
        {
          id: uid('msg'),
          role: 'assistant',
          text: response.message,
          createdAt: Date.now(),
          degraded: response.degraded,
          resultTurnId: turnId,
          resultLabel: turnId ? text : undefined,
          resultCount: turnId ? pois.length : undefined,
        },
      ])
    } catch (error) {
      setMessages(previous => [
        ...previous,
        {
          id: uid('msg'),
          role: 'assistant',
          text: errorMessage(error),
          createdAt: Date.now(),
          error: true,
        },
      ])
    } finally {
      setChatBusy(false)
    }
  }

  const resetChat = () => {
    setConversationId(undefined)
    setMessages([])
    setTurns([])
    setActiveTurnId(null)
    setSelectedPlannerIds([])
    setViewMode('catalog')
    setActivePoiId(null)
  }

  const togglePlannerSelection = (item: ExplorePoiItem) => {
    setSelectedPlannerIds(current =>
      current.includes(item.id)
        ? current.filter(id => id !== item.id)
        : [...current, item.id],
    )
  }

  const transferToAiPlanner = () => {
    const sourcePois =
      activeTurn?.pois.filter(poi => poi.type !== 'hotel') ?? []
    const chosen = selectedPlannerIds.length
      ? sourcePois.filter(poi => selectedPlannerIds.includes(poi.id))
      : sourcePois
    setPlannerSeedPois(chosen)

    const primaryCity = chosen[0]?.city ?? activeTurn?.pois[0]?.city ?? city
    const plannerUrl = primaryCity
      ? `/ai/trip-planner?city=${encodeURIComponent(primaryCity)}`
      : '/ai/trip-planner'

    if (!isMock && (!user || user.role !== 'tourist')) {
      setPendingPlannerUrl(plannerUrl)
      setLoginPromptOpen(true)
      return
    }
    navigate(plannerUrl)
  }

  const goTurn = (offset: number) => {
    if (!turns.length) return
    const currentIndex = activeTurnIndex >= 0 ? activeTurnIndex : turns.length - 1
    const nextTurn = turns[currentIndex + offset]
    if (!nextTurn) return
    setActiveTurnId(nextTurn.id)
    setViewMode('ai')
    setActivePoiId(nextTurn.pois[0]?.id ?? null)
    setSelectedPlannerIds([])
  }

  const gridClass = mapExpanded
    ? 'lg:grid-cols-[clamp(300px,24vw,360px)_minmax(0,1fr)]'
    : 'lg:grid-cols-[clamp(300px,24vw,360px)_minmax(0,1fr)_clamp(300px,28vw,430px)]'

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-slate-100">
      <div className="sticky top-16 z-20 flex items-center gap-1 border-b border-slate-200 bg-white px-3 py-2 lg:hidden">
        {(
          [
            ['chat', 'Trợ lý AI', MessageSquareText],
            ['list', `Địa điểm (${visiblePois.length})`, List],
            ['map', 'Bản đồ', MapIcon],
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
          gridClass
        }
      >
        {/* Cột trái: Khung chatbot hỏi đáp AI */}
        <div className={mobileTab === 'chat' ? 'block min-h-0' : 'hidden min-h-0 lg:block'}>
          <TravelAssistantChatPanel
            title="Trợ lý AI Khám phá"
            subtitle="Hỏi đáp & gợi ý địa điểm"
            quickChips={EXPLORE_QUICK_CHIPS}
            messages={messages}
            busy={chatBusy}
            activeResultTurnId={viewMode === 'ai' ? activeTurn?.id ?? null : null}
            onSend={sendChatMessage}
            onReset={resetChat}
            onOpenResultTurn={turnId => {
              setActiveTurnId(turnId)
              setViewMode('ai')
              setMapExpanded(false)
              setMobileTab('list')
            }}
            headerAddon={
              <div className="space-y-2.5">
                {user?.role === 'tourist' ? (
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                      <input
                        type="checkbox"
                        className="!m-0 !h-3.5 !w-3.5 !min-h-0 accent-[#1E3A5F]"
                        checked={usePreferences}
                        onChange={event =>
                          handleToggleSavedPreferences(event.target.checked)
                        }
                      />
                      <span>Sử dụng sở thích đã lưu</span>
                    </label>
                    <span className="shrink-0 text-[11px] text-slate-500">
                      {selectedExplorePreferences.length > 0
                        ? `${selectedExplorePreferences.length} đã chọn`
                        : 'Chỉ áp dụng tại đây'}
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
                    <span>Hỏi gợi ý miễn phí, không cần đăng nhập</span>
                    <Link
                      to={'/dang-nhap?returnTo=' + encodeURIComponent('/explore')}
                      className="shrink-0 font-semibold text-[#1E3A5F] hover:underline"
                    >
                      Đăng nhập
                    </Link>
                  </div>
                )}

                {orderedPreferenceTags.length > 0 && (
                  <div>
                    <div
                      aria-label="Tag sở thích cho trang khám phá"
                      className={
                        'flex flex-wrap gap-1.5 ' +
                        (showAllPreferenceTags ? 'max-h-36 overflow-y-auto pr-1' : '')
                      }
                    >
                      {visiblePreferenceTags.map(tag => {
                        const selected = isPreferenceSelected(tag.name)
                        return (
                          <button
                            key={tag.name}
                            type="button"
                            aria-pressed={selected}
                            title={
                              tag.saved
                                ? 'Sở thích đã lưu · Bấm để bật/tắt riêng cho trang Khám phá'
                                : 'Bấm để áp dụng tạm thời cho trang Khám phá'
                            }
                            onClick={() => toggleExplorePreferenceTag(tag.name)}
                            className={
                              'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition ' +
                              (selected
                                ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white'
                                : 'border-slate-300 bg-white text-slate-700 hover:border-[#1E3A5F] hover:bg-[#EAF0F6] hover:text-[#1E3A5F]')
                            }
                          >
                            {selected ? <Check size={11} /> : <Plus size={11} />}
                            <span>{tag.name}</span>
                          </button>
                        )
                      })}

                      {hiddenPreferenceCount > 0 && !showAllPreferenceTags && (
                        <button
                          type="button"
                          aria-label={`Hiển thị thêm ${hiddenPreferenceCount} tag sở thích`}
                          aria-expanded={false}
                          onClick={() => setShowAllPreferenceTags(true)}
                          className="inline-flex items-center gap-0.5 rounded-full border border-dashed border-[#1E3A5F]/60 bg-[#EAF0F6]/70 px-2.5 py-1 text-[11px] font-semibold text-[#1E3A5F] transition hover:bg-[#EAF0F6]"
                        >
                          <Plus size={12} />
                          <span>{hiddenPreferenceCount}</span>
                        </button>
                      )}

                      {hiddenPreferenceCount > 0 && showAllPreferenceTags && (
                        <button
                          type="button"
                          aria-expanded={true}
                          onClick={() => setShowAllPreferenceTags(false)}
                          className="inline-flex items-center rounded-full border border-slate-300 bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600 transition hover:bg-slate-200"
                        >
                          Thu gọn
                        </button>
                      )}
                    </div>
                    <p className="mt-1.5 text-[11px] text-slate-500">
                      Chọn tag chỉ áp dụng cho phiên Khám phá, không thay đổi hồ sơ sở thích.
                    </p>
                  </div>
                )}
              </div>
            }
          />
        </div>

        {/* Cột giữa: Danh sách POI (Kết quả AI hoặc Danh mục) */}
        {!mapExpanded && (
          <section
            aria-label="Danh sách địa điểm"
            className={
              (mobileTab === 'list' ? 'flex' : 'hidden lg:flex') +
              ' min-h-[540px] min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:h-full lg:min-h-0'
            }
          >
            <header className="shrink-0 border-b border-slate-200 px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                {viewMode === 'ai' && activeTurn ? (
                  <div className="flex min-w-0 items-center gap-2">
                    <div className="flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-xs text-slate-600">
                      <button
                        type="button"
                        aria-label="Kết quả trước"
                        disabled={activeTurnIndex <= 0}
                        onClick={() => goTurn(-1)}
                        className="rounded-full p-0.5 hover:bg-slate-200 disabled:opacity-35"
                      >
                        <ChevronLeft size={14} />
                      </button>
                      <span className="px-1 font-semibold tabular-nums">
                        {activeTurnIndex + 1} / {turns.length}
                      </span>
                      <button
                        type="button"
                        aria-label="Kết quả tiếp theo"
                        disabled={activeTurnIndex >= turns.length - 1}
                        onClick={() => goTurn(1)}
                        className="rounded-full p-0.5 hover:bg-slate-200 disabled:opacity-35"
                      >
                        <ChevronRight size={14} />
                      </button>
                    </div>
                    <h1 className="truncate text-base font-bold text-slate-900">
                      Kết quả cho &ldquo;{activeTurn.query}&rdquo;
                    </h1>
                  </div>
                ) : (
                  <div className="min-w-0">
                    <h1 className="flex items-center gap-2 text-base font-bold text-slate-900">
                      <Compass size={18} className="text-[#1E3A5F]" />
                      Khám phá điểm đến
                    </h1>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Tìm địa điểm theo khu vực, loại hình hoặc hỏi trực tiếp trợ lý AI bên trái.
                    </p>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  {turns.length > 0 && (
                    <div className="inline-flex rounded-full border border-slate-200 bg-slate-100 p-0.5 text-xs">
                      <button
                        type="button"
                        onClick={() => setViewMode('ai')}
                        className={
                          'rounded-full px-2.5 py-1 font-semibold transition ' +
                          (viewMode === 'ai'
                            ? 'bg-[#1E3A5F] text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900')
                        }
                      >
                        Gợi ý AI ({aiPois.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode('catalog')}
                        className={
                          'rounded-full px-2.5 py-1 font-semibold transition ' +
                          (viewMode === 'catalog'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900')
                        }
                      >
                        Danh mục
                      </button>
                    </div>
                  )}

                  {viewMode === 'ai' && activeTurn && aiPois.length > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={transferToAiPlanner}
                      className="rounded-full bg-[#1E3A5F] px-3.5 text-xs font-semibold hover:bg-[#294e7b]"
                    >
                      <Sparkles size={14} />
                      {selectedPlannerIds.length > 0
                        ? `Lập lịch trình (${selectedPlannerIds.length} điểm)`
                        : 'Lập lịch trình với AI'}
                      <ArrowRight size={14} />
                    </Button>
                  )}

                  {viewMode === 'catalog' && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="text-xs text-slate-600"
                      onClick={() => setFiltersOpen(open => !open)}
                    >
                      <SlidersHorizontal size={14} />
                      {filtersOpen ? 'Ẩn bộ lọc' : 'Bộ lọc'}
                    </Button>
                  )}
                </div>
              </div>

              {viewMode === 'catalog' && filtersOpen && (
                <div className="mt-3 grid gap-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] p-3 sm:grid-cols-2 xl:grid-cols-[1.6fr_1fr_1fr_1fr]">
                  <form
                    onSubmit={event => {
                      event.preventDefault()
                      setDraftKeyword(null)
                      updateFilter('q', keyword.trim())
                    }}
                    className="flex items-end gap-1.5 sm:col-span-2 xl:col-span-1"
                  >
                    <label className="min-w-0 flex-1 text-xs font-medium text-slate-700">
                      Tìm địa điểm
                      <input
                        placeholder="Ví dụ: nơi ngắm hoàng hôn"
                        value={keyword}
                        maxLength={200}
                        onChange={event =>
                          setDraftKeyword({ query: q, value: event.target.value })
                        }
                        className="!mt-1 !h-9 !text-xs"
                      />
                    </label>
                    <Button type="submit" size="sm" className="h-9">
                      Tìm
                    </Button>
                  </form>

                  <label className="text-xs font-medium text-slate-700">
                    Thành phố
                    <select
                      value={city}
                      onChange={event => updateFilter('city', event.target.value)}
                      className="!mt-1 !h-9 !text-xs"
                    >
                      <option value="">Tất cả</option>
                      {(options.data?.cities ?? []).map(value => (
                        <option key={value} value={value}>
                          {value}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="text-xs font-medium text-slate-700">
                    Loại hình
                    <select
                      value={category}
                      onChange={event => updateFilter('category', event.target.value)}
                      className="!mt-1 !h-9 !text-xs"
                    >
                      <option value="">Tất cả</option>
                      {(options.data?.categories ?? []).map(option => (
                        <option key={option.code} value={option.code}>
                          {option.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="text-xs font-medium text-slate-700">
                    Sắp xếp
                    <select
                      value={sort}
                      onChange={event => updateFilter('sort', event.target.value)}
                      className="!mt-1 !h-9 !text-xs"
                    >
                      {searchEnabled && <option value="relevance">Phù hợp nhất</option>}
                      <option value="name">Tên A–Z</option>
                      <option value="rating">Đánh giá cao</option>
                    </select>
                  </label>
                </div>
              )}
            </header>

            <div
              ref={listContainerRef}
              className="min-h-0 flex-1 overflow-y-auto px-4 py-4 [scrollbar-gutter:stable]"
            >
              {viewMode === 'ai' && activeTurn ? (
                aiPois.length > 0 ? (
                  <div className="space-y-3">
                    {aiPois.map((poi, index) => (
                      <ExplorePoiCard
                        key={`${poi.type}-${poi.id}`}
                        index={index}
                        item={poi}
                        active={activePoiId === poi.id}
                        showPlannerSelect
                        selectedForPlanner={selectedPlannerIds.includes(poi.id)}
                        onTogglePlannerSelect={togglePlannerSelection}
                        onHover={setHoveredPoiId}
                        onSelect={item => {
                          focusPoi(item.id)
                          if (window.innerWidth < 1024) setMobileTab('map')
                        }}
                      />
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    title="Chưa có địa điểm phù hợp"
                    description="Thử mô tả rõ hơn về thành phố hoặc trải nghiệm bạn muốn tìm."
                  />
                )
              ) : (
                <>
                  {places.isFetching && !places.isLoading && (
                    <p role="status" className="mb-3 text-xs text-slate-600">
                      Đang cập nhật kết quả…
                    </p>
                  )}
                  {searchEnabled &&
                    !places.isFetching &&
                    !places.error &&
                    places.data?.searchMode === 'keyword' && (
                      <p role="status" className="mb-3 text-xs text-slate-600">
                        Đang hiển thị kết quả theo từ khóa.
                      </p>
                    )}

                  {places.isLoading ? (
                    <LoadingState />
                  ) : places.error ? (
                    <ErrorState
                      message={errorMessage(places.error)}
                      retry={() => {
                        void places.refetch()
                      }}
                    />
                  ) : catalogPois.length > 0 ? (
                    <>
                      <div className="space-y-3">
                        {catalogPois.map((poi, index) => (
                          <ExplorePoiCard
                            key={poi.id}
                            index={(page - 1) * size + index}
                            item={poi}
                            active={activePoiId === poi.id}
                            onHover={setHoveredPoiId}
                            onSelect={item => {
                              focusPoi(item.id)
                              if (window.innerWidth < 1024) setMobileTab('map')
                            }}
                          />
                        ))}
                      </div>
                      <Pagination
                        page={page}
                        size={size}
                        total={places.data?.meta.total ?? 0}
                        onPageChange={setPage}
                        onSizeChange={setSize}
                      />
                    </>
                  ) : (
                    <EmptyState
                      title="Không tìm thấy điểm đến"
                      description="Thử đổi từ khóa, bỏ bớt bộ lọc hoặc hỏi trợ lý AI bên trái."
                      action={
                        <Button variant="secondary" onClick={resetFilters}>
                          Xóa bộ lọc
                        </Button>
                      }
                    />
                  )}
                </>
              )}
            </div>
          </section>
        )}

        {/* Cột phải: Bản đồ vị trí POI */}
        <div className={mobileTab === 'map' ? 'block min-h-0' : 'hidden min-h-0 lg:block'}>
          <PoiResultsMap
            items={visiblePois}
            activeId={activePoiId}
            hoveredId={hoveredPoiId}
            expanded={mapExpanded}
            onToggleExpand={() => setMapExpanded(current => !current)}
            onSelectPoi={poiId => {
              focusPoi(poiId, true)
              if (mapExpanded) setMapExpanded(false)
            }}
          />
        </div>
      </div>

      <Dialog open={loginPromptOpen} onOpenChange={setLoginPromptOpen}>
        <DialogContent
          title="Đăng nhập để lập lịch trình với AI"
          description="Tính năng tạo lịch trình bằng AI yêu cầu tài khoản du khách. Các địa điểm gợi ý của bạn đã được giữ lại."
        >
          <div className="mt-2 flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setLoginPromptOpen(false)}
            >
              Để sau
            </Button>
            <Button asChild>
              <Link
                to={'/dang-nhap?returnTo=' + encodeURIComponent(pendingPlannerUrl)}
              >
                Đăng nhập ngay
                <ArrowRight size={15} />
              </Link>
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
