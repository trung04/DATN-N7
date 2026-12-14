import { Navigate, useSearchParams } from 'react-router'
import { LoadingState } from '@/components/common'
import { localReturnPath, loginDestination } from '@/lib/auth-navigation'
import { useSession } from '@/stores/session'

export function GoogleCompletePage() {
  const [params] = useSearchParams()
  const user = useSession(s => s.user)
  const authReady = useSession(s => s.authReady)
  const returnTo = localReturnPath(params.get('returnTo'))
  if (!authReady) return <LoadingState />
  if (user) return <Navigate to={loginDestination(user.role, returnTo)} replace />

  const retryParams = new URLSearchParams({ error: 'google_session_failed' })
  if (returnTo) retryParams.set('returnTo', returnTo)
  return <Navigate to={'/auth/login?' + retryParams.toString()} replace />
}
