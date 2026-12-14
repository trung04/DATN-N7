import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { List, Map as MapIcon, MessageSquareText, Search, Sparkles, X } from 'lucide-react'
import { AppErrorBoundary } from '@/app/error-boundary'
import { EmptyState, ErrorState, LoadingState } from '@/components/common'
import { Pagination } from '@/components/pagination'
import { workspacePaneClass } from '@/components/shared/workspace-layout'
import { WorkspaceGrid, WorkspaceMobileTabs } from '@/components/shared/workspace-shell'
import { Button } from '@/components/ui/button'
import { ExplorePoiCard } from '@/features/ai-assistant/explore-poi-card'
import type { ExplorePoiItem } from '@/features/ai-assistant/types'
import { useExploreRecommendations, useFavorites, usePublicPlaceOptions, usePublicPlaces } from '@/hooks/data'
import { readPage, readPageSize } from '@/lib/pagination'
import { usePagination } from '@/lib/use-pagination'
import { errorMessage, uid } from '@/lib/utils'
import { isMock, repo } from '@/services'
import { useExploreChatStore } from '@/stores/explore-chat'
import { useSession } from '@/stores/session'
import { destinationToPoi, recommendationToPoi } from './explore/explore-mappers'
import { ExploreRecommendationsPanel } from './explore/explore-recommendations-panel'
import { ExploreSearchHeader } from './explore/explore-search-header'

const LazyTravelAssistantChatPanel = lazy(() =>
  import('@/features/ai-assistant/chat-panel').then(m => ({ default: m.TravelAssistantChatPanel })),
)
const LazyPoiResultsMap = lazy(() =>
  import('@/features/ai-assistant/poi-results-map').then(m => ({ default: m.PoiResultsMap })),
)

const EXPLORE_CHAT_CHIPS = {
  recommendation: [
    'Gợi ý địa điểm biển và hải sản ở Đà Nẵng',
    'Chỗ yên tĩnh ngắm hoàng hôn ở Hội An',
    'Gợi ý điểm tham quan gia đình ở Huế',
  ],
  search: [
    'Tìm quán cà phê view đẹp gần biển Đà Nẵng',
    'Tìm bảo tàng hoặc di tích lịch sử mở cửa buổi chiều',
    'Tìm nhà hàng đặc sản địa phương ở Hội An',
  ],
} as const

