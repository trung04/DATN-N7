import { AlertCircle, ArrowDown, LocateFixed, MapPin, Pencil, Plus, Route, Trash2 } from 'lucide-react'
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
import { ActivityEditor } from './tray/activity-editor'
import { DayTabs } from './tray/day-tabs'
import { StopEditor } from './tray/stop-editor'
import { TrayHeader } from './tray/tray-header'
import { EditorHeader, IconButton, TimeRange } from './tray/tray-primitives'
import type { DeleteTarget } from './tray/tray-utils'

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
    (!activeDayRoutingCurrent || activeDayRouting?.source !== 'mapbox_directions' || !activeDayRouting.geometry)
  const activityFormDay = activityForm?.start.slice(0, 10)
  const editorOpen = Boolean(stopForm || (activityForm && !activityForm.id))
  const activityCount = activities.filter(activity =>
    stops.some(stop => stop.id === activity.stopId),
  ).length

  return (
    <aside
      aria-label="Khay lịch trình"
      className="flex min-h-[560px] min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-[#F8FAFC] shadow-sm lg:h-full lg:min-h-0"
    >
      {editorOpen ? (
        <EditorHeader
          title={
            stopForm
              ? stopForm.id
                ? 'Sửa điểm dừng'
                : 'Thêm điểm dừng'
              : 'Thêm hoạt động'
          }
          subtitle={`Ngày ${Math.max(0, days.indexOf(stopForm?.start.slice(0, 10) ?? activityFormDay ?? activeDay)) + 1} · ${trip.name}`}
          onClose={stopForm ? onCancelStop : onCancelActivity}
        />
      ) : (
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
          routingProfile={routingProfile}
          routeDisplayScope={routeDisplayScope}
          calculatingRoute={calculatingRoute}
          canCalculateRoute={canCalculateRoute}
          routeNeedsUpdate={routeNeedsUpdate}
          onChangeRoutingProfile={onChangeRoutingProfile}
          onChangeRouteDisplayScope={onChangeRouteDisplayScope}
          onCalculateRoute={onCalculateRoute}
          onSavePlan={onSavePlan}
          onDiscardDraft={onDiscardDraft}
          onEditTripMeta={onEditTripMeta}
        />
      )}

      {!editorOpen && (
        <DayTabs days={days} activeDay={activeDay} stops={stops} onChange={onChangeDay} />
      )}

      {stopForm ? (
        <StopEditor
          value={stopForm}
          onChange={onChangeStop}
          onSave={onSaveStop}
          onCancel={onCancelStop}
        />
      ) : activityForm && !activityForm.id ? (
        <ActivityEditor
          value={activityForm}
          panel
          onChange={onChangeActivity}
          onSave={onSaveActivity}
          onCancel={onCancelActivity}
        />
      ) : (
        <>
          <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 py-4 [scrollbar-gutter:stable]">
            {visibleStops.length >= 2 && (activeDayRoutingLine || activeDayNeedsMapbox) && (
              <div
                className={
                  'mb-3 rounded-xl border px-3 py-2 text-xs ' +
                  (activeDayRoutingCurrent && activeDayRouting?.source === 'mapbox_directions'
                    ? 'border-[#D5E1EC] bg-[#EAF0F6]/70 text-[#1E3A5F]'
                    : 'border-amber-200 bg-amber-50/80 text-amber-900')
                }
              >
                {activeDayRoutingLine && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <Route size={13} />
                      <span>Di chuyển ngày này: {activeDayRoutingLine}</span>
                    </span>
                    <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-semibold">
                      {activeDayRouting?.source === 'mapbox_directions'
                        ? 'Mapbox'
                        : 'Ước tính AI'}
                    </span>
                  </div>
                )}
                {activeDayRoutingCurrent && activeDayRouting?.returnLeg && (
                  <p className="mt-1 text-[11px] opacity-80">
                    Chặng về điểm xuất phát:{' '}
                    {formatRoutingSummaryLine(
                      activeDayRouting.returnLeg.distanceKm,
                      activeDayRouting.returnLeg.durationMinutes,
                    )}
                  </p>
                )}
                {activeDayNeedsMapbox && (
                  <p className="mt-1 flex items-center gap-1 text-[11px]">
                    <AlertCircle size={12} className="shrink-0" />
                    <span>
                      {activeDayRoutingCurrent
                        ? 'Bấm "Tính đường đi" để vẽ tuyến thực tế trên bản đồ.'
                        : 'Lịch ngày này đã thay đổi — bấm "Tính đường đi" để cập nhật quãng đường & tuyến.'}
                    </span>
                  </p>
                )}
              </div>
            )}
            {visibleStops.length ? (
              <div className="relative grid min-w-0 gap-3 pl-9 before:absolute before:bottom-2 before:left-[13px] before:top-2 before:w-0.5 before:bg-[#D5E1EC]">
                {visibleStops.map((stop, index) => {
                  const leg =
                    index > 0 && activeDayRoutingCurrent
                      ? activeDayRouting?.legs.find(item => item.toOrder === index + 1)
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
                        <div className="mb-1.5 inline-flex items-center gap-1 rounded-full border border-[#D5E1EC] bg-white px-2 py-0.5 text-[11px] font-medium text-[#1E3A5F] shadow-2xs">
                          <ArrowDown size={11} />
                          <span>Di chuyển: {incomingLine}</span>
                        </div>
                      )}
                      <article
                        className={
                          'relative min-w-0 overflow-hidden rounded-xl border bg-white shadow-sm ' +
                          (activeStopId === stop.id
                            ? 'border-[#1E3A5F] ring-1 ring-[#1E3A5F]'
                            : 'border-slate-200')
                        }
                      >
                      <span className="absolute -left-9 top-3 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-[#1E3A5F] text-xs font-bold text-white ring-4 ring-[#F8FAFC]">
                        {index + 1}
                      </span>
                      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-2 p-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <h2 className="truncate text-sm font-bold text-slate-900">
                              {stop.name}
                            </h2>
                            {!stop.placeId && (
                              <span className="shrink-0 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                Tùy chỉnh
                              </span>
                            )}
                          </div>
                          <p className="mt-1 flex items-center gap-1 truncate text-xs text-slate-500">
                            <MapPin size={12} className="shrink-0" />
                            <span className="truncate">{stop.address || trip.city}</span>
                          </p>
                          {stop.note && (
                            <p className="mt-1 line-clamp-2 break-words text-xs leading-4 text-slate-600">
                              {stop.note}
                            </p>
                          )}
                          <div className="mt-2">
                            <TimeRange start={stop.start} end={stop.end} activeDay={activeDay} />
                          </div>
                        </div>
                        <div className="flex shrink-0 gap-1">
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
                          <Button
                            type="button"
                            size="icon"
                            variant="danger"
                            className="h-8 w-8"
                            aria-label={`Xóa điểm dừng ${stop.name}`}
                            title="Xóa điểm dừng"
                            onClick={() => onDelete({ kind: 'stop', id: stop.id })}
                          >
                            <Trash2 size={14} />
                          </Button>
                        </div>
                      </div>
                      <div className="border-t border-slate-100 px-3 py-2.5">
                        <div className="mb-2 flex items-center justify-between text-xs text-slate-600">
                          <span>{stopActivities.length} hoạt động</span>
                          <IconButton
                            label={`Thêm hoạt động tại ${stop.name}`}
                            title="Thêm hoạt động"
                            onClick={() => onAddActivity(stop, activeDay)}
                          >
                            <Plus size={14} />
                          </IconButton>
                        </div>
                        <div className="grid min-w-0 gap-2">
                          {stopActivities.map(activity =>
                            activityForm?.id === activity.id ? (
                              <ActivityEditor
                                key={activity.id}
                                value={activityForm}
                                onChange={onChangeActivity}
                                onSave={onSaveActivity}
                                onCancel={onCancelActivity}
                              />
                            ) : (
                              <div
                                key={activity.id}
                                className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-2 overflow-hidden rounded-lg border-l-4 border-[#1E3A5F] bg-[#F1F5F9] px-2.5 py-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <strong className="block truncate text-slate-900">
                                    {activity.name}
                                  </strong>
                                  <div className="mt-1">
                                    <TimeRange start={activity.start} end={activity.end} compact />
                                  </div>
                                  {activity.note && (
                                    <p className="mt-1 line-clamp-2 break-words leading-4 text-slate-600 [overflow-wrap:anywhere]">
                                      {activity.note}
                                    </p>
                                  )}
                                  {activity.cost > 0 && (
                                    <p className="mt-1 font-medium text-[#1E3A5F]">
                                      {currency(activity.cost)}
                                    </p>
                                  )}
                                </div>
                                <div className="flex shrink-0 flex-col gap-1">
                                  <IconButton
                                    label={`Sửa hoạt động ${activity.name}`}
                                    title="Sửa hoạt động"
                                    onClick={() => onEditActivity(activity)}
                                  >
                                    <Pencil size={13} />
                                  </IconButton>
                                  <Button
                                    type="button"
                                    size="icon"
                                    variant="danger"
                                    className="h-7 w-7"
                                    aria-label={`Xóa hoạt động ${activity.name}`}
                                    title="Xóa hoạt động"
                                    onClick={() =>
                                      onDelete({
                                        kind: 'activity',
                                        id: activity.id,
                                        stopId: stop.id,
                                      })
                                    }
                                  >
                                    <Trash2 size={13} />
                                  </Button>
                                </div>
                              </div>
                            ),
                          )}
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
                description="Chọn địa điểm trên bản đồ, nhấp đúp lên bản đồ để ghim điểm tùy chỉnh hoặc nhờ Trợ lý AI tạo lịch."
              />
            )}
          </div>
          {!activityForm && (
            <div className="shrink-0 border-t border-slate-200 bg-white p-3">
              <Button
                className="w-full bg-[#1E3A5F] hover:bg-[#294E7B]"
                onClick={() => onAddStop(activeDay)}
              >
                <Plus size={15} />
                Thêm điểm dừng vào ngày {days.indexOf(activeDay) + 1}
              </Button>
            </div>
          )}
        </>
      )}
    </aside>
  )
}
