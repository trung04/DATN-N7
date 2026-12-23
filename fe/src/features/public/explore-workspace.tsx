import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { List, Map as MapIcon, Sparkles, X } from 'lucide-react'
import { AppErrorBoundary } from '@/app/error-boundary'
import { EmptyState, ErrorState, LoadingState } from '@/components/common'
import { Pagination } from '@/components/pagination'
import { Button } from '@/components/ui/button'
import { ExplorePoiCard } from '@/features/ai-assistant/explore-poi-card'
import type { ExplorePoiItem } from '@/features/ai-assistant/types'
import { useExploreRecommendations, useFavorites, usePublicPlaceOptions, usePublicPlaces } from '@/hooks/data'
import { readPage, readPageSize } from '@/lib/pagination'
import { travelImage } from '@/lib/travel-images'
import { usePagination } from '@/lib/use-pagination'
import { errorMessage } from '@/lib/utils'
import { useExploreChatStore } from '@/stores/explore-chat'
import { useNavDrawerStore } from '@/stores/nav-drawer'
import { useSession } from '@/stores/session'
import { destinationToPoi, recommendationToPoi } from './explore/explore-mappers'
import { ExploreRecommendationsPanel } from './explore/explore-recommendations-panel'
import { ExploreSearchHeader } from './explore/explore-search-header'

const LazyPoiResultsMap = lazy(() =>
  import('@/features/ai-assistant/poi-results-map').then(m => ({ default: m.PoiResultsMap })),
)

