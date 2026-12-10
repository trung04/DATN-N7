import { Link } from 'react-router'
import { Bike, Car, Footprints, Loader2, MapPin, Navigation, Pencil, RotateCcw, Route, Save, WalletCards } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { currency, day } from '@/lib/utils'
import type {
  Itinerary,
  ItineraryRoutingSummary,
  MapRouteDisplayScope,
  RoutingProfile,
  Stopover,
  TravelActivity,
} from '@/types/domain'
import { itineraryCostSummary } from '../itinerary-cost'
import { formatRoutingSummaryLine } from '../routing-summary'
import { IconButton } from './tray-primitives'

const PROFILE_OPTIONS: Array<{ value: RoutingProfile; label: string; Icon: typeof Car }> = [
  { value: 'driving', label: 'Ô tô', Icon: Car },
  { value: 'walking', label: 'Đi bộ', Icon: Footprints },
  { value: 'cycling', label: 'Xe đạp', Icon: Bike },
]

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
  routingProfile = 'driving',
  routeDisplayScope = 'active_day',
  calculatingRoute = false,
  canCalculateRoute = false,
  routeNeedsUpdate = false,
  onChangeRoutingProfile,
  onChangeRouteDisplayScope,
  onCalculateRoute,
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
  routingSummary?: ItineraryRoutingSummary | null
  routingProfile?: RoutingProfile
  routeDisplayScope?: MapRouteDisplayScope
  calculatingRoute?: boolean
  canCalculateRoute?: boolean
  routeNeedsUpdate?: boolean
  onChangeRoutingProfile?: (profile: RoutingProfile) => void
  onChangeRouteDisplayScope?: (scope: MapRouteDisplayScope) => void
  onCalculateRoute?: () => Promise<void> | void
  onSavePlan?: () => Promise<void> | void
  onDiscardDraft?: () => void
  onEditTripMeta?: () => void
}) {
  const costs = itineraryCostSummary(trip.budget, stops, activities)
  const overBudget = costs.overBudget > 0
  const showSaveBar = Boolean(onSavePlan)
  const effectiveDistance = routingSummary?.totalDistanceKm ?? totalDistanceKm
  const effectiveMinutes = routingSummary?.totalTravelMinutes ?? null
  const routingBadge = formatRoutingSummaryLine(effectiveDistance, effectiveMinutes)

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
        <span>{routingBadge || '— km'}</span>
      </div>

      {onCalculateRoute && (
        <div className="mt-2 space-y-1.5 rounded-lg border border-slate-200 bg-slate-50/80 p-2">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5">
              {PROFILE_OPTIONS.map(({ value, label, Icon }) => {
                const active = routingProfile === value
                return (
                  <button
                    key={value}
                    type="button"
                    disabled={calculatingRoute}
                    aria-pressed={active}
                    onClick={() => onChangeRoutingProfile?.(value)}
                    className={
                      'inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition ' +
                      (active
                        ? 'bg-[#1E3A5F] text-white'
                        : 'text-slate-600 hover:bg-slate-100')
                    }
                  >
                    <Icon size={12} />
                    <span>{label}</span>
                  </button>
                )
              })}
            </div>
            <Button
              type="button"
              size="sm"
              variant={routeNeedsUpdate ? 'default' : 'secondary'}
              disabled={calculatingRoute || !canCalculateRoute}
              onClick={() => void onCalculateRoute()}
              className="h-7 gap-1 px-2.5 text-[11px] font-semibold"
              title="Gọi Mapbox Directions tính quãng đường & vẽ đường đi theo thứ tự điểm dừng"
            >
              {calculatingRoute ? (
                <Loader2 size={12} className="animate-spin" />
              ) : (
                <Navigation size={12} />
              )}
              <span>{calculatingRoute ? 'Đang tính...' : 'Tính đường đi'}</span>
            </Button>
          </div>
          {onChangeRouteDisplayScope && (
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-slate-500">Hiển thị tuyến:</span>
              <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5">
                {(
                  [
                    ['active_day', 'Ngày đang chọn'],
                    ['all_days', 'Toàn bộ lịch trình'],
                  ] as const
                ).map(([scope, label]) => (
                  <button
                    key={scope}
                    type="button"
                    aria-pressed={routeDisplayScope === scope}
                    onClick={() => onChangeRouteDisplayScope(scope)}
                    className={
                      'rounded px-2 py-0.5 text-[11px] font-medium transition ' +
                      (routeDisplayScope === scope
                        ? 'bg-[#EAF0F6] font-semibold text-[#1E3A5F]'
                        : 'text-slate-600 hover:text-slate-900')
                    }
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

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
