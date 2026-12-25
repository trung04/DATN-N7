import {
  AlertCircle,
  ArrowDown,
  ListTodo,
  LocateFixed,
  MapPin,
  Pencil,
  Plus,
  Route,
  Trash2,
} from 'lucide-react'
import { EmptyState } from '@/components/common'
import { Button } from '@/components/ui/button'
import { currency } from '@/lib/utils'
import type {
  Itinerary,
  ItineraryRoutingSummary,
  MapRouteDisplayScope,
  RoutingProfile,
  Stopover,
  TravelActivity,
} from '@/types/domain'
import {
  formatRoutingSummaryLine,
  isDayRoutingCurrent,
  orderedDayStopsWithCoords,
} from './routing-summary'
import { intervalOverlapsDay, stopOverlapsDay } from './trip-schedule'
import { ActivityModal } from './tray/activity-modal'
import { StopEditor } from './tray/stop-editor'
import { TrayControlRail } from './tray/tray-control-rail'
import { TrayHeader } from './tray/tray-header'
import { EditorHeader, IconButton, TimeRange } from './tray/tray-primitives'
import { formatTime24h, visibleStopNote, type DeleteTarget } from './tray/tray-utils'

export type { DeleteTarget }

type Props = {
  trip: Itinerary
  stops: Stopover[]
  activities: TravelActivity[]
  days: string[]
  activeDay: string
  activeStopId?: string
  stopForm: Stopover | null
  activityForm: TravelActivity | null
  isNewDraft?: boolean
  dirty?: boolean
  savingPlan?: boolean
  allowManualAdd?: boolean
  totalDistanceKm?: number | null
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
  onShareTrip?: () => void
  onDuplicateTrip?: () => void
  onChangeDay: (date: string) => void
  onAddStop: (date: string) => void
  onEditStop: (stop: Stopover, date: string) => void
  onChangeStop: (stop: Stopover) => void
  onSaveStop: () => Promise<void> | void
  onCancelStop: () => void
  onAddActivity: (stop: Stopover, date: string) => void
  onEditActivity: (activity: TravelActivity) => void
  onChangeActivity: (activity: TravelActivity) => void
  onSaveActivity: () => Promise<void> | void
  onCancelActivity: () => void
  onLocateStop: (stop: Stopover, date: string) => void
  onDelete: (target: DeleteTarget) => void
}

