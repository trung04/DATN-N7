import { useState } from 'react'
import type { ReactNode } from 'react'
import {
  Bike,
  Car,
  ChevronDown,
  ChevronUp,
  Footprints,
  Layers,
  Loader2,
  Navigation,
  Route,
} from 'lucide-react'
import type { MapRouteDisplayScope, RoutingProfile, Stopover } from '@/types/domain'
import { stopOverlapsDay } from '../trip-schedule'
import { formatShortDate } from './tray-utils'

const DAYS_PER_PAGE = 5

const PROFILE_OPTIONS: Array<{ value: RoutingProfile; label: string; Icon: typeof Car }> = [
  { value: 'driving', label: 'Ô tô', Icon: Car },
  { value: 'walking', label: 'Đi bộ', Icon: Footprints },
  { value: 'cycling', label: 'Xe đạp', Icon: Bike },
]

function RailTooltip({
  tooltip,
  children,
}: {
  tooltip: string
  children: ReactNode
}) {
  return (
    <div className="group/tip relative flex items-center justify-center">
      {children}
      <span
        role="tooltip"
        className="pointer-events-none invisible absolute left-full top-1/2 z-40 ml-2.5 -translate-y-1/2 whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-medium text-white opacity-0 shadow-lg transition-all duration-150 group-hover/tip:visible group-hover/tip:opacity-100 group-focus-within/tip:visible group-focus-within/tip:opacity-100"
      >
        <span className="absolute -left-1 top-1/2 h-2 w-2 -translate-y-1/2 rotate-45 bg-slate-900" />
        {tooltip}
      </span>
    </div>
  )
}

