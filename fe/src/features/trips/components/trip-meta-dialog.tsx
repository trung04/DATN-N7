import { FormField } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import type { Itinerary } from '@/types/domain'

export function TripMetaDialog({
  value,
  onChange,
  onSave,
  onClose,
}: {
  value: Itinerary | null
  onChange: (next: Itinerary) => void
  onSave: () => void
  onClose: () => void
}) {
  return (
    <Dialog open={Boolean(value)} onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent
        title="Sửa thông tin chuyến đi"
        description="Thay đổi chỉ áp dụng cho bản nháp cho đến khi bạn bấm Lưu."
      >
        {value && (
          <form
            className="grid gap-3"
            onSubmit={event => {
              event.preventDefault()
              onSave()
            }}
          >
            <FormField label="Tên chuyến đi">
              <input
                required
                value={value.name}
                onChange={e => onChange({ ...value, name: e.target.value })}
              />
            </FormField>
            <div className="grid grid-cols-2 gap-3">
              <FormField label="Bắt đầu">
                <input
                  type="date"
                  required
                  value={value.startDate}
                  onChange={e => onChange({ ...value, startDate: e.target.value })}
                />
              </FormField>
              <FormField label="Kết thúc">
                <input
                  type="date"
                  required
                  min={value.startDate}
                  value={value.endDate}
                  onChange={e => onChange({ ...value, endDate: e.target.value })}
                />
              </FormField>
              <FormField label="Người lớn">
                <input
                  type="number"
                  min="1"
                  max="100"
                  value={value.adults}
                  onChange={e => onChange({ ...value, adults: Number(e.target.value) })}
                />
              </FormField>
              <FormField label="Trẻ em">
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={value.children}
                  onChange={e => onChange({ ...value, children: Number(e.target.value) })}
                />
              </FormField>
            </div>
            <FormField label="Ngân sách (VND)">
              <input
                type="number"
                min="1"
                step="1"
                value={value.budget}
                onChange={e => onChange({ ...value, budget: Number(e.target.value) })}
              />
            </FormField>
            <FormField label="Ghi chú">
              <textarea
                value={value.note}
                onChange={e => onChange({ ...value, note: e.target.value })}
              />
            </FormField>
            <div className="mt-2 flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={onClose}>
                Hủy
              </Button>
              <Button type="submit">Áp dụng vào bản nháp</Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