export function ItineraryTray({
  trip,
  stops,
  activities,
  days,
  activeDay,
  activeStopId,
  stopForm,
  activityForm,
  isNewDraft = false,
  dirty = false,
  savingPlan = false,
  allowManualAdd = false,
  totalDistanceKm = null,
  routingSummary = null,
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
  onShareTrip,
  onDuplicateTrip,
  onChangeDay,
  onAddStop,
  onEditStop,
  onChangeStop,
  onSaveStop,
  onCancelStop,
  onAddActivity,
  onEditActivity,
  onChangeActivity,
  onSaveActivity,
  onCancelActivity,
  onLocateStop,
  onDelete,
}: Props) {
  const activeDayNumber = Math.max(1, days.indexOf(activeDay) + 1)
  const visibleStops = stops
    .filter(stop => stopOverlapsDay(stop, activeDay))
    .sort((a, b) => a.start.localeCompare(b.start) || a.order - b.order)
  const dayCoords = orderedDayStopsWithCoords(stops, activeDay)
  const activeDayRouting = routingSummary?.days.find(d => d.date === activeDay)
  const activeDayRoutingCurrent = isDayRoutingCurrent(
    activeDayRouting,
    stops,
    activeDay,
    routingProfile,
  )
  const activeDayRoutingLine =
    activeDayRouting && activeDayRoutingCurrent
      ? formatRoutingSummaryLine(
          activeDayRouting.totalDistanceKm,
          activeDayRouting.totalTravelMinutes,
        )
      : ''
  const activeDayNeedsMapbox =
    dayCoords.length >= 2 &&
    (!activeDayRoutingCurrent ||
      activeDayRouting?.source !== 'mapbox_directions' ||
      !activeDayRouting.geometry)
  const activityCount = activities.filter(activity =>
    stops.some(stop => stop.id === activity.stopId),
  ).length

  const activityModalStop = activityForm
    ? stops.find(stop => stop.id === activityForm.stopId) ?? null
    : null
  const activityModalStopActivities = activityModalStop
    ? activities
        .filter(
          activity =>
            activity.stopId === activityModalStop.id &&
            intervalOverlapsDay(activity.start, activity.end, activeDay),
        )
        .sort((a, b) => a.start.localeCompare(b.start))
    : []

  return (
    <aside
      aria-label="Khay lịch trình"
      className="flex min-h-[560px] min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-[#F8FAFC] shadow-sm lg:h-full lg:min-h-0"
    >
      {stopForm ? (
        <>
          <EditorHeader
            title={stopForm.id ? 'Sửa điểm dừng' : 'Thêm điểm dừng'}
            subtitle={`Ngày ${Math.max(0, days.indexOf(stopForm.start.slice(0, 10))) + 1} · ${trip.name}`}
            onClose={onCancelStop}
          />
          <StopEditor
            value={stopForm}
            onChange={onChangeStop}
            onSave={onSaveStop}
            onCancel={onCancelStop}
          />
        </>
      ) : (
        <>
          <TrayHeader
            trip={trip}
            stops={stops}
            activities={activities}
            activityCount={activityCount}
            isNewDraft={isNewDraft}
            dirty={dirty}
            savingPlan={savingPlan}
            totalDistanceKm={totalDistanceKm}
            routingSummary={routingSummary}
            onSavePlan={onSavePlan}
            onDiscardDraft={onDiscardDraft}
            onEditTripMeta={onEditTripMeta}
            onShareTrip={onShareTrip}
            onDuplicateTrip={onDuplicateTrip}
          />

          <div className="flex min-h-0 flex-1 overflow-hidden">
            {/* Left 48px vertical minimalism control rail */}
            <TrayControlRail
              days={days}
              activeDay={activeDay}
              stops={stops}
              routingProfile={routingProfile}
              routeDisplayScope={routeDisplayScope}
              calculatingRoute={calculatingRoute}
              canCalculateRoute={canCalculateRoute}
              routeNeedsUpdate={routeNeedsUpdate}
              onChangeDay={date => {
                onCancelActivity()
                onChangeDay(date)
              }}
              onChangeRoutingProfile={onChangeRoutingProfile}
              onChangeRouteDisplayScope={onChangeRouteDisplayScope}
              onCalculateRoute={onCalculateRoute}
            />

            {/* Right timeline column + scoped in-tray activity modal */}
            <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
              <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 py-3 [scrollbar-gutter:stable]">
                {/* Day micro-header + routing summary pill */}
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                    <span>Ngày {activeDayNumber}</span>
                  </div>
                  {visibleStops.length >= 2 && activeDayRoutingLine && (
                    <span
                      className={
                        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ' +
                        (activeDayRoutingCurrent &&
                        activeDayRouting?.source === 'mapbox_directions'
                          ? 'border-[#D5E1EC] bg-white text-[#1E3A5F]'
                          : 'border-amber-200 bg-amber-50 text-amber-900')
                      }
                    >
                      <Route size={10} />
                      <span>{activeDayRoutingLine}</span>
                      <span className="opacity-60">·</span>
                      <span>
                        {activeDayRouting?.source === 'mapbox_directions'
                          ? 'Mapbox'
                          : 'AI'}
                      </span>
                    </span>
                  )}
                </div>

                {visibleStops.length >= 2 &&
                  (activeDayNeedsMapbox ||
                    (activeDayRoutingCurrent && activeDayRouting?.returnLeg)) && (
                    <div
                      className={
                        'mb-2.5 rounded-xl border px-2.5 py-1.5 text-[11px] ' +
                        (activeDayNeedsMapbox
                          ? 'border-amber-200 bg-amber-50/90 text-amber-900'
                          : 'border-[#D5E1EC] bg-[#EAF0F6]/70 text-[#1E3A5F]')
                      }
                    >
                      {activeDayRoutingCurrent && activeDayRouting?.returnLeg && (
                        <p className="opacity-90">
                          Chặng về điểm xuất phát:{' '}
                          {formatRoutingSummaryLine(
                            activeDayRouting.returnLeg.distanceKm,
                            activeDayRouting.returnLeg.durationMinutes,
                          )}
                        </p>
                      )}
                      {activeDayNeedsMapbox && (
                        <p className="flex items-center gap-1">
                          <AlertCircle size={12} className="shrink-0" />
                          <span>
                            {activeDayRoutingCurrent
                              ? 'Bấm biểu tượng Tính đường đi bên trái để vẽ tuyến Mapbox.'
                              : 'Lịch ngày này đã thay đổi — bấm Tính đường đi để cập nhật.'}
                          </span>
                        </p>
                      )}
                    </div>
                  )}

                {visibleStops.length ? (
                  <div className="grid min-w-0 gap-2.5">
                    {visibleStops.map((stop, index) => {
                      const displayNote = visibleStopNote(stop.note)
                      const leg =
                        index > 0 && activeDayRoutingCurrent
                          ? activeDayRouting?.legs.find(
                              item => item.toOrder === index + 1,
                            )
                          : undefined
                      const incomingLine = leg
                        ? formatRoutingSummaryLine(leg.distanceKm, leg.durationMinutes)
                        : index > 0 &&
                            (typeof stop.distanceKmFromPrevious === 'number' ||
                              typeof stop.travelMinutesFromPrevious === 'number')
                          ? formatRoutingSummaryLine(
                              stop.distanceKmFromPrevious,
                              stop.travelMinutesFromPrevious,
                            )
                          : ''
                      const stopActivities = activities
                        .filter(
                          activity =>
                            activity.stopId === stop.id &&
                            intervalOverlapsDay(activity.start, activity.end, activeDay),
                        )
                        .sort((a, b) => a.start.localeCompare(b.start))

                      return (
                        <div key={stop.id} className="min-w-0">
                          {incomingLine && (
                            <div className="mb-2 flex justify-center">
                              <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 shadow-2xs">
                                <ArrowDown size={10} className="text-[#1E3A5F]" />
                                <span>{incomingLine}</span>
                              </span>
                            </div>
                          )}

                          <article
                            className={
                              'min-w-0 rounded-xl border bg-white p-3 shadow-2xs transition ' +
                              (activeStopId === stop.id
                                ? 'border-[#1E3A5F] ring-1 ring-[#1E3A5F]'
                                : 'border-slate-200 hover:border-slate-300')
                            }
                          >
                            {/* Top row: numbered node + title + subtle ghost actions */}
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex min-w-0 items-start gap-2">
                                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#1E3A5F] text-[11px] font-bold text-white">
                                  {index + 1}
                                </span>
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <h2 className="break-words text-sm font-bold leading-snug text-slate-900">
                                      {stop.name}
                                    </h2>
                                    {!stop.placeId && (
                                      <span className="shrink-0 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                        Tùy chỉnh
                                      </span>
                                    )}
                                  </div>
                                  <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-slate-500">
                                    <MapPin size={11} className="shrink-0" />
                                    <span className="truncate">
                                      {stop.address || trip.city}
                                    </span>
                                  </p>
                                  {displayNote && (
                                    <p className="mt-1 line-clamp-2 break-words text-xs leading-4 text-slate-600">
                                      {displayNote}
                                    </p>
                                  )}
                                </div>
                              </div>

                              <div className="flex shrink-0 items-center gap-0.5">
                                <IconButton
                                  label={`Định vị ${stop.name}`}
                                  title="Định vị trên bản đồ"
                                  onClick={() => onLocateStop(stop, activeDay)}
                                >
                                  <LocateFixed size={14} />
                                </IconButton>
                                <IconButton
                                  label={`Sửa điểm dừng ${stop.name}`}
                                  title="Sửa điểm dừng"
                                  onClick={() => onEditStop(stop, activeDay)}
                                >
                                  <Pencil size={14} />
                                </IconButton>
                                <button
                                  type="button"
                                  aria-label={`Xóa điểm dừng ${stop.name}`}
                                  title="Xóa điểm dừng"
                                  onClick={() => onDelete({ kind: 'stop', id: stop.id })}
                                  className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-red-50 hover:text-red-600"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </div>

                            {/* Bottom compact row: time pill on left + numbered activity icon strip on right */}
                            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
                              <TimeRange
                                start={stop.start}
                                end={stop.end}
                                activeDay={activeDay}
                              />

                              <div
                                aria-label={`Hoạt động tại ${stop.name}`}
                                className="flex flex-wrap items-center gap-1"
                              >
                                <span
                                  title={`${stopActivities.length} hoạt động`}
                                  className="mr-0.5 text-slate-400"
                                >
                                  <ListTodo size={13} />
                                </span>
                                {stopActivities.map((activity, actIdx) => {
                                  const isEditingThis = activityForm?.id === activity.id
                                  const previewLabel = `${actIdx + 1}. ${activity.name} · ${formatTime24h(activity.start)}–${formatTime24h(activity.end)}${activity.cost > 0 ? ` · ${currency(activity.cost)}` : ''}`
                                  return (
                                    <div
                                      key={activity.id}
                                      className="group/act relative flex items-center"
                                    >
                                      <button
                                        type="button"
                                        aria-label={`Hoạt động ${actIdx + 1}: ${activity.name}`}
                                        aria-pressed={isEditingThis}
                                        title={previewLabel}
                                        onClick={() => onEditActivity(activity)}
                                        className={
                                          'flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-[11px] font-bold transition ' +
                                          (isEditingThis
                                            ? 'bg-[#1E3A5F] text-white shadow-xs'
                                            : 'bg-[#EAF0F6] text-[#1E3A5F] hover:bg-[#1E3A5F] hover:text-white')
                                        }
                                      >
                                        {actIdx + 1}
                                      </button>
                                      <span
                                        role="tooltip"
                                        className="pointer-events-none invisible absolute bottom-full right-0 z-30 mb-1.5 w-max max-w-[240px] truncate rounded-lg bg-slate-900 px-2 py-1 text-[10px] font-medium text-white opacity-0 shadow-md transition group-hover/act:visible group-hover/act:opacity-100"
                                      >
                                        {previewLabel}
                                      </span>
                                    </div>
                                  )
                                })}
                                <button
                                  type="button"
                                  aria-label={`Thêm hoạt động tại ${stop.name}`}
                                  title="Thêm hoạt động"
                                  onClick={() => onAddActivity(stop, activeDay)}
                                  className="flex h-6 w-6 items-center justify-center rounded-full border border-dashed border-slate-300 text-slate-500 transition hover:border-[#1E3A5F] hover:bg-[#EAF0F6] hover:text-[#1E3A5F]"
                                >
                                  <Plus size={12} />
                                </button>
                              </div>
                            </div>
                          </article>
                        </div>
                      )
                    })}
                  </div>
                ) : (
                  <EmptyState
                    title="Chưa có điểm dừng"
                    description={
                      trip.source === 'manual'
                        ? 'Chọn địa điểm trên bản đồ, nhấp đúp lên bản đồ để ghim điểm tùy chỉnh hoặc bấm nút Thêm điểm dừng bên dưới.'
                        : 'Chọn địa điểm trên bản đồ, nhấp đúp lên bản đồ để ghim điểm tùy chỉnh hoặc nhờ Trợ lý AI tạo lịch.'
                    }
                  />
                )}
              </div>

              {/* Slim bottom add-stop footer (manual planning only) */}
              {allowManualAdd && (
                <div className="shrink-0 border-t border-slate-200 bg-white px-3 py-2.5">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="w-full border border-dashed border-slate-300 bg-white font-semibold text-[#1E3A5F] hover:border-[#1E3A5F] hover:bg-[#EAF0F6]"
                    onClick={() => onAddStop(activeDay)}
                  >
                    <Plus size={14} />
                    Thêm điểm dừng vào ngày {activeDayNumber}
                  </Button>
                </div>
              )}

              {/* Scoped in-tray activity modal (never obscures the left Mapbox map or vertical rail) */}
              {activityForm && activityModalStop && (
                <ActivityModal
                  stop={activityModalStop}
                  dayNumber={activeDayNumber}
                  stopActivities={activityModalStopActivities}
                  value={activityForm}
                  onChange={onChangeActivity}
                  onSelectActivity={onEditActivity}
                  onAddNew={() => onAddActivity(activityModalStop, activeDay)}
                  onSave={onSaveActivity}
                  onDelete={activity =>
                    onDelete({
                      kind: 'activity',
                      id: activity.id,
                      stopId: activityModalStop.id,
                    })
                  }
                  onClose={onCancelActivity}
                />
              )}
            </div>
          </div>
        </>
      )}
    </aside>
  )
}
