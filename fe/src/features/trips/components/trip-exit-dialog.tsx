import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'

export function TripExitGuardDialog({
  open,
  saving,
  onStay,
  onDiscardAndExit,
  onSaveAndExit,
}: {
  open: boolean
  saving: boolean
  onStay: () => void
  onDiscardAndExit: () => void
  onSaveAndExit: () => void | Promise<void>
}) {
  return (
    <Dialog open={open} onOpenChange={next => { if (!next) onStay() }}>
      <DialogContent
        title="Bạn có thay đổi chưa lưu"
        description="Lịch trình hiện đang ở chế độ bản nháp. Bạn muốn lưu lại hay hủy bỏ các thay đổi trước khi rời khỏi trang?"
      >
        <div className="mt-2 flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" disabled={saving} onClick={onStay}>
            Ở lại chỉnh sửa
          </Button>
          <Button type="button" variant="danger" disabled={saving} onClick={onDiscardAndExit}>
            Hủy thay đổi &amp; thoát
          </Button>
          <Button
            type="button"
            disabled={saving}
            className="bg-[#1E3A5F] hover:bg-brand-navy-hover"
            onClick={() => { void onSaveAndExit() }}
          >
            {saving ? 'Đang lưu...' : 'Lưu & thoát'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
