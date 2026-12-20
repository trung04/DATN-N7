import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { Card, ErrorState, Feedback, FormField, LoadingState } from '@/components/common'
import { Button } from '@/components/ui/button'
import { fetchAllPages } from '@/lib/pagination'
import { dateTime, day, errorMessage } from '@/lib/utils'
import { api } from '@/services/api/client'
import { queryKeys } from '@/services/query-keys'
import type { AutomaticSettlementScheduleInput } from '@/types/domain'

const scheduleKey = ['admin-automatic-settlement-schedule'] as const
const weekdays = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật']
const monthDays = Array.from({ length: 31 }, (_, index) => `Ngày ${index + 1}`)
const checkbox = 'm-0! size-4! min-h-0! shrink-0 accent-[#1E3A5F]'

export function AutomaticSettlementSettings() {
  const queryClient = useQueryClient()
  const schedule = useQuery({ queryKey: scheduleKey, queryFn: api.automaticSettlementSchedule })
  const [draft, setDraft] = useState<AutomaticSettlementScheduleInput | null>(null)
  const current = schedule.data
  const input = draft ?? current
  const hotelIds = input?.hotelIds
  const selectedHotels = Boolean(input && hotelIds !== null)
  const hotels = useQuery({
    queryKey: queryKeys.admin.automaticSettlementActiveHotels,
    queryFn: () => fetchAllPages(page => api.adminHotels({ page, limit: 100, status: 'ACTIVE', sortBy: 'name', sortOrder: 'ASC' })),
    enabled: selectedHotels,
  })
  const save = useMutation({
    mutationFn: api.saveAutomaticSettlementSchedule,
    onSuccess: updated => {
      queryClient.setQueryData(scheduleKey, updated)
      setDraft(null)
    },
  })
  const cadence = input && { frequency: input.frequency, day: input.day, runTime: input.runTime }
  const validTime = Boolean(input && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(input.runTime))
  const useSavedPreview = Boolean(current?.enabled && current.frequency === cadence?.frequency &&
    current.day === cadence.day && current.runTime === cadence.runTime)
  const preview = useQuery({
    queryKey: queryKeys.admin.automaticSettlementPreview(cadence),
    queryFn: () => cadence ? api.previewAutomaticSettlementSchedule(cadence) : null,
    enabled: Boolean(input?.enabled && validTime && !useSavedPreview),
  })

  if (!input || !current) return schedule.isError
    ? <ErrorState message={errorMessage(schedule.error)} retry={() => { void schedule.refetch() }} />
    : <LoadingState label="Đang tải lịch chi trả…" />

  const next = useSavedPreview ? current : preview.data
  const outdated = input.revision !== current.revision
  const unavailableIds = hotels.data ? (hotelIds ?? []).filter(id => !hotels.data.some(hotel => hotel.id === id)) : []
  const canSave = Boolean(draft && validTime && !outdated &&
    (hotelIds === null || (hotelIds?.length && (!input.enabled || (hotels.data && !unavailableIds.length)))))

  function update(changes: Partial<AutomaticSettlementScheduleInput>) {
    if (!input) return
    save.reset()
    const { enabled, frequency, day, runTime, hotelIds, revision } = input
    setDraft({ enabled, frequency, day, runTime, hotelIds, revision, ...changes })
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (canSave && draft && !save.isPending) save.mutate(draft)
  }

  function reload() {
    save.reset()
    setDraft(null)
    void schedule.refetch()
  }

  return <Card className="min-w-0 overflow-hidden">
    <div className="border-b border-slate-200 bg-slate-50 px-4 py-3 sm:px-5">
      <h2 className="font-semibold text-slate-900">Chi trả tự động cho khách sạn</h2>
      <p className="mt-1 text-sm text-slate-600">Đến lịch, hệ thống lập bảng kê, tự duyệt và gửi lệnh chi qua payOS.</p>
    </div>
    <form onSubmit={submit} className="space-y-4 p-4 sm:p-5">
      <fieldset disabled={save.isPending} className="min-w-0 space-y-4">
        <label className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <input type="checkbox" className={checkbox} checked={input.enabled} onChange={event => update({ enabled: event.target.checked })} />
          Bật chi trả tự động
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          <FormField label="Chu kỳ">
            <select value={input.frequency} onChange={event => update({ frequency: event.target.value === 'WEEKLY' ? 'WEEKLY' : 'MONTHLY', day: 1 })}>
              <option value="WEEKLY">Hằng tuần</option>
              <option value="MONTHLY">Hằng tháng</option>
            </select>
          </FormField>
          <FormField label="Ngày chạy">
            <select value={input.day} onChange={event => update({ day: Number(event.target.value) })}>
              {(input.frequency === 'WEEKLY' ? weekdays : monthDays).map((label, index) => <option key={label} value={index + 1}>{label}</option>)}
            </select>
          </FormField>
          <FormField label="Giờ chạy (giờ Việt Nam)">
            <input type="time" required value={input.runTime} onChange={event => update({ runTime: event.target.value })} />
          </FormField>
        </div>
        {input.frequency === 'MONTHLY' && input.day > 28 && <p className="text-sm text-slate-600">Tháng thiếu ngày đã chọn sẽ chạy vào ngày cuối tháng.</p>}
        <FormField label="Phạm vi áp dụng">
          <select value={selectedHotels ? 'selected' : 'all'} onChange={event => update({ hotelIds: event.target.value === 'all' ? null : [] })}>
            <option value="all">Tất cả khách sạn đang hoạt động</option>
            <option value="selected">Khách sạn được chọn</option>
          </select>
        </FormField>
        {selectedHotels && <fieldset className="max-h-56 space-y-2 overflow-y-auto rounded-lg border border-slate-200 p-3">
          <legend className="px-1 text-sm font-medium">Khách sạn ({hotelIds?.length ?? 0} đã chọn)</legend>
          {hotels.isPending && <LoadingState label="Đang tải khách sạn…" />}
          {hotels.isError && <ErrorState message={errorMessage(hotels.error)} retry={() => { void hotels.refetch() }} />}
          {hotels.data?.length === 0 && <p className="text-sm text-slate-600">Chưa có khách sạn đang hoạt động.</p>}
          {hotels.data?.map(hotel => <label key={hotel.id} className="flex items-center gap-2 text-sm text-slate-800">
            <input type="checkbox" className={checkbox} checked={hotelIds?.includes(hotel.id) ?? false}
              onChange={event => update({ hotelIds: event.target.checked ? [...(hotelIds ?? []), hotel.id] : (hotelIds ?? []).filter(id => id !== hotel.id) })} />
            {hotel.name}
          </label>)}
          {unavailableIds.length > 0 && <button type="button" className="text-sm font-medium text-[#1E3A5F] underline"
            onClick={() => update({ hotelIds: (hotelIds ?? []).filter(id => !unavailableIds.includes(id)) })}>
            Bỏ {unavailableIds.length} khách sạn đã ngừng hoạt động
          </button>}
        </fieldset>}
      </fieldset>
      {input.enabled && validTime && <div className="space-y-1 rounded-lg bg-slate-50 p-3 text-sm text-slate-700" aria-live="polite">
        <p className="font-semibold text-slate-900">Kỳ chi trả tiếp theo</p>
        {next?.nextRunAt && next.nextPeriod && <>
          <p><time dateTime={next.nextRunAt}>{dateTime(next.nextRunAt)}</time> (giờ Việt Nam)</p>
          <p>Đơn trả phòng từ {day(next.nextPeriod.periodStart)} đến {day(next.nextPeriod.periodEnd)}</p>
        </>}
        {!useSavedPreview && preview.isFetching && <p>Đang tính lịch…</p>}
        {!useSavedPreview && preview.isError && <Feedback message={errorMessage(preview.error)} kind="error" />}
      </div>}
      {current.lastRunAt && <p className="text-sm text-slate-600">Lần chạy gần nhất <time dateTime={current.lastRunAt}>{dateTime(current.lastRunAt)}</time></p>}
      {current.lastRunIssues.length > 0 && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
        Không xử lý được kỳ chi trả cho {current.lastRunIssues.map(issue => issue.hotelName).join(', ')}.
      </p>}
      <Feedback message={outdated ? 'Lịch chi trả đã thay đổi. Hãy tải lại cấu hình.' : save.isError ? errorMessage(save.error) : save.isSuccess ? 'Đã lưu lịch chi trả.' : undefined}
        kind={outdated || save.isError ? 'error' : 'success'} />
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={!canSave || save.isPending}>{save.isPending ? 'Đang lưu…' : 'Lưu cấu hình'}</Button>
        {(outdated || save.isError) && <Button type="button" variant="secondary" onClick={reload}>Tải lại</Button>}
        <Link className="text-sm font-medium text-[#1E3A5F] hover:underline" to="/admin/settlements">Xem bảng kê chi trả</Link>
      </div>
    </form>
  </Card>
}
