import { ChevronDown, ChevronLeft, ChevronRight, RefreshCw, Sparkles } from 'lucide-react'
import { LoadingState } from '@/components/common'
import { Button } from '@/components/ui/button'
import { ExplorePoiCard } from '@/features/ai-assistant/explore-poi-card'
import type { ExplorePoiItem } from '@/features/ai-assistant/types'
import { errorMessage } from '@/lib/utils'
import { QUICK_RECOMMENDATION_PREFS } from './explore-mappers'

export interface ExploreRecommendationsPanelProps {
  q: string
  personalized: boolean
  source?: 'ai' | 'rating_fallback'
  isLoading: boolean
  isFetching: boolean
  error: unknown
  items: ExplorePoiItem[]
  selectedPrefs: string[]
  showBody: boolean
  currentSlide: number
  slideCount: number
  slideStart: number
  slideSize: number
  cardGridClass: string
  activePoiId: string | null
  favoriteKeys?: ReadonlySet<string>
  onRefresh: () => void
  onToggleBody: () => void
  onTogglePref: (pref: string) => void
  onChangeSlide: (slide: number) => void
  onHoverPoi: (id: string | null) => void
  onSelectPoi: (item: ExplorePoiItem) => void
}

export function ExploreRecommendationsPanel({
  q,
  personalized,
  source = 'ai',
  isLoading,
  isFetching,
  error,
  items,
  selectedPrefs,
  showBody,
  currentSlide,
  slideCount,
  slideStart,
  slideSize,
  cardGridClass,
  activePoiId,
  favoriteKeys,
  onRefresh,
  onToggleBody,
  onTogglePref,
  onChangeSlide,
  onHoverPoi,
  onSelectPoi,
}: ExploreRecommendationsPanelProps) {
  return (
    <section
      aria-label="Gợi ý bởi AI dành cho bạn"
      className="mb-5 rounded-2xl border border-slate-200 bg-brand-surface p-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-navy text-white">
            <Sparkles size={14} />
          </span>
          <div>
            <h2 className="text-sm font-bold text-brand-navy">Gợi ý bởi AI dành cho bạn</h2>
            <p className="text-[11px] text-slate-500">
              {source === 'rating_fallback'
                ? 'AI tạm thời chưa sẵn sàng; đang hiển thị địa điểm theo đánh giá'
                : personalized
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
            disabled={isFetching}
            onClick={onRefresh}
          >
            <RefreshCw size={13} className={isFetching ? 'animate-spin' : ''} />
            Làm mới
          </Button>
          {q && (
            <button
              type="button"
              aria-expanded={showBody}
              onClick={onToggleBody}
              className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:text-[#1E3A5F]"
            >
              <span>{showBody ? 'Thu gọn' : 'Xem gợi ý'}</span>
              <ChevronDown size={12} className={'transition-transform ' + (showBody ? 'rotate-180' : '')} />
            </button>
          )}
        </div>
      </div>

      {showBody && (
        <>
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {QUICK_RECOMMENDATION_PREFS.map(pref => {
              const selected = selectedPrefs.includes(pref)
              return (
                <button
                  key={pref}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onTogglePref(pref)}
                  className={
                    'rounded-full border px-3 py-1 text-[11px] font-medium transition '
                    + (selected
                      ? 'border-brand-navy bg-brand-navy text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-brand-navy hover:text-brand-navy')
                  }
                >
                  {pref}
                </button>
              )
            })}
          </div>

          {isLoading ? (
            <div className="mt-3"><LoadingState /></div>
          ) : error ? (
            <p className="mt-3 text-xs text-slate-500">
              Tạm chưa tải được gợi ý AI lúc này ({errorMessage(error)}). Bạn vẫn có thể tìm kiếm toàn bộ danh mục bên dưới.
            </p>
          ) : items.length > 0 ? (
            <div className="mt-3">
              <div className={cardGridClass}>
                {items.slice(slideStart, slideStart + slideSize).map((poi, index) => (
                  <ExplorePoiCard
                    key={`rec-${poi.type}-${poi.id}`}
                    index={slideStart + index}
                    item={poi}
                    layout="grid"
                    active={activePoiId === poi.id}
                    saved={favoriteKeys?.has(`${poi.type === 'hotel' ? 'HOTEL' : 'PLACE'}:${poi.id}`) ?? false}
                    eagerImage={currentSlide === 0 && index < 4}
                    onHover={onHoverPoi}
                    onSelect={onSelectPoi}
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
                    onClick={() => onChangeSlide(currentSlide - 1)}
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
                    onClick={() => onChangeSlide(currentSlide + 1)}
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
  )
}
