import { Calendar, Receipt } from 'lucide-react'
import { currency } from '@/lib/utils'
import type { PlaceReferencePrice } from '@/types/domain'

const COST_TYPE_LABELS: Record<string, string> = {
  ADMISSION: 'Vé tham quan',
  ACTIVITY: 'Hoạt động / Trải nghiệm',
  TRANSPORT: 'Tàu / Xe trung chuyển',
  PARKING: 'Gửi xe',
  MEAL: 'Ăn uống tham khảo',
  GUIDE: 'Hướng dẫn viên',
  TICKET: 'Vé dịch vụ',
}

function formatMoney(amount: number, code: string): string {
  if (code.toUpperCase() === 'VND') return currency(amount)
  return `${new Intl.NumberFormat('vi-VN').format(amount)} ${code.toUpperCase()}`
}

function formatPriceRange(row: PlaceReferencePrice): string {
  if (row.isFree || (row.minPrice === 0 && row.maxPrice === 0)) return 'Miễn phí'
  if (row.minPrice === row.maxPrice) return formatMoney(row.minPrice, row.currency)
  return `${formatMoney(row.minPrice, row.currency)} – ${formatMoney(row.maxPrice, row.currency)}`
}

interface PlaceReferencePricesCardProps {
  referencePrices?: PlaceReferencePrice[]
  fallbackPrice?: number
}

export function PlaceReferencePricesCard({
  referencePrices,
  fallbackPrice,
}: PlaceReferencePricesCardProps) {
  const rows: PlaceReferencePrice[] =
    referencePrices !== undefined
      ? referencePrices
      : fallbackPrice !== undefined
        ? [
            {
              id: 'fallback-price',
              costType: 'ADMISSION',
              isFree: fallbackPrice === 0,
              minPrice: fallbackPrice,
              maxPrice: fallbackPrice,
              currency: 'VND',
              pricingUnit: 'người',
              description: null,
              priceSource: null,
              validFrom: null,
              validUntil: null,
            },
          ]
        : []

  const primaryBadge = rows.length ? formatPriceRange(rows[0]!) : 'Chưa cập nhật'

  return (
    <aside
      aria-label="Giá tham khảo"
      className="self-start rounded-2xl border border-slate-200 bg-[#F8FAFC] p-5"
    >
      <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3.5">
        <div>
          <h2 className="flex items-center gap-1.5 text-base font-bold text-[#1E3A5F]">
            <Receipt size={16} className="shrink-0" />
            <span>Giá tham khảo</span>
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">Chi phí dự kiến tại địa điểm</p>
        </div>
        <span className="shrink-0 rounded-full bg-[#1E3A5F] px-3 py-1 text-xs font-bold text-white">
          {primaryBadge}
        </span>
      </div>

      {rows.length > 0 ? (
        <div className="mt-4 space-y-3">
          {rows.map(row => {
            const isFree = row.isFree || (row.minPrice === 0 && row.maxPrice === 0)
            const costLabel = COST_TYPE_LABELS[row.costType.toUpperCase()] ?? row.costType
            const validLabel =
              row.validFrom && row.validUntil
                ? `${row.validFrom} – ${row.validUntil}`
                : row.validFrom
                  ? `Từ ${row.validFrom}`
                  : row.validUntil
                    ? `Đến ${row.validUntil}`
                    : null

            return (
              <div
                key={row.id}
                className="space-y-2 rounded-xl border border-slate-200 bg-white p-3.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="inline-block rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                      {costLabel}
                    </span>
                    {row.pricingUnit && (
                      <p className="mt-1 text-xs text-slate-500">
                        Đơn vị: <strong className="font-semibold text-slate-800">{row.pricingUnit}</strong>
                      </p>
                    )}
                  </div>
                  <div className="shrink-0 text-right">
                    <div
                      className={
                        'text-sm font-bold tabular-nums ' +
                        (isFree ? 'text-emerald-700' : 'text-slate-900')
                      }
                    >
                      {formatPriceRange(row)}
                    </div>
                    <div className="text-[11px] text-slate-400">{row.currency}</div>
                  </div>
                </div>

                {row.description && (
                  <p className="text-xs leading-5 text-slate-600">{row.description}</p>
                )}

                {(row.priceSource || validLabel) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                    {row.priceSource ? <span>Nguồn: {row.priceSource}</span> : <span />}
                    {validLabel && (
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Calendar size={11} />
                        {validLabel}
                      </span>
                    )}
                  </div>
                )}
              </div>
            )
          })}

          <p className="pt-1 text-[11px] text-slate-500">
            * Giá mang tính tham khảo và có thể thay đổi theo mùa hoặc thời điểm thực tế.
          </p>
        </div>
      ) : (
        <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-white p-4 text-center">
          <p className="text-xs font-semibold text-slate-800">Chưa có bảng giá tham khảo</p>
          <p className="mt-1 text-xs text-slate-500">
            Chi phí thực tế phụ thuộc vào dịch vụ bạn chọn tại địa điểm.
          </p>
        </div>
      )}
    </aside>
  )
}
