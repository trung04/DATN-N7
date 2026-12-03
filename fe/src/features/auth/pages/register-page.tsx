import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Hotel } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { z } from 'zod'
import { Card, Feedback, FormField } from '@/components/common'
import { Button } from '@/components/ui/button'
import { errorMessage } from '@/lib/utils'
import { isMock, repo } from '@/services'
import { api, googleLoginUrl } from '@/services/api/client'
import { apiErrorCode, loginPathByRole, partnerVerificationPath, registerSchema } from '../auth-shared'
import { GoogleIcon } from '../components/google-icon'
import { clearOtpResendCooldown, startOtpResendCooldown } from '../otp-cooldown'

export function RegisterPage({ partner = false }: { partner?: boolean }) {
  const navigate = useNavigate()
  const [message, setMessage] = useState('')
  const [existingEmail, setExistingEmail] = useState('')
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof registerSchema>>({
    resolver: zodResolver(registerSchema),
    defaultValues: { name: '', username: '', email: '', password: '', confirm: '' },
  })
  const verificationPath = partner ? partnerVerificationPath : '/auth/verify-otp'
  const verifyLink = (email: string) => verificationPath + '?email=' + encodeURIComponent(email)

  const submit = handleSubmit(async values => {
    setMessage('')
    setExistingEmail('')
    const email = values.email.trim().toLowerCase()
    try {
      const createAccount = partner ? api.registerHotelOwner : repo.register
      await createAccount(values.name, values.username, email, values.password)
      startOtpResendCooldown(email, 'verification')
      navigate(verifyLink(email))
    } catch (error) {
      const code = apiErrorCode(error)
      if (code === 'AUTH_EMAIL_DELIVERY_FAILED') {
        clearOtpResendCooldown(email, 'verification')
        navigate(verifyLink(email) + '&delivery=failed')
      } else if (code === 'USER_EMAIL_CONFLICT') {
        setExistingEmail(email)
        setMessage('Địa chỉ thư điện tử này đã được sử dụng. Nếu bạn đang chờ mã xác thực, hãy tiếp tục xác minh.')
      } else if (code === 'USERNAME_CONFLICT') {
        setMessage('Tên đăng nhập đã được sử dụng. Hãy chọn tên khác.')
      } else {
        setMessage(errorMessage(error))
      }
    }
  })

  return (
    <Card className="auth-form-card p-5 sm:p-7">
      {partner && (
        <div className="auth-role">
          <span className="auth-role-icon"><Hotel size={17} /></span>
          <span>Cổng đối tác khách sạn</span>
        </div>
      )}
      <h1 className="auth-form-title text-2xl font-semibold">
        {partner ? 'Đăng ký chủ khách sạn' : 'Tạo tài khoản du khách'}
      </h1>
      <p className="mt-2 text-sm text-slate-500">
        {partner
          ? 'Xác minh thư điện tử để tạo tài khoản quản lý khách sạn và phòng nghỉ.'
          : 'Dùng tài khoản để lưu sở thích, lịch trình và đặt phòng.'}
      </p>
      <form className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2" onSubmit={submit}>
        <FormField label="Họ tên" error={errors.name?.message}>
          <input autoComplete="name" {...register('name')} />
        </FormField>
        <FormField label="Tên đăng nhập" error={errors.username?.message}>
          <input autoComplete="username" {...register('username')} />
        </FormField>
        <div className="sm:col-span-2">
          <FormField label="Thư điện tử" error={errors.email?.message}>
            <input type="email" autoComplete="email" {...register('email')} />
          </FormField>
        </div>
        <FormField label="Mật khẩu" error={errors.password?.message} hint="Ít nhất 8 ký tự, có chữ và số.">
          <input type="password" autoComplete="new-password" {...register('password')} />
        </FormField>
        <FormField label="Xác nhận mật khẩu" error={errors.confirm?.message}>
          <input type="password" autoComplete="new-password" {...register('confirm')} />
        </FormField>
        {message && (
          <div className="sm:col-span-2">
            <Feedback message={message} kind="error" />
            {existingEmail && (
              <Link className="mt-2 inline-block text-sm font-semibold text-[#1E3A5F] hover:underline" to={verifyLink(existingEmail)}>
                Tiếp tục xác minh thư điện tử
              </Link>
            )}
          </div>
        )}
        <Button className="sm:col-span-2" disabled={isSubmitting}>
          {isSubmitting ? 'Đang tạo…' : 'Tiếp tục xác thực'}
        </Button>
      </form>
      {!partner && (
        <Button
          variant="secondary"
          className="mt-3 flex w-full items-center justify-center gap-2.5"
          disabled={isMock}
          onClick={() => { window.location.assign(googleLoginUrl()) }}
        >
          <GoogleIcon />
          Đăng ký bằng Google
        </Button>
      )}
      <p className="mt-4 text-center text-sm">
        Đã có tài khoản?{' '}
        <Link className="font-semibold text-[#1E3A5F] hover:underline" to={loginPathByRole[partner ? 'partner' : 'tourist']}>
          Đăng nhập
        </Link>
      </p>
    </Card>
  )
}