export function ExploreWorkspacePage() {
  const user = useSession(s => s.user)
  const ownerKey = user?.id ?? 'guest'
  const syncOwner = useExploreChatStore(s => s.syncOwner)
  const mapOpen = useExploreChatStore(s => s.mapOpen)
  const setMapOpen = useExploreChatStore(s => s.setMapOpen)
  const viewMode = useExploreChatStore(s => s.viewMode)
  const setViewMode = useExploreChatStore(s => s.setViewMode)
  const turns = useExploreChatStore(s => s.turns)
  const activeTurnId = useExploreChatStore(s => s.activeTurnId)
  const activePoiId = useExploreChatStore(s => s.activePoiId)
  const setActivePoiId = useExploreChatStore(s => s.setActivePoiId)
  const openNavDrawer = useNavDrawerStore(s => s.setOpen)

  useEffect(() => {
    syncOwner(ownerKey)
  }, [ownerKey, syncOwner])

  const [params, setParams] = useSearchParams()
  const catalogParams = useMemo(() => params.size > 0
    ? params
    : new URLSearchParams({ city: 'Hội An' }), [params])
  const latestParams = useRef(catalogParams)
  useLayoutEffect(() => {
    latestParams.current = catalogParams
  }, [catalogParams])
  useEffect(() => {
    if (catalogParams !== params) setParams(catalogParams, { replace: true })
  }, [catalogParams, params, setParams])

  const requestedPage = readPage(params)
  const defaultPageSize = 12
  const requestedSize = readPageSize(params, defaultPageSize)
  const q = catalogParams.get('q')?.trim() ?? ''
  const city = catalogParams.get('city') ?? ''
  const category = catalogParams.get('category') ?? ''
  const searchMode: 'keyword' | 'semantic' = params.get('mode') === 'semantic' ? 'semantic' : 'keyword'
  const semanticActive = searchMode === 'semantic' && Boolean(q)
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

  const [mobileTab, setMobileTab] = useState<'list' | 'map'>('list')
  const [mapExpanded, setMapExpanded] = useState(false)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [hoveredPoiId, setHoveredPoiId] = useState<string | null>(null)
  const listContainerRef = useRef<HTMLDivElement>(null)
  const stickyBarRef = useRef<HTMLDivElement>(null)
  const [stickyBarHeight, setStickyBarHeight] = useState(112)

  // Measure sticky search toolbar height so the right-hand map sticks flush underneath it.
  useEffect(() => {
    const el = stickyBarRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const update = () => setStickyBarHeight(Math.round(el.getBoundingClientRect().height))
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const updateFilter = (key: string, value: string) => {
    if (key === 'city' || key === 'category') {
      setRecSlide(0)
      setExcludePlaceIds([])
    }
    const next = new URLSearchParams(latestParams.current)
    if (value) next.set(key, value)
    else next.set(key, '')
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
    setFiltersOpen(false)
  }

  const toggleRecPref = (pref: string) => {
    setRecSlide(0)
    setExcludePlaceIds([])
    setSelectedRecPrefs(prev =>
      prev.includes(pref) ? prev.filter(item => item !== pref) : [...prev, pref],
    )
  }

  const activeTurn = useMemo(
    () => turns.find(turn => turn.id === activeTurnId) ?? null,
    [activeTurnId, turns],
  )
  const aiTurnPois = useMemo(
    () => (activeTurn ? activeTurn.pois.map(recommendationToPoi) : []),
    [activeTurn],
  )
  const showingAiResults = viewMode === 'ai' && activeTurn !== null

  const catalogPois = useMemo(() => (places.data?.data ?? []).map(destinationToPoi), [places.data?.data])
  const recommendedPois = useMemo(
    () => (recommendations.data?.items ?? []).map(recommendationToPoi),
    [recommendations.data?.items],
  )
  const slideSize = mapOpen ? 3 : 4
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
  const shouldMountMap = mapOpen || mobileTab === 'map'
  const heroCityKey = city === 'Hội An' ? 'Quảng Nam' : city
  const heroBackdrop = travelImage(heroCityKey) ?? travelImage('Quảng Nam') ?? travelImage('Đà Nẵng')
  const cardGridClass =
    mapOpen
      ? 'grid gap-4 sm:grid-cols-2 xl:grid-cols-3'
      : 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'

  const mapStickyTop = stickyBarHeight + 12

  return (
    <div className="min-h-screen bg-brand-surface pb-10">
      {/* Coastal Editorial Hero Banner */}
      <div className="container-travel pt-4">
        <section className="relative min-h-[185px] overflow-hidden rounded-[28px] bg-brand-navy text-white shadow-[0_12px_32px_-12px_rgba(15,23,42,0.14)] sm:min-h-[205px]">
          <img
            src={heroBackdrop}
            alt="Cảnh quan điểm đến"
            className="absolute inset-0 h-full w-full object-cover object-center opacity-70"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#0F2942]/92 via-brand-navy/72 to-brand-teal/15" />
          <div className="relative max-w-2xl px-6 py-7 sm:px-10 sm:py-9">
            <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.12em] text-brand-teal-soft">
              <Sparkles size={14} /> HÀNH TRÌNH VIỆT · KHÁM PHÁ
            </span>
            <h1 className="mt-2 text-2xl font-bold tracking-tight text-balance sm:text-4xl">
              Khám phá điểm đến phù hợp
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-6 text-white/85 sm:text-base">
              Tìm theo từ khóa hoặc mô tả trải nghiệm để nhận gợi ý phù hợp nhất.
            </p>
          </div>
        </section>
      </div>

      {/* Sticky Search & Filter Toolbar (inset narrower than hero like Home & Hotels) */}
      <div ref={stickyBarRef} className="sticky top-0 z-40 -mt-7 pt-0">
        <div className="container-travel">
          <div className="mx-auto max-w-[1160px] sm:px-3">
            <ExploreSearchHeader
            q={q}
            keyword={keyword}
            searchMode={searchMode}
            semanticActive={semanticActive}
            city={city}
            category={category}
            sort={sort}
            filtersOpen={filtersOpen}
            mapOpen={mapOpen}
            cities={options.data?.cities ?? []}
            categories={options.data?.categories ?? []}
            onOpenNavDrawer={() => openNavDrawer(true)}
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
            onCloseFilters={() => setFiltersOpen(false)}
            onToggleMap={() => {
              setMapOpen(!mapOpen)
              setMapExpanded(false)
            }}
            onUpdateFilter={updateFilter}
            onResetFilters={resetFilters}
          />
          </div>
        </div>
      </div>

      {/* Mobile Tabs */}
      <div className="container-travel mt-3 flex items-center gap-2 lg:hidden">
        <button
          type="button"
          onClick={() => setMobileTab('list')}
          className={
            'inline-flex flex-1 items-center justify-center gap-1.5 rounded-full py-2 text-xs font-semibold transition ' +
            (mobileTab === 'list' ? 'bg-brand-navy text-white' : 'border border-slate-200 bg-white text-slate-700')
          }
        >
          <List size={14} />
          Danh sách ({showingAiResults ? aiTurnPois.length : catalogPois.length})
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('map')}
          className={
            'inline-flex flex-1 items-center justify-center gap-1.5 rounded-full py-2 text-xs font-semibold transition ' +
            (mobileTab === 'map' ? 'bg-brand-navy text-white' : 'border border-slate-200 bg-white text-slate-700')
          }
        >
          <MapIcon size={14} />
          Bản đồ
        </button>
      </div>

      {/* Main Split Grid: 3-col POIs + Sticky Fixed Compact Right Map (28%) */}
      <div
        className={
          'container-travel mt-5 grid items-start gap-5 ' +
          (!effectiveMapExpanded && mapOpen
            ? 'lg:grid-cols-[minmax(0,1fr)_minmax(290px,28%)]'
            : 'lg:grid-cols-[minmax(0,1fr)]')
        }
      >
        {!effectiveMapExpanded && (
          <section
            ref={listContainerRef}
            aria-label="Danh sách địa điểm"
            className={mobileTab === 'list' ? 'min-w-0 block' : 'hidden lg:block min-w-0'}
          >
            <ExploreRecommendationsPanel
              q={q}
              personalized={Boolean(recommendations.data?.personalized)}
              source={recommendations.data?.source}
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
                if (currentIds.length === 0) {
                  void recommendations.refetch()
                  return
                }
                setExcludePlaceIds(prev => {
                  const next = [...new Set([...prev, ...currentIds])]
                  return next.length > 24 ? currentIds : next
                })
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
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-brand-navy-soft/70 px-3.5 py-2.5 text-xs text-brand-navy">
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
                {aiTurnPois.length === 0 && (
                  <EmptyState title="Chưa tìm thấy địa điểm phù hợp" description={activeTurn.message} />
                )}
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
          </section>
        )}

        {shouldMountMap && (
          <div
            role="region"
            aria-label="Bản đồ khám phá"
            style={{
              top: `${mapStickyTop}px`,
              height: `calc(100vh - ${mapStickyTop + 16}px)`,
            }}
            className={
              'min-h-[420px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_12px_32px_-12px_rgba(15,23,42,0.08)] lg:sticky lg:min-h-0 ' +
              (mobileTab === 'map' ? 'block' : 'hidden') +
              (mapOpen ? ' lg:block' : ' lg:hidden')
            }
          >
            <AppErrorBoundary compact title="Không thể hiển thị bản đồ khám phá">
              <Suspense
                fallback={
                  <div className="flex h-full min-h-[460px] items-center justify-center bg-slate-100 lg:min-h-0">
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
      </div>

      {!mapOpen && (
        <button
          type="button"
          aria-label="Mở Bản đồ"
          onClick={() => setMapOpen(true)}
          className="fixed bottom-5 right-5 z-40 hidden items-center gap-2 rounded-full bg-brand-navy px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-brand-navy/25 ring-1 ring-white/20 transition-all hover:-translate-y-0.5 hover:bg-brand-navy-hover lg:inline-flex"
        >
          <MapIcon size={16} />
          <span>Bản đồ</span>
          {activePoiId && (
            <span
              aria-hidden="true"
              className="h-2 w-2 rounded-full bg-amber-300 ring-2 ring-brand-navy"
            />
          )}
        </button>
      )}
    </div>
  )
}
