import { Link } from 'react-router'
import { MapPin, Pencil, RotateCcw, Route, Save, WalletCards } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { currency, day } from '@/lib/utils'
import type { Itinerary, Stopover, TravelActivity } from '@/types/domain'
import { itineraryCostSummary } from '../itinerary-cost'
import { IconButton } from './tray-primitives'

export function TrayHeader({
  trip,
  stops,
  activities,
  activityCount,
  isNewDraft,
  dirty,
  savingPlan,
  totalDistanceKm,
  onSavePlan,
  onDiscardDraft,
  onEditTripMeta,
}: {
  trip: Itinerary
  stops: Stopover[]
  activities: TravelActivity[]
  activityCount: number
  isNewDraft: boolean
  dirty: boolean
  savingPlan: boolean
  totalDistanceKm: number | null
  onSavePlan?: () => Promise<void> | void
  onDiscardDraft?: () => void
  onEditTripMeta?: () => void
}) {
  const costs = itineraryCostSummary(trip.budget, stops, activities)
  const overBudget = costs.overBudget > 0
  const showSaveBar = Boolean(onSavePlan)

  return (
    <header className="shrink-0 border-b border-slate-200 bg-white p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Link className="text-xs font-semibold text-[#1E3A5F] hover:underline" to="/trips">
              ← Chuyến đi của tôi
            </Link>
            {isNewDraft ? (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                Bản nháp chưa lưu
              </span>
            ) : dirty ? (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                Có thay đổi chưa lưu
              </span>
            ) : (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                Đã lưu
              </span>
            )}
          </div>
          <h1 className="mt-1 flex items-center gap-2 truncate text-base font-bold text-slate-900">
            <span
              className={
                'h-2.5 w-2.5 shrink-0 rounded-full '
                + (isNewDraft || dirty ? 'bg-amber-500' : 'bg-emerald-500')
              }
            />
            <span className="truncate">{trip.name}</span>
          </h1>
        </div>
        {onEditTripMeta ? (
          <IconButton label="Sửa thông tin chuyến đi" title="Sửa thông tin chuyến đi" onClick={onEditTripMeta}>
            <Pencil size={15} />
          </IconButton>
        ) : (
          <Button asChild size="icon" variant="ghost" className="h-8 w-8">
            <Link to={`/trips/${trip.id}/edit`} aria-label="Sửa thông tin chuyến đi" title="Sửa chuyến đi">
              <Pencil size={15} />
            </Link>
          </Button>
        )}
      </div>

      <p className="mt-1 truncate text-xs text-slate-500">
        {trip.city?.trim() || 'Chưa chọn điểm đến'} · {day(trip.startDate)}–{day(trip.endDate)}
      </p>

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-[#EAF0F6] px-2.5 py-1.5 text-xs text-[#1E3A5F]">
        <span><MapPin className="inline" size={12} /> {stops.length} điểm</span>
        <span><Route className="inline" size={12} /> {activityCount} hoạt động</span>
        <span>{trip.adults} NL · {trip.children} TE</span>
        <span>
          {typeof totalDistanceKm === 'number' && totalDistanceKm > 0
            ? `${totalDistanceKm.toFixed(1)} km`
            : '— km'}
        </span>
      </div>

      <div
        className={
          'mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs '
          + (overBudget
            ? 'border-red-200 bg-red-50 text-red-800'
            : 'border-emerald-200 bg-emerald-50 text-emerald-900')
        }
      >
        <span className="inline-flex items-center gap-1.5">
          <WalletCards size={14} />
          <span>Đã chi <strong>{currency(costs.spent)}</strong></span>
        </span>
        <span
          className={
            'rounded-md px-2 py-0.5 font-bold '
            + (overBudget ? 'bg-red-100 text-red-800' : 'bg-white text-emerald-800 shadow-xs')
          }
        >
          {overBudget ? `Vượt ${currency(costs.overBudget)}` : `Còn lại ${currency(costs.remaining)}`}
        </span>
      </div>

      {showSaveBar && (
        <div className="mt-2.5 flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            disabled={
              savingPlan
              || (!dirty && !isNewDraft)
              || !trip.city?.trim()
              || stops.length === 0
            }
            onClick={() => void onSavePlan?.()}
            className="flex-1 bg-[#1E3A5F] text-xs font-semibold hover:bg-[#294E7B] disabled:opacity-50"
          >
            <Save size={14} />
            {savingPlan ? 'Đang lưu...' : isNewDraft ? 'Lưu lịch trình' : 'Lưu thay đổi'}
          </Button>
          {onDiscardDraft && dirty && !isNewDraft && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={savingPlan}
              onClick={onDiscardDraft}
              className="text-xs"
              title="Hoàn tác mọi thay đổi chưa lưu"
            >
              <RotateCcw size={13} />
              Hoàn tác
            </Button>
          )}
        </div>
      )}
    </header>
  )
}
