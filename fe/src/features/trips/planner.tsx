import { useEffect } from 'react'
import { useNavigate } from 'react-router'
import { LoadingState } from '@/components/common'
import { useSession } from '@/stores/session'
import { useTripDraftStore } from '@/stores/trip-draft'

export function PlannerPage() {
  const user = useSession(s => s.user)
  const initBlankAiDraft = useTripDraftStore(s => s.initBlankAiDraft)
  const navigate = useNavigate()

  useEffect(() => {
    initBlankAiDraft(user?.id ?? 'guest')
    navigate('/trips/draft', { replace: true })
  }, [initBlankAiDraft, navigate, user?.id])

  return <LoadingState />
}
