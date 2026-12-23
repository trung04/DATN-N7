import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { ArrowRight } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { z } from 'zod'
import { Card, Feedback, FormField, PasswordInput } from '@/components/common'
import { Button } from '@/components/ui/button'
import { localReturnPath, loginDestination } from '@/lib/auth-navigation'
import { errorMessage } from '@/lib/utils'
import { api, googleLoginUrl } from '@/services/api/client'
import { useSession } from '@/stores/session'
import type { Role } from '@/types/domain'
import { googleErrorMessage, loginPortalContent, loginPortals, loginSchema, roleLabel } from '../auth-shared'
import { GoogleIcon } from '../components/google-icon'

export function LoginPage({ expectedRole }: { expectedRole?: Role }) {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const login = useSession(s => s.login)
  const [message, setMessage] = useState('')
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof loginSchema>>({
    resolver: zodResolver(loginSchema),
    defaultValues: { username: '', password: '' },
  })
  const portal = expectedRole ? loginPortalContent[expectedRole] : null
  const PortalIcon = portal?.icon
  const showGoogleLogin = !expectedRole || expectedRole === 'tourist'
  const returnTo = localReturnPath(params.get('returnTo'))

  return (
    <Card className="auth-form-card p-6 sm:p-8">
      {portal && (
        <div className="auth-role">
          <span className="auth-role-icon">{PortalIcon && <PortalIcon size={17} />}</span>
          <span>{portal.label}</span>
        </div>
      )}
      <h1 className="auth-form-title text-2xl font-semibold">{portal?.title ?? 'Đăng nhập'}</h1>
      <p className="mt-2 text-sm leading-6 text-slate-500">
        {portal?.description ?? 'Tiếp tục khám phá và quản lý chuyến đi của bạn.'}
      </p>
      <form
        className="mt-6 grid gap-4"
        onSubmit={handleSubmit(async values => {
          setMessage('')
          try {
            const result = await api.login(values.username, values.password)
            if ('requiresTwoFactor' in result) {
              const query = new URLSearchParams()
              if (returnTo) query.set('returnTo', returnTo)
              navigate('/auth/two-factor' + (query.size ? `?${query.toString()}` : ''), { replace: true })
              return
            }
            if (expectedRole && result.role !== expectedRole) {
              try {
                await api.logout()
              } catch {
                /* Keep the role rejection visible even if session cleanup fails. */
              }
              setMessage(`Tài khoản này thuộc nhóm ${roleLabel[result.role]}. Hãy chọn đúng cổng đăng nhập bên dưới.`)
              return
            }
            login(result)
            navigate(loginDestination(result.role, returnTo), { replace: true })
          } catch (error) {
            setMessage(errorMessage(error))
          }
        })}
      >
        <FormField label="Tên đăng nhập hoặc email" error={errors.username?.message}>
          <input autoComplete="username" aria-invalid={Boolean(errors.username)} {...register('username')} />
        </FormField>
        <FormField label="Mật khẩu" error={errors.password?.message}>
          <PasswordInput autoComplete="current-password" aria-invalid={Boolean(errors.password)} {...register('password')} />
        </FormField>
        <div className="flex items-center justify-between text-sm">
          <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600 sm:text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-slate-300 accent-brand-teal"
              style={{ minHeight: 'auto', width: 'auto', margin: 0 }}
            />
            <span>Ghi nhớ đăng nhập</span>
          </label>
          <Link className="text-xs font-semibold text-brand-teal hover:underline sm:text-sm" to="/auth/forgot-password">
            Quên mật khẩu?
          </Link>
        </div>
        <Feedback message={message || googleErrorMessage(params.get('error'))} kind="error" />
        <Button disabled={isSubmitting}>{isSubmitting ? 'Đang đăng nhập...' : 'Đăng nhập'}</Button>
      </form>

      {showGoogleLogin && (
        <>
          <div className="my-4 flex items-center gap-3 text-xs text-slate-400">
            <span className="h-px flex-1 bg-slate-200" />
            HOẶC
            <span className="h-px flex-1 bg-slate-200" />
          </div>
          <Button
            variant="secondary"
            className="flex w-full items-center justify-center gap-2.5 font-medium"
            onClick={() => { window.location.assign(googleLoginUrl(returnTo)) }}
          >
            <GoogleIcon />
            Đăng nhập bằng Google
          </Button>
        </>
      )}

      {(!expectedRole || expectedRole === 'tourist') && (
        <p className="mt-6 text-center text-sm text-slate-600">
          Chưa có tài khoản?{' '}
          <Link className="font-semibold text-brand-teal hover:underline" to="/auth/register">
            Đăng ký du khách
          </Link>
        </p>
      )}

      <div className="mt-6 border-t border-slate-100 pt-5">
        <p className="mb-3 text-center text-xs font-medium uppercase tracking-wide text-slate-400">
          Chọn cổng đăng nhập
        </p>
        <nav aria-label="Cổng đăng nhập theo vai trò" className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {loginPortals.map(item => (
            <Link
              key={item.role}
              to={item.path}
              aria-current={item.role === expectedRole ? 'page' : undefined}
              className={
                'flex items-center justify-between rounded-lg border px-3 py-2.5 text-sm transition-colors '
                + (item.role === expectedRole
                  ? 'border-brand-teal bg-brand-teal-soft font-semibold text-brand-teal'
                  : 'border-slate-200 text-slate-600 hover:border-slate-300 hover:bg-slate-50')
              }
            >
              {item.label}
              {item.role !== expectedRole && <ArrowRight size={14} />}
            </Link>
          ))}
        </nav>
      </div>
    </Card>
  )
}
