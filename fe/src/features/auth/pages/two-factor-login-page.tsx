import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { Card, Feedback, FormField } from '@/components/common'
import { Button } from '@/components/ui/button'
import { localReturnPath, loginDestination } from '@/lib/auth-navigation'
import { errorMessage } from '@/lib/utils'
import { api } from '@/services/api/client'
import { useSession } from '@/stores/session'

export function TwoFactorLoginPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const login = useSession(s => s.login)
  const [code, setCode] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const requestedReturnTo = localReturnPath(params.get('returnTo'))

  return (
    <Card className="auth-form-card p-6 sm:p-8">
      <h1 className="auth-form-title text-2xl font-semibold">Xác thực 2 bước</h1>
      <p className="mt-2 text-sm leading-6 text-slate-500">
        Nhập mã 6 chữ số từ ứng dụng xác thực hoặc một mã khôi phục.
      </p>
      <form
        className="mt-6 grid gap-4"
        onSubmit={async event => {
          event.preventDefault()
          setBusy(true)
          setMessage('')
          try {
            const result = await api.verifyTwoFactor(code.trim())
            login(result.user)
            navigate(
              loginDestination(result.user.role, requestedReturnTo || localReturnPath(result.returnTo)),
              { replace: true },
            )
          } catch (error) {
            setMessage(errorMessage(error))
          } finally {
            setBusy(false)
          }
        }}
      >
        <FormField label="Mã xác thực hoặc mã khôi phục">
          <input
            value={code}
            onChange={event => setCode(event.target.value.toUpperCase().slice(0, 9))}
            autoComplete="one-time-code"
            required
          />
        </FormField>
        <Feedback message={message} kind="error" />
        <Button disabled={busy}>{busy ? 'Đang xác minh...' : 'Xác minh'}</Button>
      </form>
      <p className="mt-5 text-center text-sm">
        <Link className="font-semibold text-brand-teal hover:underline" to="/dang-nhap">
          Quay lại đăng nhập
        </Link>
      </p>
    </Card>
  )
}