export function ExploreWorkspacePage() {
  const user = useSession(s => s.user)
  const ownerKey = user?.id ?? 'guest'
  const syncOwner = useExploreChatStore(s => s.syncOwner)
  const chatOpen = useExploreChatStore(s => s.chatOpen)
  const setChatOpen = useExploreChatStore(s => s.setChatOpen)
  const mapOpen = useExploreChatStore(s => s.mapOpen)
  const setMapOpen = useExploreChatStore(s => s.setMapOpen)
  const viewMode = useExploreChatStore(s => s.viewMode)
  const setViewMode = useExploreChatStore(s => s.setViewMode)
  const discoveryMode = useExploreChatStore(s => s.discoveryMode)
  const setDiscoveryMode = useExploreChatStore(s => s.setDiscoveryMode)
  const conversationId = useExploreChatStore(s => s.conversationId)
  const setConversationId = useExploreChatStore(s => s.setConversationId)
  const chatMessages = useExploreChatStore(s => s.messages)
  const appendMessage = useExploreChatStore(s => s.appendMessage)
  const turns = useExploreChatStore(s => s.turns)
  const activeTurnId = useExploreChatStore(s => s.activeTurnId)
  const setActiveTurnId = useExploreChatStore(s => s.setActiveTurnId)
  const addTurn = useExploreChatStore(s => s.addTurn)
  const resetConversation = useExploreChatStore(s => s.resetConversation)
  const activePoiId = useExploreChatStore(s => s.activePoiId)
  const setActivePoiId = useExploreChatStore(s => s.setActivePoiId)

  useEffect(() => {
    syncOwner(ownerKey)
  }, [ownerKey, syncOwner])

  const [params, setParams] = useSearchParams()
  const latestParams = useRef(params)
  useLayoutEffect(() => {
    latestParams.current = params
  }, [params])

  const requestedPage = readPage(params)
  const defaultPageSize = 12
  const requestedSize = readPageSize(params, defaultPageSize)
  const q = params.get('q')?.trim() ?? ''
  const city = params.get('city') ?? ''
  const category = params.get('category') ?? ''
  const searchMode: 'keyword' | 'semantic' = params.get('mode') === 'semantic' ? 'semantic' : 'keyword'
  const semanticActive = searchMode === 'semantic' && Boolean(q) && !isMock
  const selectedSort = params.get('sort')
  const sort =
    selectedSort === 'rating' || selectedSort === 'name'
      ? selectedSort
      : semanticActive
        ? 'relevance'
        : 'name'

  const [draftKeyword, setDraftKeyword] = useState<{ query: string; value: string } | null>(null)
  const keyword = draftKeyword?.query === q ? draftKeyword.value : q

  const [selectedRecPrefs, setSelectedRecPrefs] = useState<string[]>([])
  const [excludePlaceIds, setExcludePlaceIds] = useState<string[]>([])
  const [recPanel, setRecPanel] = useState({ query: q, open: !q })
  const [recSlide, setRecSlide] = useState(0)
  const [chatBusy, setChatBusy] = useState(false)
  const chatReqSeqRef = useRef(0)
  if (recPanel.query !== q) {
    setRecPanel({ query: q, open: !q })
    setRecSlide(0)
  }

  const places = usePublicPlaces({
    page: requestedPage,
    limit: requestedSize,
    search: q || undefined,
    city: city || undefined,
    categoryCode: category || undefined,
    sortBy: sort === 'rating' ? 'averageRating' : 'name',
    sortOrder: sort === 'rating' ? 'DESC' : 'ASC',
    searchMode,
    ...(sort === 'relevance' && { relevance: true }),
  })
  const recommendations = useExploreRecommendations(
    {
      city: city || undefined,
      categoryCode: category || undefined,
      preferences: selectedRecPrefs.length ? selectedRecPrefs : undefined,
      excludePlaceIds: excludePlaceIds.length ? excludePlaceIds : undefined,
    },
    true,
  )
  const options = usePublicPlaceOptions()
  const { data: favorites } = useFavorites()
  const favoriteKeys = useMemo(
    () => new Set((favorites ?? []).map(item => `${item.targetType}:${item.targetId}`)),
    [favorites],
  )
  const { page, size, setPage, setSize } = usePagination(places.data?.meta.total, defaultPageSize)

  const [mobileTab, setMobileTab] = useState<'chat' | 'list' | 'map'>('list')
  const [mapExpanded, setMapExpanded] = useState(false)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [hoveredPoiId, setHoveredPoiId] = useState<string | null>(null)
  const listContainerRef = useRef<HTMLDivElement>(null)

  const updateFilter = (key: string, value: string) => {
    if (key === 'city' || key === 'category') {
      setRecSlide(0)
      setExcludePlaceIds([])
    }
    const next = new URLSearchParams(latestParams.current)
    if (value) next.set(key, value)
    else next.delete(key)
    next.delete('page')
    latestParams.current = next
    setParams(next)
    setViewMode('catalog')
    setActivePoiId(null)
  }

  const changeSearchMode = (nextMode: 'keyword' | 'semantic') => {
    const next = new URLSearchParams(latestParams.current)
    if (nextMode === 'semantic') {
      next.set('mode', 'semantic')
      if (!next.get('sort') || next.get('sort') === 'name') next.delete('sort')
    } else {
      next.delete('mode')
      if (next.get('sort') === 'relevance') next.delete('sort')
    }
    next.delete('page')
    latestParams.current = next
    setParams(next)
    setActivePoiId(null)
  }

  const resetFilters = () => {
    setDraftKeyword(null)
    setRecSlide(0)
    latestParams.current = new URLSearchParams()
    setParams(latestParams.current)
    setActivePoiId(null)
  }

  const toggleRecPref = (pref: string) => {
    setRecSlide(0)
    setExcludePlaceIds([])
    setSelectedRecPrefs(prev =>
      prev.includes(pref) ? prev.filter(item => item !== pref) : [...prev, pref],
    )
  }

  const sendExploreChat = async (text: string) => {
    const seq = ++chatReqSeqRef.current
    appendMessage({
      id: uid('msg'),
      role: 'user',
      text,
      createdAt: Date.now(),
    })
    setChatBusy(true)
    try {
      const response = await repo.exploreChat({
        message: text,
        mode: discoveryMode,
        ...(conversationId ? { conversationId } : {}),
        ...(selectedRecPrefs.length ? { preferences: selectedRecPrefs } : {}),
      })
      if (seq !== chatReqSeqRef.current) return
      setConversationId(response.conversationId)
      const pois =
        response.result.type === 'recommendation' ? response.result.pois : []
      let turnId: string | undefined
      if (pois.length > 0) {
        turnId = uid('turn')
        addTurn({
          id: turnId,
          query: text,
          message: response.message,
          pois,
          degraded: response.degraded,
        })
      }
      appendMessage({
        id: uid('msg'),
        role: 'assistant',
        text: response.message,
        createdAt: Date.now(),
        degraded: response.degraded,
        ...(turnId
          ? {
              resultTurnId: turnId,
              resultCount: pois.length,
            }
          : {}),
      })
    } catch (chatError) {
      if (seq !== chatReqSeqRef.current) return
      appendMessage({
        id: uid('msg'),
        role: 'assistant',
        text: errorMessage(chatError),
        createdAt: Date.now(),
        error: true,
      })
    } finally {
      if (seq === chatReqSeqRef.current) setChatBusy(false)
    }
  }

  const activeTurn = useMemo(
    () => turns.find(turn => turn.id === activeTurnId) ?? null,
    [activeTurnId, turns],
  )
  const aiTurnPois = useMemo(
    () => (activeTurn ? activeTurn.pois.map(recommendationToPoi) : []),
    [activeTurn],
  )
  const showingAiResults = viewMode === 'ai' && aiTurnPois.length > 0

  const catalogPois = useMemo(() => (places.data?.data ?? []).map(destinationToPoi), [places.data?.data])
  const recommendedPois = useMemo(
    () => (recommendations.data?.items ?? []).map(recommendationToPoi),
    [recommendations.data?.items],
  )
  const slideSize = 4
  const slideCount = Math.ceil(recommendedPois.length / slideSize)
  const currentSlide = Math.min(recSlide, Math.max(0, slideCount - 1))
  const slideStart = currentSlide * slideSize
  const showRecommendationsBody = recPanel.query === q ? recPanel.open : !q

  const visibleMapPois = useMemo(() => {
    const seen = new Set<string>()
    const combined: ExplorePoiItem[] = []
    const primary = showingAiResults ? aiTurnPois : [...catalogPois, ...recommendedPois]
    for (const item of primary) {
      if (!seen.has(item.id)) {
        seen.add(item.id)
        combined.push(item)
      }
    }
    return combined
  }, [aiTurnPois, catalogPois, recommendedPois, showingAiResults])

  const focusPoi = (poiId: string, scrollList = false) => {
    setActivePoiId(poiId)
    if (!mapOpen && window.innerWidth >= 1024) setMapOpen(true)
    if (scrollList) {
      const target = listContainerRef.current?.querySelector<HTMLElement>(
        `[data-poi-id="${CSS.escape(poiId)}"]`,
      )
      target?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' })
    }
  }

  const effectiveMapExpanded = mapOpen && mapExpanded
  const shouldMountChat = !effectiveMapExpanded && (chatOpen || mobileTab === 'chat')
  const shouldMountMap = mapOpen || mobileTab === 'map'
  const cardGridClass =
    mapOpen || chatOpen
      ? 'grid gap-4 sm:grid-cols-2'
      : 'grid gap-4 sm:grid-cols-2 lg:grid-cols-4'
  const desktopGridClass = effectiveMapExpanded
    ? 'lg:grid-cols-[minmax(0,1fr)]'
    : chatOpen && mapOpen
      ? 'lg:grid-cols-[clamp(300px,24vw,350px)_minmax(0,1fr)_clamp(320px,32vw,440px)]'
      : chatOpen
        ? 'lg:grid-cols-[clamp(300px,26vw,380px)_minmax(0,1fr)]'
        : mapOpen
          ? 'lg:grid-cols-[minmax(0,1fr)_clamp(340px,36vw,500px)]'
          : 'lg:grid-cols-[minmax(0,1fr)]'

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-slate-100">
      <WorkspaceMobileTabs
        tabs={[
          { key: 'chat', label: 'Trợ lý AI', Icon: MessageSquareText },
          {
            key: 'list',
            label: `Danh sách (${showingAiResults ? aiTurnPois.length : catalogPois.length})`,
            Icon: List,
          },
          { key: 'map', label: 'Bản đồ', Icon: MapIcon },
        ]}
        activeTab={mobileTab}
        onChange={setMobileTab}
      />

      <WorkspaceGrid desktopGridClass={desktopGridClass}>
        {shouldMountChat && (
          <div
            className={workspacePaneClass({
              mobileActive: mobileTab === 'chat',
              desktopOpen: chatOpen,
            })}
          >
            <Suspense
              fallback={
                <div className="flex h-full min-h-[460px] items-center justify-center rounded-2xl border border-slate-200 bg-white lg:min-h-0">
                  <LoadingState />
                </div>
              }
            >
              <LazyTravelAssistantChatPanel
                title="Trợ lý Khám phá AI"
                subtitle={
                  discoveryMode === 'search'
                    ? 'Tìm kiếm ngữ nghĩa & diễn giải địa điểm'
                    : 'Gợi ý cá nhân hóa & giải thích lý do phù hợp'
                }
                placeholder={
                  discoveryMode === 'search'
                    ? 'Ví dụ: Tìm quán cà phê yên tĩnh view biển ở Đà Nẵng...'
                    : 'Ví dụ: Gợi ý chỗ đi chơi buổi tối cho cặp đôi ở Hội An...'
                }
                quickChips={[...EXPLORE_CHAT_CHIPS[discoveryMode]]}
                messages={chatMessages}
                busy={chatBusy}
                activeResultTurnId={showingAiResults ? activeTurnId : null}
                headerAddon={
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-slate-500">Chế độ:</span>
                    <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                      {(
                        [
                          ['recommendation', 'Gợi ý AI', Sparkles],
                          ['search', 'Tìm ngữ nghĩa', Search],
                        ] as const
                      ).map(([modeKey, label, Icon]) => (
                        <button
                          key={modeKey}
                          type="button"
                          aria-pressed={discoveryMode === modeKey}
                          onClick={() => setDiscoveryMode(modeKey)}
                          className={
                            'inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition ' +
                            (discoveryMode === modeKey
                              ? 'bg-[#1E3A5F] text-white'
                              : 'text-slate-600 hover:bg-slate-100')
                          }
                        >
                          <Icon size={12} />
                          <span>{label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                }
                onSend={sendExploreChat}
                onReset={() => {
                  chatReqSeqRef.current += 1
                  setChatBusy(false)
                  resetConversation()
                }}
                onClose={() => setChatOpen(false)}
                onOpenResultTurn={turnId => {
                  setActiveTurnId(turnId)
                  setViewMode('ai')
                  setMobileTab('list')
                }}
              />
            </Suspense>
          </div>
        )}

        {!effectiveMapExpanded && (
          <section
            aria-label="Danh sách địa điểm"
            className={workspacePaneClass({
              mobileActive: mobileTab === 'list',
              display: 'flex',
              className:
                'min-h-[540px] min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:h-full lg:min-h-0',
            })}
          >
            <ExploreSearchHeader
              q={q}
              keyword={keyword}
              searchMode={searchMode}
              semanticActive={semanticActive}
              city={city}
              category={category}
              sort={sort}
              filtersOpen={filtersOpen}
              cities={options.data?.cities ?? []}
              categories={options.data?.categories ?? []}
              onKeywordChange={value => setDraftKeyword({ query: q, value })}
              onSubmitKeyword={() => {
                setDraftKeyword(null)
                updateFilter('q', keyword.trim())
              }}
              onClearKeyword={() => {
                setDraftKeyword(null)
                updateFilter('q', '')
              }}
              onSelectSemanticExample={example => {
                setDraftKeyword(null)
                updateFilter('q', example)
              }}
              onChangeSearchMode={changeSearchMode}
              onToggleFilters={() => setFiltersOpen(open => !open)}
              onUpdateFilter={updateFilter}
            />

            <div
              ref={listContainerRef}
              className="min-h-0 flex-1 overflow-y-auto px-4 pb-20 pt-4 [scrollbar-gutter:stable]"
            >
              <ExploreRecommendationsPanel
                q={q}
                personalized={Boolean(recommendations.data?.personalized)}
                isLoading={recommendations.isLoading}
                isFetching={recommendations.isFetching}
                error={recommendations.error}
                items={recommendedPois}
                selectedPrefs={selectedRecPrefs}
                showBody={showRecommendationsBody}
                currentSlide={currentSlide}
                slideCount={slideCount}
                slideStart={slideStart}
                slideSize={slideSize}
                cardGridClass={cardGridClass}
                activePoiId={activePoiId}
                favoriteKeys={favoriteKeys}
                onRefresh={() => {
                  setRecSlide(0)
                  const currentIds = (recommendations.data?.items ?? []).map(item => item.id)
                  setExcludePlaceIds(prev => {
                    const next = [...new Set([...prev, ...currentIds])]
                    return next.length > 24 ? currentIds : next
                  })
                  void recommendations.refetch()
                }}
                onToggleBody={() => setRecPanel({ query: q, open: !showRecommendationsBody })}
                onTogglePref={toggleRecPref}
                onChangeSlide={setRecSlide}
                onHoverPoi={setHoveredPoiId}
                onSelectPoi={item => {
                  focusPoi(item.id)
                  if (window.innerWidth < 1024) setMobileTab('map')
                }}
              />

              {showingAiResults && activeTurn ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#D7E3EE] bg-[#EAF0F6]/70 px-3.5 py-2.5 text-xs text-[#1E3A5F]">
                    <div className="min-w-0">
                      <span className="font-semibold">
                        Kết quả từ Trợ lý Khám phá AI ({aiTurnPois.length} địa điểm)
                      </span>
                      <p className="truncate text-[11px] text-slate-600">
                        Truy vấn: &ldquo;{activeTurn.query}&rdquo;
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="h-7 gap-1 px-2.5 text-xs"
                      onClick={() => setViewMode('catalog')}
                    >
                      <X size={13} />
                      Quay lại danh mục
                    </Button>
                  </div>
                  <div className={cardGridClass}>
                    {aiTurnPois.map((poi, index) => (
                      <ExplorePoiCard
                        key={poi.id}
                        index={index}
                        item={poi}
                        layout="grid"
                        active={activePoiId === poi.id}
                        saved={favoriteKeys.has(`${poi.type === 'hotel' ? 'HOTEL' : 'PLACE'}:${poi.id}`)}
                        eagerImage={!showRecommendationsBody && index < 4}
                        onHover={setHoveredPoiId}
                        onSelect={item => {
                          focusPoi(item.id)
                          if (window.innerWidth < 1024) setMobileTab('map')
                        }}
                      />
                    ))}
                  </div>
                </div>
              ) : (
                <>
                  {places.isFetching && !places.isLoading && (
                    <p role="status" className="mb-3 text-xs text-slate-600">Đang cập nhật kết quả…</p>
                  )}
                  {q && !places.isFetching && !places.error && (
                    <p role="status" className="mb-3 text-xs text-slate-600">
                      {places.data?.searchMode === 'semantic'
                        ? 'Đang hiển thị kết quả tìm ngữ nghĩa AI theo mức độ phù hợp.'
                        : 'Đang hiển thị kết quả tìm theo từ khóa.'}
                    </p>
                  )}

                  {places.isLoading ? (
                    <LoadingState />
                  ) : places.error ? (
                    <ErrorState message={errorMessage(places.error)} retry={() => { void places.refetch() }} />
                  ) : catalogPois.length > 0 ? (
                    <>
                      <div className={cardGridClass}>
                        {catalogPois.map((poi, index) => (
                          <ExplorePoiCard
                            key={poi.id}
                            index={(page - 1) * size + index}
                            item={poi}
                            layout="grid"
                            active={activePoiId === poi.id}
                            saved={favoriteKeys.has(`${poi.type === 'hotel' ? 'HOTEL' : 'PLACE'}:${poi.id}`)}
                            eagerImage={!showRecommendationsBody && index < 4}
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
                      description="Thử đổi từ khóa, chuyển sang chế độ Tìm ngữ nghĩa AI hoặc bỏ bớt bộ lọc."
                      action={<Button variant="secondary" onClick={resetFilters}>Xóa bộ lọc</Button>}
                    />
                  )}
                </>
              )}
            </div>
          </section>
        )}

        {shouldMountMap && (
          <div
            className={workspacePaneClass({
              mobileActive: mobileTab === 'map',
              desktopOpen: mapOpen,
            })}
          >
            <AppErrorBoundary compact title="Không thể hiển thị bản đồ khám phá">
              <Suspense
                fallback={
                  <div className="flex h-full min-h-[460px] items-center justify-center rounded-2xl border border-slate-200 bg-slate-100 lg:min-h-0">
                    <LoadingState />
                  </div>
                }
              >
                <LazyPoiResultsMap
                  items={visibleMapPois}
                  activeId={activePoiId}
                  hoveredId={hoveredPoiId}
                  onlyShowActiveMarker
                  pinIndexOffset={(page - 1) * size}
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
              </Suspense>
            </AppErrorBoundary>
          </div>
        )}
      </WorkspaceGrid>

      {!chatOpen && !effectiveMapExpanded && (
        <button
          type="button"
          aria-label="Mở Trợ lý Khám phá AI"
          onClick={() => setChatOpen(true)}
          className="fixed bottom-5 left-5 z-40 hidden items-center gap-2 rounded-full bg-[#1E3A5F] px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-[#1E3A5F]/30 ring-1 ring-white/20 transition-all hover:-translate-y-0.5 hover:bg-[#294E7B] lg:inline-flex"
        >
          <Sparkles size={16} />
          <span>Trợ lý AI</span>
        </button>
      )}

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
    </div>
  )
}
