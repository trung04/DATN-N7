import type { ReactNode } from 'react'
import { Feedback } from '@/components/common'
import { Button } from './button'
import { Dialog, DialogContent } from './dialog'

export interface ConfirmDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  children?: ReactNode
  error?: string
  confirmLabel?: string
  cancelLabel?: string
  confirmVariant?: 'default' | 'secondary' | 'danger'
  loading?: boolean
  disabled?: boolean
  onConfirm: () => void | Promise<void>
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  error,
  confirmLabel = 'Xác nhận',
  cancelLabel = 'Hủy',
  confirmVariant = 'danger',
  loading = false,
  disabled = false,
  onConfirm,
}: ConfirmDialogProps) {
  return (
    <Dialog open={open} onOpenChange={next => { if (!next && !loading) onOpenChange(false) }}>
      <DialogContent title={title} description={description}>
        {children}
        {error && <Feedback message={error} kind="error" />}
        <div className="mt-4 flex justify-end gap-2">
          <Button type="button" variant="secondary" disabled={loading} onClick={() => onOpenChange(false)}>
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={confirmVariant}
            disabled={loading || disabled}
            onClick={() => { void onConfirm() }}
          >
            {confirmLabel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
