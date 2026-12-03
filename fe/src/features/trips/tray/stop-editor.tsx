import { FormField } from '@/components/common'
import { Button } from '@/components/ui/button'
import type { Stopover } from '@/types/domain'

export function StopEditor({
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
