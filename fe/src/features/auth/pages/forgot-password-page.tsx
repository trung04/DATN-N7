import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Card, Feedback, FormField } from '@/components/common'
import { Button } from '@/components/ui/button'
import { isMock, repo } from '@/services'
import { passwordResetErrorMessage } from '../auth-shared'
import { startOtpResendCooldown } from '../otp-cooldown'

export function ForgotPasswordPage() {
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  return (
    <Card className="auth-form-card p-6 sm:p-8">
      <h1 className="auth-form-title text-2xl font-semibold">Quên mật khẩu</h1>
      <p className="mt-2 text-sm leading-6 text-slate-500">
        Nhập email tài khoản để nhận mã đặt lại mật khẩu.
      </p>
      <form
        className="mt-6 grid gap-4"
        onSubmit={async event => {
          event.preventDefault()
          setBusy(true)
          setMessage('')
          const normalizedEmail = email.trim().toLowerCase()
          try {
            await repo.requestOtp(normalizedEmail)
            startOtpResendCooldown(normalizedEmail, 'password-reset')
            navigate('/auth/reset-password?email=' + encodeURIComponent(normalizedEmail))
          } catch (error) {
            setMessage(passwordResetErrorMessage(error))
          } finally {
            setBusy(false)
          }
        }}
      >
        <FormField label="Thư điện tử">
          <input
            type="email"
            required
            value={email}
            onChange={e => setEmail(e.target.value)}
            autoComplete="email"
          />
        </FormField>
        <Feedback message={message} kind="error" />
        <Button disabled={busy}>{busy ? 'Đang gửi...' : 'Gửi mã xác nhận'}</Button>
      </form>
      {isMock && <p className="mt-4 text-xs text-slate-500">Chế độ demo dùng mã 123456, không gửi email thật.</p>}
      <p className="mt-6 text-center text-sm text-slate-600">
        Nhớ lại mật khẩu?{' '}
        <Link className="font-semibold text-[#10545b] hover:underline" to="/dang-nhap">
          Đăng nhập
        </Link>
      </p>
    </Card>
  )
}
