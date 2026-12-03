import { Button } from '@/components/ui/button'
import { formatOtpCountdown } from '../otp-cooldown'

export function OtpResendButton({
  disabled,
  resending,
  cooldown,
  onClick,
  sendingLabel = 'Đang gửi mã…',
}: {
  disabled: boolean
  resending: boolean
  cooldown: number
  onClick: () => void
  sendingLabel?: string
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      className="mt-3 w-full"
      disabled={disabled || resending || cooldown > 0}
      onClick={onClick}
    >
      {resending ? sendingLabel : cooldown > 0 ? `Gửi lại mã sau ${formatOtpCountdown(cooldown)}` : 'Gửi lại mã'}
    </Button>
  )
}
