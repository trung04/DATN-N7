import { useState } from 'react'
import { ChevronLeft, ChevronRight, MessageSquareQuote, Star, User } from 'lucide-react'
import { usePlaceReviews } from '@/hooks/data'
import { day } from '@/lib/utils'

interface PlaceCommunityReviewsProps {
  placeId: string
  fallbackAverageRating?: number
  fallbackReviewCount?: number
}

const STAR_LEVELS = [5, 4, 3, 2, 1] as const
const PAGE_SIZE = 6

export function PlaceCommunityReviews({
  placeId,
  fallbackAverageRating,
  fallbackReviewCount,
}: PlaceCommunityReviewsProps) {
  const [page, setPage] = useState(1)
  const [selectedRating, setSelectedRating] = useState<number | undefined>(undefined)

  const reviewsQuery = usePlaceReviews(placeId, {
    page,
    limit: PAGE_SIZE,
    rating: selectedRating,
  })

  const data = reviewsQuery.data
  const items = data?.items ?? []
  const summary = data?.summary
  const totalFiltered = data?.meta?.total ?? data?.total ?? items.length
  const totalPages = Math.max(1, Math.ceil(totalFiltered / PAGE_SIZE))

  const totalCount = summary?.totalCount ?? totalFiltered
  const displayAverage =
    summary && summary.totalCount > 0
      ? summary.averageRating
      : typeof fallbackAverageRating === 'number' && fallbackAverageRating > 0
        ? fallbackAverageRating
        : 0
  const displayReviewCount =
    totalCount > 0 ? totalCount : fallbackReviewCount ?? 0

  const handleSelectRating = (star?: number) => {
    setSelectedRating(star)
    setPage(1)
  }

  return (
    <section
      aria-label="Đánh giá từ cộng đồng"
      className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-semibold text-[#1E3A5F]">
            <MessageSquareQuote size={20} className="shrink-0" />
            <span>Đánh giá từ cộng đồng</span>
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Trải nghiệm thực tế của du khách đã ghé thăm địa điểm này.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Lọc đánh giá theo số sao">
          <button
            type="button"
            aria-pressed={selectedRating === undefined}
            onClick={() => handleSelectRating(undefined)}
            className={
              'rounded-full px-3 py-1 text-xs font-semibold transition ' +
              (selectedRating === undefined
                ? 'bg-[#1E3A5F] text-white'
                : 'border border-slate-200 bg-slate-50 text-slate-700 hover:border-[#1E3A5F] hover:text-[#1E3A5F]')
            }
          >
            Tất cả
          </button>
          {STAR_LEVELS.map(star => {
            const active = selectedRating === star
            return (
              <button
                key={star}
                type="button"
                aria-pressed={active}
                onClick={() => handleSelectRating(star)}
                className={
                  'inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold transition ' +
                  (active
                    ? 'bg-[#1E3A5F] text-white'
                    : 'border border-slate-200 bg-slate-50 text-slate-700 hover:border-[#1E3A5F] hover:text-[#1E3A5F]')
                }
              >
                <span>{star}</span>
                <Star
                  size={11}
                  className={active ? 'text-amber-300' : 'text-amber-500'}
                  fill="currentColor"
                />
              </button>
            )
          })}
        </div>
      </div>

      {/* Summary & star distribution */}
      <div className="grid gap-4 rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 md:grid-cols-[220px_minmax(0,1fr)]">
        <div className="flex flex-col items-center justify-center text-center md:border-r md:border-slate-200 md:pr-4">
          <div className="text-3xl font-bold tabular-nums text-slate-900">
            {displayAverage > 0 ? displayAverage.toFixed(1) : '—'}
          </div>
          <div className="mt-1.5 flex items-center gap-0.5 text-amber-500">
            {Array.from({ length: 5 }, (_, idx) => (
              <Star
                key={idx}
                size={15}
                fill={idx < Math.round(displayAverage) ? 'currentColor' : 'none'}
                className={idx < Math.round(displayAverage) ? 'text-amber-500' : 'text-slate-300'}
              />
            ))}
          </div>
          <div className="mt-1.5 text-xs text-slate-500">
            {displayReviewCount > 0
              ? `${displayReviewCount.toLocaleString('vi-VN')} lượt đánh giá`
              : 'Chưa có đánh giá'}
          </div>
        </div>

        <div className="space-y-1.5 self-center">
          {STAR_LEVELS.map(star => {
            const count = summary?.distribution?.[star] ?? 0
            const pct = totalCount > 0 ? Math.round((count / totalCount) * 100) : 0
            return (
              <div key={star} className="flex items-center gap-2 text-xs">
                <span className="inline-flex w-11 shrink-0 items-center gap-1 font-medium text-slate-700">
                  <span>{star}</span>
                  <Star size={11} className="text-amber-500" fill="currentColor" />
                </span>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full rounded-full bg-amber-500 transition-all"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="w-9 text-right tabular-nums text-slate-500">{count}</span>
              </div>
            )
          })}
        </div>
      </div>

      {/* Review list */}
      {reviewsQuery.isLoading ? (
        <div className="py-8 text-center text-sm text-slate-500">Đang tải đánh giá...</div>
      ) : items.length > 0 ? (
        <>
          <div className="space-y-3">
            {items.map(review => {
              const isAnonymous = review.isAnonymous ?? !review.userId
              const authorLabel = isAnonymous ? 'Ẩn danh' : review.authorName || 'Thành viên'
              const initial = authorLabel.trim().slice(0, 1).toUpperCase()

              return (
                <article
                  key={review.id}
                  className="space-y-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC]/60 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div
                        className={
                          'flex h-9 w-9 shrink-0 items-center justify-center rounded-full ' +
                          (isAnonymous
                            ? 'border border-slate-200 bg-white text-slate-500'
                            : 'bg-[#1E3A5F] text-xs font-bold text-white')
                        }
                      >
                        {isAnonymous ? <User size={16} /> : initial}
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-semibold text-slate-900">
                            {authorLabel}
                          </span>
                          {isAnonymous ? (
                            <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-500">
                              Anonymous
                            </span>
                          ) : (
                            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                              Thành viên
                            </span>
                          )}
                        </div>
                        {review.occurredAt && (
                          <div className="text-xs text-slate-500">{day(review.occurredAt)}</div>
                        )}
                      </div>
                    </div>

                    <div
                      className="flex items-center gap-1.5 text-xs font-semibold text-slate-800"
                      aria-label={`Đánh giá ${review.rating.toFixed(1)} sao`}
                    >
                      <span className="flex items-center gap-0.5">
                        {Array.from({ length: 5 }, (_, idx) => (
                          <Star
                            key={idx}
                            size={13}
                            fill={idx < Math.round(review.rating) ? 'currentColor' : 'none'}
                            className={
                              idx < Math.round(review.rating)
                                ? 'text-amber-500'
                                : 'text-slate-300'
                            }
                          />
                        ))}
                      </span>
                      <span className="tabular-nums">{review.rating.toFixed(1)}</span>
                    </div>
                  </div>

                  <p className="whitespace-pre-wrap break-words text-sm leading-6 text-slate-700">
                    {review.text}
                  </p>
                </article>
              )
            })}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-slate-100 pt-3">
              <span className="text-xs text-slate-500 tabular-nums">
                Trang {page} / {totalPages} ({totalFiltered.toLocaleString('vi-VN')} nhận xét)
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage(current => Math.max(1, current - 1))}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#1E3A5F] hover:text-[#1E3A5F] disabled:opacity-40"
                >
                  <ChevronLeft size={14} />
                  Trước
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage(current => Math.min(totalPages, current + 1))}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#1E3A5F] hover:text-[#1E3A5F] disabled:opacity-40"
                >
                  Tiếp
                  <ChevronRight size={14} />
                </button>
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="rounded-xl border border-dashed border-slate-200 bg-[#F8FAFC] p-8 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#EAF0F6] text-[#1E3A5F]">
            <MessageSquareQuote size={20} />
          </div>
          <p className="mt-3 text-sm font-semibold text-slate-800">
            {selectedRating
              ? `Chưa có nhận xét nào ở mức ${selectedRating} sao`
              : 'Chưa có nhận xét chi tiết'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {selectedRating
              ? 'Thử chọn mức sao khác hoặc xem tất cả nhận xét.'
              : 'Các đánh giá chi tiết từ du khách sẽ hiển thị tại đây.'}
          </p>
        </div>
      )}
    </section>
  )
}
