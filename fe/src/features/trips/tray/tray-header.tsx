import { Link } from 'react-router'
import { Copy, MapPin, Pencil, RotateCcw, Route, Save, Share2, Users, WalletCards } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { currency, day } from '@/lib/utils'
import type {
  Itinerary,
  ItineraryRoutingSummary,
  Stopover,
  TravelActivity,
} from '@/types/domain'
import { itineraryCostSummary } from '../itinerary-cost'
import { formatRoutingSummaryLine } from '../routing-summary'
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
  routingSummary,
  onSavePlan,
  onDiscardDraft,
  onEditTripMeta,
  onShareTrip,
  onDuplicateTrip,
}: {
  trip: Itinerary
  stops: Stopover[]
  activities: TravelActivity[]
  activityCount: number
  isNewDraft: boolean
  dirty: boolean
  savingPlan: boolean
  totalDistanceKm: number | null
  routingSummary?: ItineraryRoutingSummary | null
  onSavePlan?: () => Promise<void> | void
  onDiscardDraft?: () => void
  onEditTripMeta?: () => void
  onShareTrip?: () => void
  onDuplicateTrip?: () => void
}) {
  const costs = itineraryCostSummary(trip.budget, stops, activities)
  const overBudget = costs.overBudget > 0
  const showSaveBar = Boolean(onSavePlan)
  const effectiveDistance = routingSummary?.totalDistanceKm ?? totalDistanceKm
  const effectiveMinutes = routingSummary?.totalTravelMinutes ?? null
  const routingBadge = formatRoutingSummaryLine(effectiveDistance, effectiveMinutes)
  const saveDisabled =
    savingPlan || (!dirty && !isNewDraft) || !trip.city?.trim() || stops.length === 0

  return (
    <header className="shrink-0 border-b border-slate-200 bg-white px-3 py-2.5">
      {/* Row 1: Back link + draft status (left) | Compact Save + Undo + Edit (top-right, pos 2) */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Link
            className="text-xs font-semibold text-[#1E3A5F] hover:underline"
            to="/trips"
          >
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

        <div className="flex shrink-0 items-center gap-1">
          {showSaveBar && (
            <Button
              type="button"
              size="sm"
              disabled={saveDisabled}
              onClick={() => void onSavePlan?.()}
              title={isNewDraft ? 'Lưu lịch trình' : 'Lưu thay đổi'}
              className="h-7 gap-1 bg-[#1E3A5F] px-2.5 text-[11px] font-semibold hover:bg-brand-navy-hover disabled:opacity-45"
            >
              <Save size={13} />
              <span>{savingPlan ? 'Đang lưu...' : 'Lưu'}</span>
            </Button>
          )}
          {showSaveBar && onDiscardDraft && dirty && !isNewDraft && (
            <IconButton
              label="Hoàn tác thay đổi"
              title="Hoàn tác mọi thay đổi chưa lưu"
              disabled={savingPlan}
              onClick={onDiscardDraft}
            >
              <RotateCcw size={14} />
            </IconButton>
          )}
          {!isNewDraft && onShareTrip && (
            <IconButton
              label="Chia sẻ lịch trình"
              title="Chia sẻ liên kết chỉ đọc"
              onClick={onShareTrip}
            >
              <Share2 size={14} />
            </IconButton>
          )}
          {!isNewDraft && onDuplicateTrip && (
            <IconButton
              label="Sao chép lịch trình"
              title="Tạo bản sao lịch trình này"
              onClick={onDuplicateTrip}
            >
              <Copy size={14} />
            </IconButton>
          )}
          {onEditTripMeta ? (
            <IconButton
              label="Sửa thông tin chuyến đi"
              title="Sửa thông tin chuyến đi"
              onClick={onEditTripMeta}
            >
              <Pencil size={14} />
            </IconButton>
          ) : (
            <Button asChild size="icon" variant="ghost" className="h-7 w-7">
              <Link
                to={`/trips/${trip.id}/edit`}
                aria-label="Sửa thông tin chuyến đi"
                title="Sửa chuyến đi"
              >
                <Pencil size={14} />
              </Link>
            </Button>
          )}
        </div>
      </div>

      {/* Row 2: Title + full destination/date (left) | Compact Budget badge directly below Save (right, pos 1) */}
      <div className="mt-2 flex items-start justify-between gap-2.5">
        <div className="min-w-0 flex-1">
          <h1 className="flex items-start gap-1.5 text-[15px] font-bold leading-snug text-slate-900">
            <span
              className={
                'mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ' +
                (isNewDraft || dirty ? 'bg-amber-500' : 'bg-emerald-500')
              }
            />
            <span className="break-words">{trip.name}</span>
          </h1>
          <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
            {trip.city?.trim() || 'Chưa chọn điểm đến'}
            {!(isNewDraft && trip.source === 'demo-planner') && trip.startDate && trip.endDate
              ? ` · ${day(trip.startDate)}–${day(trip.endDate)}` : ''}
          </p>
        </div>

        <div
          title={
            overBudget
              ? `Ngân sách ${currency(trip.budget)} · Đã chi ${currency(costs.spent)} · Vượt ${currency(costs.overBudget)}`
              : `Ngân sách ${currency(trip.budget)} · Đã chi ${currency(costs.spent)} · Còn lại ${currency(costs.remaining)}`
          }
          className={
            'shrink-0 rounded-lg border px-2 py-1 text-right text-[11px] leading-tight ' +
            (overBudget
              ? 'border-red-200 bg-red-50 text-red-800'
              : 'border-emerald-200 bg-emerald-50/90 text-emerald-900')
          }
        >
          <div className="flex items-center justify-end gap-1 text-[10px] opacity-85">
            <WalletCards size={11} className="shrink-0" />
            <span>Đã chi {currency(costs.spent)}</span>
          </div>
          <div className="mt-0.5 font-bold tabular-nums">
            {overBudget
              ? `Vượt ${currency(costs.overBudget)}`
              : `Còn ${currency(costs.remaining)}`}
          </div>
        </div>
      </div>

      {/* Row 3: Full-width overview metadata strip — zero truncation */}
      <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-lg bg-[#F1F5F9] px-2.5 py-1.5 text-[11px] font-medium text-[#1E3A5F]">
        <span className="inline-flex items-center gap-1">
          <MapPin size={11} className="shrink-0 opacity-75" />
          <span>{stops.length} điểm dừng</span>
        </span>
        <span className="text-slate-300">·</span>
        <span className="inline-flex items-center gap-1">
          <Route size={11} className="shrink-0 opacity-75" />
          <span>{activityCount} hoạt động</span>
        </span>
        <span className="text-slate-300">·</span>
        <span className="inline-flex items-center gap-1">
          <Users size={11} className="shrink-0 opacity-75" />
          <span>
            {trip.adults} NL · {trip.children} TE
          </span>
        </span>
        <span className="text-slate-300">·</span>
        <span className="font-semibold tabular-nums">{routingBadge || '— km'}</span>
      </div>
    </header>
  )
}
