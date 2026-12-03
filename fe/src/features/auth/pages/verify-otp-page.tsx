import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { Card, Feedback, FormField } from '@/components/common'
import { Button } from '@/components/ui/button'
import { loginDestination } from '@/lib/auth-navigation'
import { errorMessage } from '@/lib/utils'
import { isMock, repo } from '@/services'
import { useSession } from '@/stores/session'
import { apiErrorCode, partnerRegisterPath, partnerVerificationPath } from '../auth-shared'
import { OtpResendButton } from '../components/otp-resend-button'
import { clearOtpResendCooldown, startOtpResendCooldown, useOtpResendCooldown } from '../otp-cooldown'

export function VerifyOtpPage({ partner = false }: { partner?: boolean }) {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const login = useSession(state => state.login)
  const email = params.get('email') ?? ''
  const deliveryFailed = params.get('delivery') === 'failed'
  const [otp, setOtp] = useState('')
  const [message, setMessage] = useState('')
  const [resendMessage, setResendMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [resending, setResending] = useState(false)
  const cooldown = useOtpResendCooldown(email, 'verification', !deliveryFailed)
  const verificationPath = partner ? partnerVerificationPath : '/auth/verify-otp'

  const verify = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy || otp.length !== 6 || !email) return
    setBusy(true)
    setMessage('')
    try {
      const verifiedUser = await repo.verifyOtp(email, otp)
      clearOtpResendCooldown(email, 'verification')
      login(verifiedUser)
      navigate(loginDestination(verifiedUser.role, null), { replace: true })
    } catch (error) {
      const code = apiErrorCode(error)
      if (code === 'AUTH_OTP_INVALID') {
        setMessage('Mã xác thực sai hoặc đã hết hạn. Hãy nhập lại hoặc yêu cầu mã mới.')
      } else if (code === 'AUTH_REGISTRATION_SESSION_UNAVAILABLE') {
        setMessage('Chưa thể mở phiên đăng nhập. Hãy gửi lại mã và thử lại.')
      } else {
        setMessage(errorMessage(error))
      }
    } finally {
      setBusy(false)
    }
  }

  const resend = async () => {
    setMessage('')
    setResendMessage('')
    setResending(true)
    try {
      await repo.resendOtp(email)
      startOtpResendCooldown(email, 'verification')
      setResendMessage(
        isMock
          ? 'Đã tạo lại mã xác thực.'
          : 'Nếu tài khoản đang chờ xác minh, mã mới sẽ được gửi qua thư điện tử.',
      )
      setOtp('')
      if (deliveryFailed) {
        navigate(verificationPath + '?email=' + encodeURIComponent(email), { replace: true })
      }
    } catch (error) {
      setMessage(errorMessage(error))
    } finally {
      setResending(false)
    }
  }

  return (
    <Card className="auth-form-card p-5 sm:p-7">
      <h1 className="auth-form-title text-2xl font-semibold">
        {partner ? 'Xác minh thư điện tử chủ khách sạn' : 'Xác thực tài khoản'}
      </h1>
      <p className="mt-2 wrap-anywhere text-sm text-slate-500">
        Nhập mã 6 chữ số đã gửi đến {email || 'thư điện tử của bạn'}.
      </p>
      {deliveryFailed && (
        <div className="mt-3">
          <Feedback
            message="Tài khoản đã được tạo nhưng email chưa gửi được. Hãy bấm Gửi lại mã để thử lại."
            kind="error"
          />
        </div>
      )}
      <form className="mt-4 grid gap-3" onSubmit={verify}>
        <FormField label="Mã xác thực">
          <input
            value={otp}
            onChange={e => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
          />
        </FormField>
        <Feedback message={message} kind="error" />
        <Button disabled={busy || resending || otp.length !== 6 || !email}>
          {busy ? 'Đang xác minh…' : 'Xác nhận'}
        </Button>
      </form>
      <OtpResendButton
        disabled={!email || busy}
        resending={resending}
        cooldown={cooldown}
        onClick={() => { void resend() }}
      />
      <Feedback message={resendMessage} />
      {partner && (
        <Link className="mt-3 block text-center text-sm font-semibold text-[#1E3A5F] hover:underline" to={partnerRegisterPath}>
          Quay lại đăng ký
        </Link>
      )}
    </Card>
  )
}
