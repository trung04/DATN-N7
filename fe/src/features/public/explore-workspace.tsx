import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Compass,
  List,
  Map as MapIcon,
  MessageSquareText,
  Plus,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { EmptyState, ErrorState, LoadingState } from '@/components/common'
import { Pagination } from '@/components/pagination'
import { TravelAssistantChatPanel } from '@/features/ai-assistant/chat-panel'
import { ExplorePoiCard } from '@/features/ai-assistant/explore-poi-card'
import { PoiResultsMap } from '@/features/ai-assistant/poi-results-map'
import {
  formatPoiCategory,
  type AssistantMessage,
  type ExplorePoiItem,
  type ExploreResultTurn,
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
import { useExploreChatStore } from '@/stores/explore-chat'
import { useSession } from '@/stores/session'
import type { Destination, TravelRecommendation } from '@/types/domain'

const EXPLORE_QUICK_CHIPS = [
  'Đà Nẵng đi đâu chơi?',
  'Quán ăn hải sản ngon',
  'Điểm ngắm hoàng hôn đẹp',
]

function destinationToPoi(item: Destination): ExplorePoiItem {
  return {
    id: item.id,
    type: 'destination',
    name: item.name,
    city: item.city,
    address: item.region,
    category: formatPoiCategory(item.category, 'destination'),
    lat: item.lat ?? null,
    lng: item.lng ?? null,
    rating: item.rating ?? null,
    reviewCount: item.reviewCount ?? 0,
    image: item.image ?? null,
    openingHours: item.openingHours ?? null,
    estimatedVisitDurationMinutes: item.estimatedVisitDurationMinutes ?? null,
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
    category: formatPoiCategory(item.category, item.type),
    lat: item.lat ?? null,
    lng: item.lng ?? null,
    rating: item.rating ?? null,
    reviewCount: item.reviewCount ?? 0,
    image: item.image ?? null,
    openingHours: item.openingHours ?? null,
    bestVisitTimes: item.bestVisitTimes ?? [],
    estimatedVisitDurationMinutes: item.estimatedVisitDurationMinutes ?? null,
    price: item.price,
    description: item.description,
    tags: item.tags,
    rawRecommendation: item,
  }
}

export function ExploreWorkspacePage() {
  const user = useSession(s => s.user)
  const setPlannerSeedPois = useSession(s => s.setPlannerSeedPois)
  const navigate = useNavigate()

  const ownerKey = user?.id ?? 'guest'
  const syncOwner = useExploreChatStore(s => s.syncOwner)
  const chatOpen = useExploreChatStore(s => s.chatOpen)
  const setChatOpen = useExploreChatStore(s => s.setChatOpen)
  const mapOpen = useExploreChatStore(s => s.mapOpen)
  const setMapOpen = useExploreChatStore(s => s.setMapOpen)
  const viewMode = useExploreChatStore(s => s.viewMode)
  const setViewMode = useExploreChatStore(s => s.setViewMode)
  const conversationId = useExploreChatStore(s => s.conversationId)
  const setConversationId = useExploreChatStore(s => s.setConversationId)
  const messages = useExploreChatStore(s => s.messages)
  const appendMessage = useExploreChatStore(s => s.appendMessage)
  const turns = useExploreChatStore(s => s.turns)
  const addTurn = useExploreChatStore(s => s.addTurn)
  const activeTurnId = useExploreChatStore(s => s.activeTurnId)
  const setActiveTurnId = useExploreChatStore(s => s.setActiveTurnId)
  const activePoiId = useExploreChatStore(s => s.activePoiId)
  const setActivePoiId = useExploreChatStore(s => s.setActivePoiId)
  const selectedPlannerIds = useExploreChatStore(s => s.selectedPlannerIds)
  const setSelectedPlannerIds = useExploreChatStore(s => s.setSelectedPlannerIds)
  const togglePlannerId = useExploreChatStore(s => s.togglePlannerId)
  const usePreferences = useExploreChatStore(s => s.usePreferences)
  const setUsePreferences = useExploreChatStore(s => s.setUsePreferences)
  const exploreTagOverrides = useExploreChatStore(s => s.exploreTagOverrides)
  const setExploreTagOverrides = useExploreChatStore(s => s.setExploreTagOverrides)
  const resetConversation = useExploreChatStore(s => s.resetConversation)

  useEffect(() => {
    syncOwner(ownerKey)
  }, [ownerKey, syncOwner])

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

  const [mobileTab, setMobileTab] = useState<'chat' | 'list' | 'map'>('list')
  const [mapExpanded, setMapExpanded] = useState(false)
  const [filtersOpen, setFiltersOpen] = useState(true)
  const [tagPopoverOpen, setTagPopoverOpen] = useState(false)
  const [chatBusy, setChatBusy] = useState(false)
  const [hoveredPoiId, setHoveredPoiId] = useState<string | null>(null)
  const [loginPromptOpen, setLoginPromptOpen] = useState(false)
  const [pendingPlannerUrl, setPendingPlannerUrl] = useState('/ai/trip-planner')

  const listContainerRef = useRef<HTMLDivElement>(null)
  const tagPopoverRef = useRef<HTMLDivElement>(null)
  const requestSeqRef = useRef(0)

  useEffect(() => {
    if (!tagPopoverOpen) return
    const onPointerDown = (event: MouseEvent) => {
      if (tagPopoverRef.current && !tagPopoverRef.current.contains(event.target as Node)) {
        setTagPopoverOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setTagPopoverOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [tagPopoverOpen])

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

  const toggleExplorePreferenceTag = (name: string) => {
    const currentlySelected = isPreferenceSelected(name)
    setExploreTagOverrides(previous => ({ ...previous, [name]: !currentlySelected }))
  }

  const clearExplorePreferences = () => {
    setUsePreferences(false)
    setExploreTagOverrides({})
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

  const updateFilter = (key: string, value: string) => {
    const next = new URLSearchParams(latestParams.current)
    if (value) next.set(key, value)
    else next.delete(key)
    next.delete('page')
    latestParams.current = next
    setParams(next)
    setActivePoiId(null)
    setViewMode('catalog')
  }

  const resetFilters = () => {
    setDraftKeyword(null)
    latestParams.current = new URLSearchParams()
    setParams(latestParams.current)
    setActivePoiId(null)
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
    if (!mapOpen && window.innerWidth >= 1024) {
      setMapOpen(true)
    }
    if (scrollList) {
      const target = listContainerRef.current?.querySelector<HTMLElement>(
        `[data-poi-id="${CSS.escape(poiId)}"]`,
      )
      target?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' })
    }
  }

  const sendChatMessage = async (text: string) => {
    const requestSeq = ++requestSeqRef.current
    const userMessage: AssistantMessage = {
      id: uid('msg'),
      role: 'user',
      text,
      createdAt: Date.now(),
    }
    appendMessage(userMessage)
    setChatBusy(true)
    setTagPopoverOpen(false)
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

      if (requestSeq !== requestSeqRef.current) return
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
        addTurn(nextTurn)
        setMobileTab('list')
      }

      appendMessage({
        id: uid('msg'),
        role: 'assistant',
        text: response.message,
        createdAt: Date.now(),
        degraded: response.degraded,
        resultTurnId: turnId,
        resultLabel: turnId ? text : undefined,
        resultCount: turnId ? pois.length : undefined,
      })
    } catch (error) {
      if (requestSeq !== requestSeqRef.current) return
      appendMessage({
        id: uid('msg'),
        role: 'assistant',
        text: errorMessage(error),
        createdAt: Date.now(),
        error: true,
      })
    } finally {
      if (requestSeq === requestSeqRef.current) setChatBusy(false)
    }
  }

  const resetChat = () => {
    requestSeqRef.current += 1
    setChatBusy(false)
    setTagPopoverOpen(false)
    resetConversation()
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
    setActivePoiId(null)
    setSelectedPlannerIds([])
  }

  const bothPanelsOpen = chatOpen && mapOpen
  const effectiveMapExpanded = mapOpen && mapExpanded
  const cardLayout: 'grid' | 'row' = bothPanelsOpen ? 'row' : 'grid'
  const cardGridClass = bothPanelsOpen
    ? 'space-y-3'
    : chatOpen || mapOpen
      ? 'grid gap-4 sm:grid-cols-2'
      : 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3'

  const desktopGridClass = effectiveMapExpanded
    ? chatOpen
      ? 'lg:grid-cols-[clamp(300px,24vw,360px)_minmax(0,1fr)]'
      : 'lg:grid-cols-[minmax(0,1fr)]'
    : chatOpen && mapOpen
      ? 'lg:grid-cols-[clamp(300px,24vw,360px)_minmax(0,1fr)_clamp(300px,28vw,430px)]'
      : chatOpen
        ? 'lg:grid-cols-[clamp(310px,25vw,370px)_minmax(0,1fr)]'
        : mapOpen
          ? 'lg:grid-cols-[minmax(0,1fr)_clamp(340px,36vw,500px)]'
          : 'lg:grid-cols-[minmax(0,1fr)]'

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
          desktopGridClass
        }
      >
        {/* Cột trái: Khung chatbot hỏi đáp AI (ẩn/hiện theo toggle chatOpen trên desktop) */}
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
            title="Trợ lý AI Khám phá"
            subtitle="Hỏi đáp & gợi ý địa điểm"
            quickChips={EXPLORE_QUICK_CHIPS}
            messages={messages}
            busy={chatBusy}
            activeResultTurnId={viewMode === 'ai' ? activeTurn?.id ?? null : null}
            onSend={sendChatMessage}
            onReset={resetChat}
            onClose={() => setChatOpen(false)}
            onOpenResultTurn={turnId => {
              setActiveTurnId(turnId)
              setViewMode('ai')
              setMapExpanded(false)
              setMobileTab('list')
            }}
            headerAddon={
              <div ref={tagPopoverRef} className="relative">
                <div className="flex items-center justify-between gap-2">
                  {user?.role === 'tourist' ? (
                    <label className="flex min-w-0 cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-700">
                      <input
                        type="checkbox"
                        className="!m-0 !h-3.5 !w-3.5 !min-h-0 shrink-0 accent-[#1E3A5F]"
                        checked={usePreferences}
                        onChange={event =>
                          handleToggleSavedPreferences(event.target.checked)
                        }
                      />
                      <span className="truncate">Sở thích đã lưu</span>
                    </label>
                  ) : (
                    <Link
                      to={'/dang-nhap?returnTo=' + encodeURIComponent('/explore')}
                      className="truncate text-xs font-semibold text-[#1E3A5F] hover:underline"
                    >
                      Đăng nhập để lưu sở thích
                    </Link>
                  )}

                  {orderedPreferenceTags.length > 0 && (
                    <button
                      type="button"
                      aria-expanded={tagPopoverOpen}
                      aria-label="Chọn tag sở thích cho trang khám phá"
                      onClick={() => setTagPopoverOpen(open => !open)}
                      className={
                        'inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ' +
                        (selectedExplorePreferences.length > 0 || tagPopoverOpen
                          ? 'border-[#1E3A5F] bg-[#EAF0F6] text-[#1E3A5F]'
                          : 'border-slate-300 bg-white text-slate-700 hover:border-[#1E3A5F] hover:text-[#1E3A5F]')
                      }
                    >
                      <span>
                        {selectedExplorePreferences.length > 0
                          ? `Tag (${selectedExplorePreferences.length}/${orderedPreferenceTags.length})`
                          : `Tag (${orderedPreferenceTags.length})`}
                      </span>
                      <ChevronDown
                        size={12}
                        className={'transition-transform ' + (tagPopoverOpen ? 'rotate-180' : '')}
                      />
                    </button>
                  )}
                </div>

                {selectedExplorePreferences.length > 0 && !tagPopoverOpen && (
                  <div className="mt-1.5 flex items-center gap-1 overflow-x-auto pb-0.5 [scrollbar-width:none]">
                    {selectedExplorePreferences.slice(0, 3).map(name => (
                      <span
                        key={name}
                        className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#1E3A5F] px-2 py-0.5 text-[10px] font-medium text-white"
                      >
                        {name}
                        <button
                          type="button"
                          aria-label={`Bỏ tag ${name}`}
                          onClick={() => toggleExplorePreferenceTag(name)}
                          className="rounded-full hover:bg-white/20"
                        >
                          <X size={10} />
                        </button>
                      </span>
                    ))}
                    {selectedExplorePreferences.length > 3 && (
                      <button
                        type="button"
                        onClick={() => setTagPopoverOpen(true)}
                        className="shrink-0 rounded-full bg-[#EAF0F6] px-2 py-0.5 text-[10px] font-semibold text-[#1E3A5F]"
                      >
                        +{selectedExplorePreferences.length - 3}
                      </button>
                    )}
                  </div>
                )}

                {tagPopoverOpen && (
                  <div
                    role="dialog"
                    aria-label="Danh sách tag sở thích"
                    className="absolute left-0 right-0 top-full z-40 mt-2 rounded-xl border border-slate-200 bg-white p-3 shadow-xl"
                  >
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-800">
                        Tag sở thích ({orderedPreferenceTags.length})
                      </span>
                      {selectedExplorePreferences.length > 0 && (
                        <button
                          type="button"
                          onClick={clearExplorePreferences}
                          className="text-[11px] font-medium text-slate-500 hover:text-[#1E3A5F]"
                        >
                          Bỏ chọn tất cả
                        </button>
                      )}
                    </div>
                    <div className="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto pr-1">
                      {orderedPreferenceTags.map(tag => {
                        const selected = isPreferenceSelected(tag.name)
                        return (
                          <button
                            key={tag.name}
                            type="button"
                            aria-pressed={selected}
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
                    </div>
                    <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
                      <p className="text-[10px] text-slate-500">
                        Chỉ áp dụng cho phiên Khám phá, không lưu vào hồ sơ.
                      </p>
                      <Button
                        type="button"
                        size="sm"
                        className="h-7 rounded-full px-3 text-[11px]"
                        onClick={() => setTagPopoverOpen(false)}
                      >
                        Xong
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            }
          />
        </div>

        {/* Cột giữa: Grid / Danh sách POI */}
        {!effectiveMapExpanded && (
          <section
            aria-label="Danh sách địa điểm"
            className={
              (mobileTab === 'list' ? 'flex' : 'hidden lg:flex') +
              ' min-h-[540px] min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:h-full lg:min-h-0'
            }
          >
            <header className="shrink-0 border-b border-slate-200 px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  {viewMode === 'ai' && activeTurn ? (
                    <div className="flex min-w-0 items-center gap-2">
                      {turns.length > 1 && (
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
                      )}
                      <h1 className="truncate text-base font-bold text-slate-900">
                        Kết quả cho &ldquo;{activeTurn.query}&rdquo;
                      </h1>
                    </div>
                  ) : (
                    <div className="min-w-0">
                      <h1 className="flex items-center gap-1.5 text-base font-bold text-slate-900">
                        <Compass size={17} className="shrink-0 text-[#1E3A5F]" />
                        <span className="truncate">Khám phá điểm đến</span>
                      </h1>
                    </div>
                  )}
                </div>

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
              className="min-h-0 flex-1 overflow-y-auto px-4 pb-20 pt-4 [scrollbar-gutter:stable]"
            >
              {viewMode === 'ai' && activeTurn ? (
                aiPois.length > 0 ? (
                  <div className={cardGridClass}>
                    {aiPois.map((poi, index) => (
                      <ExplorePoiCard
                        key={`${poi.type}-${poi.id}`}
                        index={index}
                        item={poi}
                        layout={cardLayout}
                        active={activePoiId === poi.id}
                        showPlannerSelect
                        selectedForPlanner={selectedPlannerIds.includes(poi.id)}
                        onTogglePlannerSelect={item => togglePlannerId(item.id)}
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
                      <div className={cardGridClass}>
                        {catalogPois.map((poi, index) => (
                          <ExplorePoiCard
                            key={poi.id}
                            index={(page - 1) * size + index}
                            item={poi}
                            layout={cardLayout}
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
                      description="Thử đổi từ khóa, bỏ bớt bộ lọc hoặc mở Trợ lý AI để hỏi gợi ý."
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

        {/* Cột phải: Bản đồ vị trí POI (ẩn/hiện theo toggle mapOpen trên desktop) */}
        <div
          className={
            mobileTab === 'map'
              ? 'block min-h-0'
              : mapOpen
                ? 'hidden min-h-0 lg:block'
                : 'hidden min-h-0'
          }
        >
          <PoiResultsMap
            items={visiblePois}
            activeId={activePoiId}
            hoveredId={hoveredPoiId}
            onlyShowActiveMarker
            pinIndexOffset={viewMode === 'catalog' ? (page - 1) * size : 0}
            expanded={effectiveMapExpanded}
            onToggleExpand={() => setMapExpanded(current => !current)}
            onClose={() => {
              setMapOpen(false)
              setMapExpanded(false)
            }}
            onSelectPoi={poiId => {
              focusPoi(poiId, true)
              if (mapExpanded) setMapExpanded(false)
            }}
          />
        </div>
      </div>

      {/* Nút nổi ghim ở góc cuối bên trái: Mở khung Trợ lý AI */}
      {!chatOpen && (
        <button
          type="button"
          aria-label="Mở Trợ lý AI"
          onClick={() => setChatOpen(true)}
          className="fixed bottom-5 left-5 z-40 hidden items-center gap-2 rounded-full bg-[#1E3A5F] px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-[#1E3A5F]/30 ring-1 ring-white/20 transition-all hover:-translate-y-0.5 hover:bg-[#294E7B] lg:inline-flex"
        >
          <Sparkles size={16} />
          <span>Trợ lý AI</span>
          {turns.length > 0 && (
            <span className="rounded-full bg-white/20 px-1.5 py-0.5 text-[11px] font-bold leading-none text-white">
              {turns.length}
            </span>
          )}
        </button>
      )}

      {/* Nút nổi ghim ở góc cuối bên phải: Mở Bản đồ */}
      {!mapOpen && (
        <button
          type="button"
          aria-label="Mở Bản đồ"
          onClick={() => setMapOpen(true)}
          className="fixed bottom-5 right-5 z-40 hidden items-center gap-2 rounded-full bg-[#1E3A5F] px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-[#1E3A5F]/30 ring-1 ring-white/20 transition-all hover:-translate-y-0.5 hover:bg-[#294E7B] lg:inline-flex"
        >
          <MapIcon size={16} />
          <span>Bản đồ</span>
          {activePoiId && (
            <span
              aria-hidden="true"
              className="h-2 w-2 rounded-full bg-amber-300 ring-2 ring-[#1E3A5F]"
            />
          )}
        </button>
      )}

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
