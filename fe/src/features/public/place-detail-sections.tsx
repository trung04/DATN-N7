import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Clock3, MessageSquareQuote, Star } from 'lucide-react'
import { usePlaceReviews } from '@/hooks/data'
import { parseOpeningHoursRows } from '@/lib/opening-hours'
import { day } from '@/lib/utils'
import type { PlaceWeeklyOpeningHours } from '@/types/domain'

export function OpeningHoursList({
  display,
  weekly,
}: {
  display?: string
  weekly?: PlaceWeeklyOpeningHours | null
}) {
  const todayJsDay = new Date().getDay()

  const rows = useMemo(
    () => parseOpeningHoursRows(display, weekly, todayJsDay),
    [display, weekly, todayJsDay],
  )

  if (!rows.length) {
    return <p className="text-sm text-slate-500">Chưa có thông tin</p>
  }

  return (
    <ul
      aria-label="Danh sách giờ hoạt động"
      className="mt-2 divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white text-sm"
    >
      {rows.map(row => (
        <li
          key={row.key}
          className={
            'flex items-center justify-between gap-3 px-3.5 py-2 ' +
            (row.isToday
              ? 'bg-[#EAF0F6]/80 font-semibold text-[#1E3A5F]'
              : 'text-slate-700')
          }
        >
          <span className="inline-flex items-center gap-1.5">
            <Clock3 size={13} className="shrink-0 opacity-70" />
            <span>{row.label}</span>
            {row.isToday && (
              <span className="rounded-full bg-[#1E3A5F] px-1.5 py-0.5 text-[10px] font-medium text-white">
                Hôm nay
              </span>
            )}
          </span>
          <span className="text-right tabular-nums text-xs sm:text-sm">{row.value}</span>
        </li>
      ))}
    </ul>
  )
}

export function PlaceReviewsSlide({
  placeId,
  averageRating,
  reviewCount,
}: {
  placeId: string
  averageRating?: number
  reviewCount?: number
}) {
  const reviewsQuery = usePlaceReviews(placeId)
  const items = reviewsQuery.data?.items ?? []
  const [slideIndex, setSlideIndex] = useState(0)

  const safeIndex = items.length ? Math.min(slideIndex, items.length - 1) : 0
  const current = items[safeIndex] ?? null

  const go = (delta: number) => {
    if (!items.length) return
    setSlideIndex(prev => (prev + delta + items.length) % items.length)
  }

  return (
    <section
      aria-label="Đánh giá địa điểm"
      className="flex h-[420px] min-w-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs"
    >
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-100 bg-[#F8FAFC] px-4 py-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-[#1E3A5F]">
            <MessageSquareQuote size={16} className="shrink-0" />
            <span>Đánh giá địa điểm</span>
          </h3>
          {typeof averageRating === 'number' && averageRating > 0 && (
            <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-600">
              <Star size={12} className="text-amber-500" fill="currentColor" />
              <span className="font-semibold text-slate-900">
                {averageRating.toFixed(1)} / 5
              </span>
              {typeof reviewCount === 'number' && reviewCount > 0 && (
                <span>({reviewCount.toLocaleString('vi-VN')} lượt)</span>
              )}
            </p>
          )}
        </div>

        {items.length > 1 && (
          <div className="flex shrink-0 items-center gap-1">
            <span className="mr-1 text-xs font-medium tabular-nums text-slate-500">
              {safeIndex + 1}/{items.length}
            </span>
            <button
              type="button"
              aria-label="Đánh giá trước"
              onClick={() => go(-1)}
              className="flex h-7 w-7 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 transition hover:border-[#1E3A5F] hover:text-[#1E3A5F]"
            >
              <ChevronLeft size={14} />
            </button>
            <button
              type="button"
              aria-label="Đánh giá tiếp theo"
              onClick={() => go(1)}
              className="flex h-7 w-7 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 transition hover:border-[#1E3A5F] hover:text-[#1E3A5F]"
            >
              <ChevronRight size={14} />
            </button>
          </div>
        )}
      </header>

      <div className="flex min-h-0 flex-1 flex-col justify-between p-4">
        {reviewsQuery.isLoading ? (
          <div className="flex flex-1 items-center justify-center text-xs text-slate-500">
            Đang tải đánh giá...
          </div>
        ) : current ? (
          <>
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex items-center justify-between gap-2">
                <div
                  className="flex items-center gap-0.5 text-amber-500"
                  aria-label={`Đánh giá ${current.rating.toFixed(1)} sao`}
                >
                  {Array.from({ length: 5 }, (_, idx) => (
                    <Star
                      key={idx}
                      size={14}
                      fill={idx < Math.round(current.rating) ? 'currentColor' : 'none'}
                    />
                  ))}
                  <span className="ml-1 text-xs font-semibold text-slate-800">
                    {current.rating.toFixed(1)}
                  </span>
                </div>
                {current.occurredAt && (
                  <span className="text-[11px] text-slate-400">
                    {day(current.occurredAt)}
                  </span>
                )}
              </div>

              <div className="mt-3 min-h-0 flex-1 overflow-y-auto rounded-xl bg-[#F8FAFC] p-3.5 text-sm leading-6 text-slate-700 [scrollbar-gutter:stable]">
                <p className="whitespace-pre-wrap break-words">&ldquo;{current.text}&rdquo;</p>
              </div>
            </div>

            {items.length > 1 && (
              <div className="mt-3 flex items-center justify-center gap-1.5 pt-1">
                {items.slice(0, 8).map((item, idx) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-label={`Xem đánh giá ${idx + 1}`}
                    onClick={() => setSlideIndex(idx)}
                    className={
                      'h-2 rounded-full transition-all ' +
                      (idx === safeIndex
                        ? 'w-5 bg-[#1E3A5F]'
                        : 'w-2 bg-slate-300 hover:bg-slate-400')
                    }
                  />
                ))}
              </div>
            )}
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#EAF0F6] text-[#1E3A5F]">
              <MessageSquareQuote size={20} />
            </div>
            <p className="mt-3 text-sm font-semibold text-slate-800">
              Chưa có nhận xét chi tiết
            </p>
            <p className="mt-1 max-w-[220px] text-xs leading-5 text-slate-500">
              {typeof averageRating === 'number' && averageRating > 0
                ? `Địa điểm đang đạt ${averageRating.toFixed(1)}/5 điểm từ cộng đồng.`
                : 'Các đánh giá chi tiết của du khách sẽ hiển thị tại đây.'}
            </p>
          </div>
        )}
      </div>
    </section>
  )
}
