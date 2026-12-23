import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { z } from 'zod'
import { Card, Feedback, FormField, PasswordInput } from '@/components/common'
import { Button } from '@/components/ui/button'
import { errorMessage } from '@/lib/utils'
import { api } from '@/services/api/client'
import { passwordResetErrorMessage, resetSchema } from '../auth-shared'
import { OtpResendButton } from '../components/otp-resend-button'
import { clearOtpResendCooldown, startOtpResendCooldown, useOtpResendCooldown } from '../otp-cooldown'

export function ResetPasswordPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [message, setMessage] = useState('')
  const email = params.get('email') ?? ''
  const [resending, setResending] = useState(false)
  const [resendMessage, setResendMessage] = useState('')
  const cooldown = useOtpResendCooldown(email, 'password-reset')
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof resetSchema>>({
    resolver: zodResolver(resetSchema),
    defaultValues: { otp: '', password: '', confirm: '' },
  })

  return (
    <Card className="auth-form-card p-6 sm:p-8">
      <h1 className="auth-form-title text-2xl font-semibold">Đặt lại mật khẩu</h1>
      <p className="mt-2 text-sm leading-6 text-slate-500">
        Tài khoản: <strong className="font-medium text-slate-700">{email || 'chưa chọn'}</strong>
      </p>
      <form
        className="mt-6 grid gap-4"
        onSubmit={handleSubmit(async values => {
          try {
            await api.resetPassword(email, values.password, values.otp)
            clearOtpResendCooldown(email, 'password-reset')
            navigate('/dang-nhap?reset=1')
          } catch (error) {
            setMessage(errorMessage(error))
          }
        })}
      >
        <FormField label="Mã xác thực" error={errors.otp?.message}>
          <input inputMode="numeric" autoComplete="one-time-code" aria-invalid={Boolean(errors.otp)} {...register('otp')} />
        </FormField>
        <FormField label="Mật khẩu mới" error={errors.password?.message}>
          <PasswordInput autoComplete="new-password" aria-invalid={Boolean(errors.password)} {...register('password')} />
        </FormField>
        <FormField label="Xác nhận mật khẩu" error={errors.confirm?.message}>
          <PasswordInput autoComplete="new-password" aria-invalid={Boolean(errors.confirm)} {...register('confirm')} />
        </FormField>
        <Feedback message={message} kind="error" />
        <Button disabled={isSubmitting || !email}>Lưu mật khẩu mới</Button>
      </form>
      <Feedback message={resendMessage} />
      <OtpResendButton
        disabled={!email}
        resending={resending}
        cooldown={cooldown}
        sendingLabel="Đang gửi mã..."
        onClick={async () => {
          setResending(true)
          try {
            await api.requestOtp(email)
            startOtpResendCooldown(email, 'password-reset')
            setResendMessage('Mã đặt lại mật khẩu đã được gửi.')
            setMessage('')
          } catch (error) {
            setResendMessage('')
            setMessage(passwordResetErrorMessage(error))
          } finally {
            setResending(false)
          }
        }}
      />
      <p className="mt-6 text-center text-sm text-slate-600">
        Quay lại{' '}
        <Link className="font-semibold text-brand-teal hover:underline" to="/dang-nhap">
          Đăng nhập
        </Link>
      </p>
    </Card>
  )
}