export function TrayControlRail({
  days,
  activeDay,
  stops,
  routingProfile = 'driving',
  routeDisplayScope = 'active_day',
  calculatingRoute = false,
  canCalculateRoute = false,
  routeNeedsUpdate = false,
  onChangeDay,
  onChangeRoutingProfile,
  onChangeRouteDisplayScope,
  onCalculateRoute,
}: {
  days: string[]
  activeDay: string
  stops: Stopover[]
  routingProfile?: RoutingProfile
  routeDisplayScope?: MapRouteDisplayScope
  calculatingRoute?: boolean
  canCalculateRoute?: boolean
  routeNeedsUpdate?: boolean
  onChangeDay: (date: string) => void
  onChangeRoutingProfile?: (profile: RoutingProfile) => void
  onChangeRouteDisplayScope?: (scope: MapRouteDisplayScope) => void
  onCalculateRoute?: () => Promise<void> | void
}) {
  const activeIndex = Math.max(0, days.indexOf(activeDay))
  const totalPages = Math.max(1, Math.ceil(days.length / DAYS_PER_PAGE))
  const derivedPage = Math.min(totalPages - 1, Math.floor(activeIndex / DAYS_PER_PAGE))

  const [manualPageState, setManualPageState] = useState<{
    anchorDay: string
    page: number
  } | null>(null)

  const currentPage =
    manualPageState && manualPageState.anchorDay === activeDay
      ? Math.min(totalPages - 1, Math.max(0, manualPageState.page))
      : derivedPage

  const pageStart = currentPage * DAYS_PER_PAGE
  const visibleDays = days.slice(pageStart, pageStart + DAYS_PER_PAGE)

  const goToPage = (nextPage: number) => {
    const clamped = Math.min(totalPages - 1, Math.max(0, nextPage))
    setManualPageState({ anchorDay: activeDay, page: clamped })
  }

  const nextScope: MapRouteDisplayScope =
    routeDisplayScope === 'active_day' ? 'all_days' : 'active_day'
  const scopeTooltip =
    routeDisplayScope === 'active_day'
      ? 'Đang hiện tuyến: Ngày đang chọn (bấm để xem toàn bộ lịch trình)'
      : 'Đang hiện tuyến: Toàn bộ lịch trình (bấm để xem ngày đang chọn)'

  const activeProfileLabel =
    PROFILE_OPTIONS.find(option => option.value === routingProfile)?.label ?? 'Ô tô'

  return (
    <nav
      aria-label="Điều khiển lịch trình"
      className="relative z-20 flex w-12 shrink-0 flex-col items-center justify-between border-r border-slate-200 bg-[#F8FAFC] py-2 select-none"
    >
      {/* Fixed 5-day pager block */}
      <div className="flex flex-col items-center gap-1">
        <RailTooltip tooltip="Nhóm ngày trước">
          <button
            type="button"
            aria-label="Nhóm ngày trước"
            disabled={currentPage <= 0}
            onClick={() => goToPage(currentPage - 1)}
            className="flex h-6 w-8 items-center justify-center rounded-md text-slate-500 transition hover:bg-slate-200/70 hover:text-[#1E3A5F] disabled:cursor-not-allowed disabled:opacity-30"
          >
            <ChevronUp size={14} />
          </button>
        </RailTooltip>

        <div className="flex min-h-[192px] flex-col items-center gap-1.5">
          {visibleDays.map((date, offset) => {
            const dayIndex = pageStart + offset
            const dayNumber = dayIndex + 1
            const stopCount = stops.filter(stop => stopOverlapsDay(stop, date)).length
            const active = date === activeDay
            return (
              <RailTooltip
                key={date}
                tooltip={`Ngày ${dayNumber} · ${formatShortDate(date)} · ${stopCount} điểm dừng`}
              >
                <button
                  type="button"
                  aria-label={`Ngày ${dayNumber}`}
                  aria-pressed={active}
                  onClick={() => {
                    setManualPageState(null)
                    onChangeDay(date)
                  }}
                  className={
                    'relative flex h-8 w-8 items-center justify-center rounded-lg text-[11px] font-bold transition ' +
                    (active
                      ? 'bg-[#1E3A5F] text-white shadow-xs'
                      : 'border border-slate-200 bg-white text-slate-700 hover:border-[#1E3A5F]/40 hover:bg-[#EAF0F6] hover:text-[#1E3A5F]')
                  }
                >
                  <span>N{dayNumber}</span>
                  {stopCount > 0 && (
                    <span
                      className={
                        'absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-bold leading-none ring-2 ' +
                        (active
                          ? 'bg-emerald-500 text-white ring-[#F8FAFC]'
                          : 'bg-slate-200 text-slate-700 ring-[#F8FAFC]')
                      }
                    >
                      {stopCount}
                    </span>
                  )}
                </button>
              </RailTooltip>
            )
          })}
        </div>

        <RailTooltip tooltip="Nhóm ngày tiếp theo">
          <button
            type="button"
            aria-label="Nhóm ngày tiếp theo"
            disabled={currentPage >= totalPages - 1}
            onClick={() => goToPage(currentPage + 1)}
            className="flex h-6 w-8 items-center justify-center rounded-md text-slate-500 transition hover:bg-slate-200/70 hover:text-[#1E3A5F] disabled:cursor-not-allowed disabled:opacity-30"
          >
            <ChevronDown size={14} />
          </button>
        </RailTooltip>

        {totalPages > 1 && (
          <span
            aria-label={`Trang ngày ${currentPage + 1} trên ${totalPages}`}
            className="text-[10px] font-semibold tabular-nums text-slate-400"
          >
            {currentPage + 1}/{totalPages}
          </span>
        )}
      </div>

      {/* Fixed bottom minimalism controls: transport + route actions */}
      {onCalculateRoute && (
        <div className="flex flex-col items-center gap-2 pt-2">
          <div className="h-px w-6 bg-slate-200" />

          {/* Transport mode icons */}
          <div
            role="group"
            aria-label="Phương tiện di chuyển"
            className="flex flex-col items-center gap-1"
          >
            {PROFILE_OPTIONS.map(({ value, label, Icon }) => {
              const active = routingProfile === value
              return (
                <RailTooltip key={value} tooltip={`Phương tiện: ${label}`}>
                  <button
                    type="button"
                    aria-label={label}
                    aria-pressed={active}
                    disabled={calculatingRoute}
                    onClick={() => onChangeRoutingProfile?.(value)}
                    className={
                      'flex h-8 w-8 items-center justify-center rounded-lg transition disabled:opacity-40 ' +
                      (active
                        ? 'bg-[#1E3A5F] text-white shadow-xs'
                        : 'text-slate-500 hover:bg-slate-200/70 hover:text-[#1E3A5F]')
                    }
                  >
                    <Icon size={15} />
                  </button>
                </RailTooltip>
              )
            })}
          </div>

          <div className="h-px w-6 bg-slate-200" />

          {/* Route actions */}
          <div className="flex flex-col items-center gap-1">
            <RailTooltip
              tooltip={
                calculatingRoute
                  ? 'Đang tính đường đi...'
                  : !canCalculateRoute
                    ? 'Cần ít nhất 2 điểm dừng có tọa độ trong cùng 1 ngày'
                    : routeNeedsUpdate
                      ? `Tính đường đi (${activeProfileLabel}) · Cần cập nhật`
                      : `Tính đường đi (${activeProfileLabel})`
              }
            >
              <button
                type="button"
                aria-label="Tính đường đi"
                disabled={calculatingRoute || !canCalculateRoute}
                onClick={() => void onCalculateRoute()}
                className={
                  'relative flex h-8 w-8 items-center justify-center rounded-lg transition disabled:cursor-not-allowed disabled:opacity-35 ' +
                  (routeNeedsUpdate && canCalculateRoute
                    ? 'border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                    : 'border border-slate-200 bg-white text-[#1E3A5F] hover:bg-[#EAF0F6]')
                }
              >
                {calculatingRoute ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : (
                  <Navigation size={15} />
                )}
                {routeNeedsUpdate && canCalculateRoute && !calculatingRoute && (
                  <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-amber-500 ring-2 ring-[#F8FAFC]" />
                )}
              </button>
            </RailTooltip>

            {onChangeRouteDisplayScope && (
              <RailTooltip tooltip={scopeTooltip}>
                <button
                  type="button"
                  aria-label={
                    routeDisplayScope === 'active_day'
                      ? 'Hiển thị tuyến: Ngày đang chọn'
                      : 'Hiển thị tuyến: Toàn bộ lịch trình'
                  }
                  aria-pressed={routeDisplayScope === 'all_days'}
                  onClick={() => onChangeRouteDisplayScope(nextScope)}
                  className={
                    'flex h-8 w-8 items-center justify-center rounded-lg transition ' +
                    (routeDisplayScope === 'all_days'
                      ? 'bg-[#EAF0F6] text-[#1E3A5F] ring-1 ring-[#1E3A5F]/25'
                      : 'text-slate-500 hover:bg-slate-200/70 hover:text-[#1E3A5F]')
                  }
                >
                  {routeDisplayScope === 'all_days' ? (
                    <Layers size={15} />
                  ) : (
                    <Route size={15} />
                  )}
                </button>
              </RailTooltip>
            )}
          </div>
        </div>
      )}
    </nav>
  )
}
