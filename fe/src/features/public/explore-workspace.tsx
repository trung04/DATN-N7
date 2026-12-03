import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { List, Map as MapIcon } from 'lucide-react'
import { AppErrorBoundary } from '@/app/error-boundary'
import { EmptyState, ErrorState, LoadingState } from '@/components/common'
import { Pagination } from '@/components/pagination'
import { Button } from '@/components/ui/button'
import { ExplorePoiCard } from '@/features/ai-assistant/explore-poi-card'
import { PoiResultsMap } from '@/features/ai-assistant/poi-results-map'
import type { ExplorePoiItem } from '@/features/ai-assistant/types'
import { useExploreRecommendations, usePublicPlaceOptions, usePublicPlaces } from '@/hooks/data'
import { readPage, readPageSize } from '@/lib/pagination'
import { usePagination } from '@/lib/use-pagination'
import { errorMessage } from '@/lib/utils'
import { isMock } from '@/services'
import { useExploreChatStore } from '@/stores/explore-chat'
import { useSession } from '@/stores/session'
import { destinationToPoi, recommendationToPoi } from './explore/explore-mappers'
import { ExploreRecommendationsPanel } from './explore/explore-recommendations-panel'
import { ExploreSearchHeader } from './explore/explore-search-header'

export function ExploreWorkspacePage() {
  const user = useSession(s => s.user)
  const ownerKey = user?.id ?? 'guest'
  const syncOwner = useExploreChatStore(s => s.syncOwner)
  const mapOpen = useExploreChatStore(s => s.mapOpen)
  const setMapOpen = useExploreChatStore(s => s.setMapOpen)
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
      preferences: selectedRecPrefs.length ? selectedRecPrefs : undefined,
    },
    true,
  )
  const options = usePublicPlaceOptions()
  const { page, size, setPage, setSize } = usePagination(places.data?.meta.total, defaultPageSize)

  const [mobileTab, setMobileTab] = useState<'list' | 'map'>('list')
  const [mapExpanded, setMapExpanded] = useState(false)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [hoveredPoiId, setHoveredPoiId] = useState<string | null>(null)
  const listContainerRef = useRef<HTMLDivElement>(null)

  const updateFilter = (key: string, value: string) => {
    if (key === 'city') setRecSlide(0)
    const next = new URLSearchParams(latestParams.current)
    if (value) next.set(key, value)
    else next.delete(key)
    next.delete('page')
    latestParams.current = next
    setParams(next)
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
    setSelectedRecPrefs(prev =>
      prev.includes(pref) ? prev.filter(item => item !== pref) : [...prev, pref],
    )
  }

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
    for (const item of [...catalogPois, ...recommendedPois]) {
      if (!seen.has(item.id)) {
        seen.add(item.id)
        combined.push(item)
      }
    }
    return combined
  }, [catalogPois, recommendedPois])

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
  const cardGridClass = mapOpen
    ? 'grid gap-4 sm:grid-cols-2'
    : 'grid gap-4 sm:grid-cols-2 lg:grid-cols-4'
  const desktopGridClass = effectiveMapExpanded
    ? 'lg:grid-cols-[minmax(0,1fr)]'
    : mapOpen
      ? 'lg:grid-cols-[minmax(0,1fr)_clamp(340px,36vw,500px)]'
      : 'lg:grid-cols-[minmax(0,1fr)]'

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-slate-100">
      <div className="sticky top-16 z-20 flex items-center gap-1 border-b border-slate-200 bg-white px-3 py-2 lg:hidden">
        {(
          [
            ['list', `Danh sách (${catalogPois.length})`, List],
            ['map', 'Bản đồ', MapIcon],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setMobileTab(key)}
            className={
              'flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition '
              + (mobileTab === key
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
          'grid min-h-0 gap-3 bg-slate-100 p-3 lg:fixed lg:inset-x-0 lg:bottom-0 lg:top-16 lg:z-30 '
          + desktopGridClass
        }
      >
        {!effectiveMapExpanded && (
          <section
            aria-label="Danh sách địa điểm"
            className={
              (mobileTab === 'list' ? 'flex' : 'hidden lg:flex')
              + ' min-h-[540px] min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:h-full lg:min-h-0'
            }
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
                onRefresh={() => {
                  setRecSlide(0)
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
            </div>
          </section>
        )}

        <div
          className={
            mobileTab === 'map'
              ? 'block min-h-0'
              : mapOpen
                ? 'hidden min-h-0 lg:block'
                : 'hidden min-h-0'
          }
        >
          <AppErrorBoundary compact title="Không thể hiển thị bản đồ khám phá">
            <PoiResultsMap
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
          </AppErrorBoundary>
        </div>
      </div>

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
