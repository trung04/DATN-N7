import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Compass,
  List,
  Map as MapIcon,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EmptyState, ErrorState, LoadingState } from '@/components/common'
import { Pagination } from '@/components/pagination'
import { ExplorePoiCard } from '@/features/ai-assistant/explore-poi-card'
import { PoiResultsMap } from '@/features/ai-assistant/poi-results-map'
import { formatPoiCategory, type ExplorePoiItem } from '@/features/ai-assistant/types'
import {
  useExploreRecommendations,
  usePublicPlaceOptions,
  usePublicPlaces,
} from '@/hooks/data'
import { readPage, readPageSize } from '@/lib/pagination'
import { usePagination } from '@/lib/use-pagination'
import { errorMessage } from '@/lib/utils'
import { isMock } from '@/services'
import { useExploreChatStore } from '@/stores/explore-chat'
import { useSession } from '@/stores/session'
import type { Destination, TravelRecommendation } from '@/types/domain'

const SEMANTIC_QUERY_EXAMPLES = [
  'quán cà phê yên tĩnh ngắm biển',
  'hải sản tươi sống gần bãi biển',
  'chùa yên tĩnh ngắm cảnh đẹp',
]

const QUICK_RECOMMENDATION_PREFS = [
  'Biển',
  'Ẩm thực',
  'Văn hóa',
  'Thiên nhiên',
  'Nghỉ dưỡng',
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
    reason: item.aiReason ?? undefined,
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
    reason: item.reason,
    tags: item.tags,
    rawRecommendation: item,
  }
}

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
  const defaultPageSize = 10
  const requestedSize = readPageSize(params, defaultPageSize)
  const q = params.get('q')?.trim() ?? ''
  const city = params.get('city') ?? ''
  const category = params.get('category') ?? ''
  const searchMode: 'keyword' | 'semantic' =
    params.get('mode') === 'semantic' ? 'semantic' : 'keyword'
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
  const [excludedRecIds, setExcludedRecIds] = useState<string[]>([])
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
      query: q || undefined,
      city: city || undefined,
      categoryCode: category || undefined,
      excludePlaceIds: excludedRecIds,
      preferences: selectedRecPrefs.length ? selectedRecPrefs : undefined,
    },
    true,
  )
  const options = usePublicPlaceOptions()
  const { page, size, setPage, setSize } = usePagination(
    places.data?.meta.total,
    defaultPageSize,
  )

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
      if (!next.get('sort') || next.get('sort') === 'name') {
        next.delete('sort')
      }
    } else {
      next.delete('mode')
      if (next.get('sort') === 'relevance') {
        next.delete('sort')
      }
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

  const catalogPois = useMemo(
    () => (places.data?.data ?? []).map(destinationToPoi),
    [places.data?.data],
  )
  const recommendedPois = useMemo(
    () => (recommendations.data?.items ?? []).map(recommendationToPoi),
    [recommendations.data?.items],
  )
  const slideSize = 6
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

  const effectiveMapExpanded = mapOpen && mapExpanded
  const cardGridClass = mapOpen
    ? 'grid gap-4 sm:grid-cols-2'
    : 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3'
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
                <div className="min-w-0">
                  <h1 className="flex items-center gap-1.5 text-base font-bold text-slate-900">
                    <Compass size={17} className="shrink-0 text-[#1E3A5F]" />
                    <span className="truncate">Khám phá điểm đến</span>
                  </h1>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div
                    role="group"
                    aria-label="Chế độ tìm kiếm"
                    className="inline-flex rounded-full border border-slate-200 bg-slate-100 p-0.5 text-xs"
                  >
                    <button
                      type="button"
                      aria-pressed={searchMode === 'keyword'}
                      onClick={() => changeSearchMode('keyword')}
                      className={
                        'rounded-full px-3 py-1 font-semibold transition ' +
                        (searchMode === 'keyword'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900')
                      }
                    >
                      Tìm từ khóa
                    </button>
                    <button
                      type="button"
                      aria-pressed={searchMode === 'semantic'}
                      onClick={() => changeSearchMode('semantic')}
                      className={
                        'inline-flex items-center gap-1 rounded-full px-3 py-1 font-semibold transition ' +
                        (searchMode === 'semantic'
                          ? 'bg-[#1E3A5F] text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900')
                      }
                    >
                      <Sparkles size={12} />
                      Tìm ngữ nghĩa AI
                    </button>
                  </div>

                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="text-xs text-slate-600"
                    onClick={() => setFiltersOpen(open => !open)}
                  >
                    <SlidersHorizontal size={14} />
                    {filtersOpen ? 'Ẩn lọc' : 'Bộ lọc'}
                  </Button>
                </div>
              </div>

              <form
                onSubmit={event => {
                  event.preventDefault()
                  setDraftKeyword(null)
                  updateFilter('q', keyword.trim())
                }}
                className="mt-2.5 flex items-center gap-2"
              >
                <div className="relative min-w-0 flex-1">
                  <Search
                    size={15}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                  />
                  <input
                    aria-label="Tìm địa điểm"
                    placeholder={
                      searchMode === 'semantic'
                        ? 'Mô tả trải nghiệm bạn muốn, vd: quán cà phê yên tĩnh ngắm biển...'
                        : 'Nhập tên địa điểm, địa chỉ (hỗ trợ không dấu, vd: bien my khe)...'
                    }
                    value={keyword}
                    maxLength={200}
                    onChange={event =>
                      setDraftKeyword({ query: q, value: event.target.value })
                    }
                    className="!mt-0 !h-10 !pl-9 !pr-8 !text-sm"
                  />
                  {keyword && (
                    <button
                      type="button"
                      aria-label="Xóa từ khóa"
                      onClick={() => {
                        setDraftKeyword(null)
                        updateFilter('q', '')
                      }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
                <Button type="submit" className="h-10 shrink-0 bg-[#1E3A5F] px-4 hover:bg-[#294E7B]">
                  Tìm kiếm
                </Button>
              </form>

              {searchMode === 'semantic' && !q && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                  <span>Thử tìm theo ngữ nghĩa:</span>
                  {SEMANTIC_QUERY_EXAMPLES.map(example => (
                    <button
                      key={example}
                      type="button"
                      onClick={() => {
                        setDraftKeyword(null)
                        updateFilter('q', example)
                      }}
                      className="rounded-full border border-[#D7E3EE] bg-[#EAF0F6]/70 px-2.5 py-0.5 font-medium text-[#1E3A5F] transition hover:bg-[#EAF0F6]"
                    >
                      {example}
                    </button>
                  ))}
                </div>
              )}

              {filtersOpen && (
                <div className="mt-2.5 grid gap-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] p-3 sm:grid-cols-3">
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
                      <option value="">Tự nhận diện</option>
                      <option value="RESTAURANT">Nhà hàng</option>
                      <option value="HOTEL">Khách sạn</option>
                      <option value="ATTRACTION">Điểm tham quan</option>
                    </select>
                  </label>

                  <label className="text-xs font-medium text-slate-700">
                    Sắp xếp
                    <select
                      value={sort}
                      onChange={event => updateFilter('sort', event.target.value)}
                      className="!mt-1 !h-9 !text-xs"
                    >
                      {semanticActive && <option value="relevance">Phù hợp nhất (AI)</option>}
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
              <section
                aria-label="Gợi ý bởi AI dành cho bạn"
                className="mb-5 rounded-2xl border border-[#D7E3EE] bg-[#F8FAFC] p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#1E3A5F] text-white">
                      <Sparkles size={14} />
                    </span>
                    <div>
                      <h2 className="text-sm font-bold text-[#1E3A5F]">
                        Gợi ý bởi AI dành cho bạn
                      </h2>
                      <p className="text-[11px] text-slate-500">
                        {recommendations.data?.source === 'rating_fallback' ? 'Địa điểm được đánh giá cao; gợi ý AI tạm thời chưa khả dụng' : recommendations.data?.personalized
                          ? 'Cá nhân hóa theo hồ sơ sở thích và lịch sử của bạn'
                          : 'Đề xuất địa điểm nổi bật theo nhu cầu nhanh bên dưới'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-xs text-[#1E3A5F]"
                      disabled={recommendations.isFetching}
                      onClick={() => {
                        setRecSlide(0)
                        const ids = (recommendations.data?.items ?? []).map(item => item.id)
                        if (ids.length && JSON.stringify(ids) !== JSON.stringify(excludedRecIds)) setExcludedRecIds(ids)
                        else void recommendations.refetch()
                      }}
                    >
                      <RefreshCw size={13} className={recommendations.isFetching ? 'animate-spin' : ''} />
                      Làm mới
                    </Button>
                    {q && (
                      <button
                        type="button"
                        aria-expanded={showRecommendationsBody}
                        onClick={() => setRecPanel({ query: q, open: !showRecommendationsBody })}
                        className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:text-[#1E3A5F]"
                      >
                        <span>{showRecommendationsBody ? 'Thu gọn' : 'Xem gợi ý'}</span>
                        <ChevronDown
                          size={12}
                          className={'transition-transform ' + (showRecommendationsBody ? 'rotate-180' : '')}
                        />
                      </button>
                    )}
                  </div>
                </div>

                {showRecommendationsBody && (
                  <>
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      {QUICK_RECOMMENDATION_PREFS.map(pref => {
                        const selected = selectedRecPrefs.includes(pref)
                        return (
                          <button
                            key={pref}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => toggleRecPref(pref)}
                            className={
                              'rounded-full border px-2.5 py-1 text-[11px] font-medium transition ' +
                              (selected
                                ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white'
                                : 'border-slate-300 bg-white text-slate-700 hover:border-[#1E3A5F] hover:text-[#1E3A5F]')
                            }
                          >
                            {pref}
                          </button>
                        )
                      })}
                    </div>

                    {recommendations.isLoading ? (
                      <div className="mt-3">
                        <LoadingState />
                      </div>
                    ) : recommendations.error ? (
                      <p className="mt-3 text-xs text-slate-500">
                        Tạm chưa tải được gợi ý AI lúc này ({errorMessage(recommendations.error)}). Bạn vẫn có thể tìm kiếm toàn bộ danh mục bên dưới.
                      </p>
                    ) : recommendedPois.length > 0 ? (
                      <div className="mt-3">
                        <div className={cardGridClass}>
                          {recommendedPois.slice(slideStart, slideStart + slideSize).map((poi, index) => (
                            <ExplorePoiCard
                              key={`rec-${poi.type}-${poi.id}`}
                              index={slideStart + index}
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
                        {slideCount > 1 && (
                          <div className="mt-3 flex items-center justify-center gap-2">
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              aria-label="Gợi ý trước"
                              disabled={currentSlide === 0}
                              onClick={() => setRecSlide(currentSlide - 1)}
                            >
                              <ChevronLeft size={16} />
                            </Button>
                            <span aria-live="polite" className="text-xs tabular-nums text-slate-600">
                              {currentSlide + 1} / {slideCount}
                            </span>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              aria-label="Gợi ý tiếp theo"
                              disabled={currentSlide + 1 === slideCount}
                              onClick={() => setRecSlide(currentSlide + 1)}
                            >
                              <ChevronRight size={16} />
                            </Button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="mt-3 text-xs text-slate-500">
                        Chưa có gợi ý phù hợp cho bộ lọc hiện tại.
                      </p>
                    )}
                  </>
                )}
              </section>

              {places.isFetching && !places.isLoading && (
                <p role="status" className="mb-3 text-xs text-slate-600">
                  Đang cập nhật kết quả…
                </p>
              )}
              {q && !places.isFetching && !places.error && (
                <p role="status" className="mb-3 text-xs text-slate-600">
                  {places.data?.searchMode === 'semantic'
                    ? sort === 'relevance' ? 'Đang hiển thị kết quả tìm ngữ nghĩa AI theo mức độ phù hợp.' : 'Đang hiển thị kết quả tìm ngữ nghĩa AI theo thứ tự bạn đã chọn.'
                    : 'Đang hiển thị kết quả tìm theo từ khóa.'}
                </p>
              )}

              {places.data?.warnings?.map(warning => <p key={warning} role="status" className="mb-2 text-xs text-amber-800">{warning}</p>)}
              {places.data?.unsupportedRequirements?.length ? <p role="status" className="mb-2 text-xs text-amber-800">Chưa xác minh được: {places.data.unsupportedRequirements.join(', ')}.</p> : null}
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
                  action={
                    <Button variant="secondary" onClick={resetFilters}>
                      Xóa bộ lọc
                    </Button>
                  }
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
