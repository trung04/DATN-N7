import type { ReactNode } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Clock3,
  LocateFixed,
  MapPin,
  Pencil,
  Plus,
  RotateCcw,
  Route,
  Save,
  Trash2,
  WalletCards,
  X,
} from 'lucide-react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { EmptyState, FormField } from '@/components/common'
import { currency, day } from '@/lib/utils'
import type { Itinerary, RoutingDaySummary, Stopover, TravelActivity } from '@/types/domain'
import { intervalOverlapsDay, stopOverlapsDay } from './trip-schedule'
import { activityCostInputValue, itineraryCostSummary, parseActivityCostInput } from './itinerary-cost'

export type DeleteTarget = { kind: 'stop' | 'activity'; id: string; stopId?: string }

function formatRouting(kilometers?: number | null, minutes?: number | null): string {
  const values: string[] = []
  if (typeof kilometers === 'number' && Number.isFinite(kilometers) && kilometers >= 0)
    values.push(`${kilometers.toLocaleString('vi-VN', { maximumFractionDigits: 2 })} km`)
  if (typeof minutes === 'number' && Number.isFinite(minutes) && minutes >= 0)
    values.push(`${minutes.toLocaleString('vi-VN', { maximumFractionDigits: 0 })} phút`)
  return values.join(' · ')
}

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
  routingDays?: RoutingDaySummary[]
  routingCurrent?: boolean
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
  routingDays = [],
  routingCurrent = true,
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
  const visibleStops = stops.filter(stop => stopOverlapsDay(stop, activeDay))
  const activityFormDay = activityForm?.start.slice(0, 10)
  const editorOpen = Boolean(stopForm || (activityForm && !activityForm.id))
  const dayRouting = routingDays.find(item => item.date === activeDay)
  const dayTravel = routingCurrent ? formatRouting(dayRouting?.totalDistanceKm, dayRouting?.totalTravelMinutes) : ''
  const returnTravel = routingCurrent ? formatRouting(dayRouting?.returnLeg?.distanceKm, dayRouting?.returnLeg?.travelMinutes) : ''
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
          onSavePlan={onSavePlan}
          onDiscardDraft={onDiscardDraft}
          onEditTripMeta={onEditTripMeta}
        />
      )}

      {!editorOpen && (
        <DayTabs days={days} activeDay={activeDay} stops={stops} onChange={onChangeDay} />
      )}
      {!editorOpen && dayTravel && (
        <div aria-label="Tổng di chuyển trong ngày" className="flex items-center gap-2 border-b border-slate-200 bg-white px-4 py-3 text-sm text-[#1E3A5F]">
          <Route size={16} className="shrink-0" />
          <span>Di chuyển trong ngày: <strong>{dayTravel}</strong></span>
        </div>
      )}
      {!editorOpen && !routingCurrent && routingDays.length > 0 && (
        <p className="border-b border-amber-100 bg-amber-50 px-4 py-2 text-xs text-amber-900">Lịch đã chỉnh sửa; cần tính lại quãng đường và thời gian di chuyển.</p>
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
            {visibleStops.length ? (
              <div className="relative grid min-w-0 gap-3 pl-9 before:absolute before:bottom-2 before:left-[13px] before:top-2 before:w-0.5 before:bg-[#D5E1EC]">
                {visibleStops.map((stop, index) => {
                  const stopActivities = activities
                    .filter(
                      activity =>
                        activity.stopId === stop.id &&
                        intervalOverlapsDay(activity.start, activity.end, activeDay),
                    )
                    .sort((a, b) => a.start.localeCompare(b.start))
                  const incomingTravel = routingCurrent && (index > 0 || (stop.distanceKmFromPrevious ?? 0) > 0 || (stop.travelMinutesFromPrevious ?? 0) > 0)
                    ? formatRouting(stop.distanceKmFromPrevious, stop.travelMinutesFromPrevious) : ''
                  return (
                    <article
                      key={stop.id}
                      className={
                        'relative min-w-0 overflow-hidden rounded-xl border bg-white shadow-sm ' +
                        (activeStopId === stop.id
                          ? 'border-[#1E3A5F] ring-1 ring-[#1E3A5F]'
                          : 'border-slate-200')
                      }
                    >
                      {incomingTravel && (
                        <div aria-label={`Di chuyển đến ${stop.name}`} className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-slate-100 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                          <Route size={13} className="shrink-0" />
                          <span>{index === 0 ? 'Từ điểm xuất phát' : 'Từ địa điểm trước'} · {incomingTravel}</span>
                        </div>
                      )}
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
                  )
                })}
                {returnTravel && (
                  <div aria-label="Di chuyển đến điểm kết thúc" className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
                    <Route size={14} />
                    <span>Đến điểm kết thúc · {returnTravel}</span>
                  </div>
                )}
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

function TrayHeader({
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
          <h1 className="mt-1 flex items-center gap-2 truncate text-base font-bold text-slate-900">
            <span
              className={
                'h-2.5 w-2.5 shrink-0 rounded-full ' +
                (isNewDraft || dirty ? 'bg-amber-500' : 'bg-emerald-500')
              }
            />
            <span className="truncate">{trip.name}</span>
          </h1>
        </div>
        {onEditTripMeta ? (
          <IconButton
            label="Sửa thông tin chuyến đi"
            title="Sửa thông tin chuyến đi"
            onClick={onEditTripMeta}
          >
            <Pencil size={15} />
          </IconButton>
        ) : (
          <Button asChild size="icon" variant="ghost" className="h-8 w-8">
            <Link
              to={`/trips/${trip.id}/edit`}
              aria-label="Sửa thông tin chuyến đi"
              title="Sửa chuyến đi"
            >
              <Pencil size={15} />
            </Link>
          </Button>
        )}
      </div>

      <p className="mt-1 truncate text-xs text-slate-500">
        {trip.city?.trim() || 'Chưa chọn điểm đến'} · {day(trip.startDate)}–{day(trip.endDate)}
      </p>

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-[#EAF0F6] px-2.5 py-1.5 text-xs text-[#1E3A5F]">
        <span>
          <MapPin className="inline" size={12} /> {stops.length} điểm
        </span>
        <span>
          <Route className="inline" size={12} /> {activityCount} hoạt động
        </span>
        <span>
          {trip.adults} NL · {trip.children} TE
        </span>
        <span>
          {typeof totalDistanceKm === 'number' && totalDistanceKm > 0
            ? `${totalDistanceKm.toFixed(1)} km`
            : '— km'}
        </span>
      </div>

      <div
        className={
          'mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs ' +
          (overBudget
            ? 'border-red-200 bg-red-50 text-red-800'
            : 'border-emerald-200 bg-emerald-50 text-emerald-900')
        }
      >
        <span className="inline-flex items-center gap-1.5">
          <WalletCards size={14} />
          <span>
            Đã chi <strong>{currency(costs.spent)}</strong>
          </span>
        </span>
        <span
          className={
            'rounded-md px-2 py-0.5 font-bold ' +
            (overBudget
              ? 'bg-red-100 text-red-800'
              : 'bg-white text-emerald-800 shadow-xs')
          }
        >
          {overBudget
            ? `Vượt ${currency(costs.overBudget)}`
            : `Còn lại ${currency(costs.remaining)}`}
        </span>
      </div>

      {showSaveBar && (
        <div className="mt-2.5 flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            disabled={
              savingPlan ||
              (!dirty && !isNewDraft) ||
              !trip.city?.trim() ||
              stops.length === 0
            }
            onClick={() => void onSavePlan?.()}
            className="flex-1 bg-[#1E3A5F] text-xs font-semibold hover:bg-[#294E7B] disabled:opacity-50"
          >
            <Save size={14} />
            {savingPlan
              ? 'Đang lưu...'
              : isNewDraft
                ? 'Lưu lịch trình'
                : 'Lưu thay đổi'}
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

function EditorHeader({
  title,
  subtitle,
  onClose,
}: {
  title: string
  subtitle: string
  onClose: () => void
}) {
  return (
    <header className="flex shrink-0 items-center gap-2 border-b border-slate-200 bg-white px-3 py-2.5">
      <IconButton label="Đóng trình chỉnh sửa" onClick={onClose}>
        <X size={16} />
      </IconButton>
      <div className="min-w-0">
        <h1 className="truncate text-sm font-bold text-slate-900">{title}</h1>
        <p className="truncate text-xs text-slate-500">{subtitle}</p>
      </div>
    </header>
  )
}

function DayTabs({
  days,
  activeDay,
  stops,
  onChange,
}: {
  days: string[]
  activeDay: string
  stops: Stopover[]
  onChange: (date: string) => void
}) {
  const activeIndex = days.indexOf(activeDay)
  return (
    <div className="flex shrink-0 items-center gap-1 border-b border-slate-200 bg-white px-3 py-2">
      <IconButton
        label="Ngày trước"
        disabled={activeIndex <= 0}
        onClick={() => onChange(days[activeIndex - 1] ?? activeDay)}
      >
        <ChevronLeft size={15} />
      </IconButton>
      <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto rounded-lg bg-[#EAF0F6] p-1 [scrollbar-width:none]">
        {days.map((date, index) => {
          const count = stops.filter(stop => stopOverlapsDay(stop, date)).length
          const active = date === activeDay
          return (
            <button
              type="button"
              key={date}
              aria-pressed={active}
              onClick={() => onChange(date)}
              className={
                'shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ' +
                (active
                  ? 'bg-white font-semibold text-[#1E3A5F] shadow-xs'
                  : 'text-slate-600 hover:bg-white/70')
              }
            >
              Ngày {index + 1} · <span className="opacity-70">{count}</span>
            </button>
          )
        })}
      </div>
      <IconButton
        label="Ngày sau"
        disabled={activeIndex >= days.length - 1}
        onClick={() => onChange(days[activeIndex + 1] ?? activeDay)}
      >
        <ChevronRight size={15} />
      </IconButton>
    </div>
  )
}

function StopEditor({
  value,
  onChange,
  onSave,
  onCancel,
}: {
  value: Stopover
  onChange: (value: Stopover) => void
  onSave: () => Promise<void> | void
  onCancel: () => void
}) {
  const custom = Number.isFinite(value.lat) && Number.isFinite(value.lng) && !value.placeId
  const missingLocation = !value.placeId && (!Number.isFinite(value.lat) || !Number.isFinite(value.lng))
  return (
    <form
      className="flex min-h-0 flex-1 flex-col overflow-hidden bg-white"
      onSubmit={event => {
        event.preventDefault()
        void onSave()
      }}
    >
      <div className="grid min-h-0 flex-1 content-start gap-3 overflow-y-auto overflow-x-hidden p-4">
        {custom ? (
          <>
            <FormField label="Tên điểm dừng">
              <input
                required
                value={value.name}
                onChange={event => onChange({ ...value, name: event.target.value })}
              />
            </FormField>
            <FormField label="Địa chỉ">
              <input
                value={value.address}
                onChange={event => onChange({ ...value, address: event.target.value })}
                placeholder="Nhập địa chỉ hoặc ghi chú vị trí"
              />
            </FormField>
            <p className="rounded-lg bg-[#EAF0F6]/70 px-3 py-2 text-xs text-[#1E3A5F]">
              Vị trí đã chọn: <strong>{value.lat?.toFixed(5)}, {value.lng?.toFixed(5)}</strong> (nhấp đúp chỗ khác trên bản đồ để đổi tọa độ).
            </p>
          </>
        ) : missingLocation ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            <p className="font-semibold">Chưa chọn vị trí trên bản đồ</p>
            <p className="mt-1">
              Hãy chọn một địa điểm có sẵn trên bản đồ, tìm kiếm địa chỉ, hoặc <strong>nhấp đúp vào bất kỳ điểm nào trên bản đồ</strong> để ghim điểm dừng tùy chỉnh.
            </p>
          </div>
        ) : (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="text-sm font-semibold text-slate-800">{value.name}</p>
            <p className="mt-1 text-xs text-slate-500">{value.address}</p>
            <p className="mt-2 text-xs text-slate-500">
              Để đổi địa điểm, chọn marker khác trên bản đồ.
            </p>
          </div>
        )}
        <div className="grid min-w-0 grid-cols-2 gap-2">
          <FormField label="Bắt đầu">
            <input
              className="min-w-0"
              required
              type="datetime-local"
              value={value.start}
              onChange={event => onChange({ ...value, start: event.target.value })}
            />
          </FormField>
          <FormField label="Kết thúc">
            <input
              className="min-w-0"
              required
              type="datetime-local"
              value={value.end}
              onChange={event => onChange({ ...value, end: event.target.value })}
            />
          </FormField>
        </div>
        <FormField label="Ghi chú">
          <textarea
            className="min-h-24"
            value={value.note}
            onChange={event => onChange({ ...value, note: event.target.value })}
          />
        </FormField>
      </div>
      <div className="flex shrink-0 justify-end gap-2 border-t border-slate-200 p-3">
        <Button type="button" size="sm" variant="secondary" onClick={onCancel}>
          Hủy
        </Button>
        <Button size="sm" disabled={missingLocation}>
          {value.id ? 'Cập nhật điểm dừng' : 'Thêm điểm dừng'}
        </Button>
      </div>
    </form>
  )
}

function ActivityEditor({
  value,
  onChange,
  onSave,
  onCancel,
  panel = false,
}: {
  value: TravelActivity
  onChange: (value: TravelActivity) => void
  onSave: () => Promise<void> | void
  onCancel: () => void
  panel?: boolean
}) {
  return (
    <form
      className={
        panel
          ? 'flex min-h-0 flex-1 flex-col overflow-hidden bg-white'
          : 'grid gap-3 rounded-lg border border-slate-200 bg-white p-3'
      }
      onSubmit={event => {
        event.preventDefault()
        void onSave()
      }}
    >
      <div
        className={
          panel
            ? 'grid min-h-0 flex-1 content-start gap-3 overflow-y-auto p-4'
            : 'contents'
        }
      >
        <FormField label="Tên hoạt động">
          <input
            required
            value={value.name}
            onChange={event => onChange({ ...value, name: event.target.value })}
          />
        </FormField>
        <div className="grid min-w-0 grid-cols-2 gap-2">
          <FormField label="Bắt đầu">
            <input
              className="min-w-0"
              required
              type="datetime-local"
              value={value.start}
              onChange={event => onChange({ ...value, start: event.target.value })}
            />
          </FormField>
          <FormField label="Kết thúc">
            <input
              className="min-w-0"
              required
              type="datetime-local"
              value={value.end}
              onChange={event => onChange({ ...value, end: event.target.value })}
            />
          </FormField>
        </div>
        <FormField label="Chi phí (VND)">
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            placeholder="0"
            value={activityCostInputValue(value.cost)}
            onChange={event =>
              onChange({ ...value, cost: parseActivityCostInput(event.target.value) })
            }
          />
        </FormField>
        <FormField label="Ghi chú">
          <textarea
            className="min-h-20"
            value={value.note}
            onChange={event => onChange({ ...value, note: event.target.value })}
          />
        </FormField>
      </div>
      <div
        className={
          panel
            ? 'flex shrink-0 justify-end gap-2 border-t border-slate-200 p-3'
            : 'flex justify-end gap-2'
        }
      >
        <Button type="button" size="sm" variant="secondary" onClick={onCancel}>
          Hủy
        </Button>
        <Button size="sm">{value.id ? 'Cập nhật hoạt động' : 'Thêm hoạt động'}</Button>
      </div>
    </form>
  )
}

function TimeRange({
  start,
  end,
  compact = false,
  activeDay,
}: {
  start: string
  end: string
  compact?: boolean
  activeDay?: string
}) {
  const startDate = start.slice(0, 10)
  const endDate = end.slice(0, 10)
  const showStartDate = startDate !== endDate && (!activeDay || startDate !== activeDay)
  const showEndDate = startDate !== endDate && (!activeDay || endDate !== activeDay)
  return (
    <span
      className={
        'inline-flex flex-wrap items-center gap-1.5 rounded-lg bg-[#EAF0F6] px-2 py-1 text-[11px] font-semibold tabular-nums text-[#1E3A5F] ' +
        (compact ? 'whitespace-nowrap' : '')
      }
    >
      <Clock3 size={compact ? 11 : 12} />
      <span>
        {showStartDate ? `${formatShortDate(startDate)} · ` : ''}
        {formatTime24h(start)}
      </span>
      <span className="opacity-60">→</span>
      <span>
        {showEndDate ? `${formatShortDate(endDate)} · ` : ''}
        {formatTime24h(end)}
      </span>
    </span>
  )
}

function IconButton({
  label,
  title,
  disabled,
  onClick,
  children,
}: {
  label: string
  title?: string
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Button
      type="button"
      size="icon"
      variant="ghost"
      className="h-8 w-8 text-[#1E3A5F] hover:bg-[#EAF0F6]"
      aria-label={label}
      title={title}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </Button>
  )
}

function formatTime24h(value: string) {
  return value.slice(11, 16) || '00:00'
}

function formatShortDate(isoDate: string) {
  const [y, m, d] = isoDate.split('-')
  if (!y || !m || !d) return isoDate
  return `${d}/${m}/${y.slice(-2)}`
}
