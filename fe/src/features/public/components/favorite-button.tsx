import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { Heart } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useFavorites } from '@/hooks/data'
import { errorMessage } from '@/lib/utils'
import { isMock, repo } from '@/services'
import { api } from '@/services/api/client'
import { queryKeys } from '@/services/query-keys'
import { useSession } from '@/stores/session'

export function FavoriteButton({ id, targetType }: { id: string; targetType: 'PLACE' | 'HOTEL' }) {
  const user = useSession(s => s.user)
  const location = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [message, setMessage] = useState('')
  const { data: favorites } = useFavorites()
  const saved = favorites?.some(favorite => favorite.targetId === id && favorite.targetType === targetType) ?? false

  return (
    <div className="flex items-center gap-2">
      <Button
        type="button"
        variant="secondary"
        size="sm"
        aria-label={saved ? 'Bỏ yêu thích' : 'Lưu yêu thích'}
        onClick={async () => {
          if (!user || user.role !== 'tourist') {
            navigate('/dang-nhap?returnTo=' + encodeURIComponent(location.pathname + location.search))
            return
          }
          try {
            if (isMock) await repo.toggleFavorite(user.id, id)
            else await api.toggleMyFavorite(targetType, id)
            if (targetType === 'PLACE') {
              void repo.recordRecommendationInteraction(id, 'favorite').catch(() => undefined)
            }
            await queryClient.invalidateQueries({ queryKey: queryKeys.favorites(user.id) })
            setMessage(saved ? 'Đã bỏ yêu thích' : 'Đã lưu yêu thích')
          } catch (error) {
            setMessage(errorMessage(error))
          }
        }}
      >
        <Heart size={16} fill={saved ? 'currentColor' : 'none'} />
        {saved ? 'Đã lưu' : 'Yêu thích'}
      </Button>
      {message && <span role="status" className="text-xs text-slate-500">{message}</span>}
    </div>
  )
}
