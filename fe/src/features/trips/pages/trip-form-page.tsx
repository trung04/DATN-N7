import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowRight } from 'lucide-react'
import { Card, EmptyState, Feedback, FormField, LoadingState, PageHeader } from '@/components/common'
import { Button } from '@/components/ui/button'
import { useMyItineraries, usePublicPlace, usePublicPlaceOptions } from '@/hooks/data'
import { getTopCities } from '@/lib/featured-cities'
import { errorMessage, todayPlus } from '@/lib/utils'
import { api } from '@/services/api/client'
import { queryKeys } from '@/services/query-keys'
import { useSession } from '@/stores/session'
import { useTripDraftStore } from '@/stores/trip-draft'
import type { Itinerary, Stopover } from '@/types/domain'

const blankTrip = (city = '', name = ''): Itinerary => ({
  id: '',
  userId: '',
  name,
  city,
  startDate: todayPlus(7),
  endDate: todayPlus(9),
  adults: 2,
  children: 0,
  budget: 6000000,
  note: '',
  source: 'manual',
  status: 'DRAFT',
})

export function TripFormPage() {
  const { id } = useParams()
  const [searchParams] = useSearchParams()
  const user = useSession(state => state.user)
  const initFromManualForm = useTripDraftStore(state => state.initFromManualForm)
  const navigate = useNavigate()
  const { data, isLoading } = useMyItineraries()
  const { data: placeOptions, isLoading: placeOptionsLoading, isError: placeOptionsError } = usePublicPlaceOptions()
  const initialPlaceId = id ? null : searchParams.get('placeId')
  const { data: selectedPlace, isLoading: selectedPlaceLoading } = usePublicPlace(initialPlaceId ?? undefined)
  const queryClient = useQueryClient()
  const [formDraft, setFormDraft] = useState<{ routeId?: string; form: Itinerary } | null>(null)
  const [message, setMessage] = useState('')
  const topCities = getTopCities(placeOptions, 1)
  const initialCity = searchParams.get('city') ?? topCities[0] ?? ''
  const initialPlaceName = searchParams.get('placeName')
  const baseForm =
    formDraft && formDraft.routeId === id
      ? formDraft.form
      : data?.trips.find(item => item.id === id)
        ?? blankTrip(initialCity, initialPlaceName ? `Chuyến đi ${initialPlaceName}` : '')
  const cityOptions = [
    ...new Set([baseForm.city, ...(placeOptions?.cities ?? [])].filter(Boolean)),
  ]
  const resolvedCity = baseForm.city || (!id ? (initialCity || cityOptions[0] || '') : '')
  const form = resolvedCity === baseForm.city ? baseForm : { ...baseForm, city: resolvedCity }

  if (isLoading || (Boolean(initialPlaceId) && selectedPlaceLoading)) return <LoadingState />
  if (id && !data?.trips.some(item => item.id === id)) {
    return (
      <div className="container-app section-pad">
        <EmptyState title="Không tìm thấy chuyến đi" />
      </div>
    )
  }

  const set = <K extends keyof Itinerary>(key: K, value: Itinerary[K]) =>
    setFormDraft({ routeId: id, form: { ...form, [key]: value } })

  return (
    <div className="container-app section-pad">
      <PageHeader
        title={id ? 'Chỉnh sửa thông tin chuyến đi' : 'Tạo chuyến đi thủ công'}
        description={
          id
            ? 'Cập nhật tên, điểm đến, thời gian và ngân sách cho chuyến đi.'
            : 'Điền thông tin cơ bản rồi chuyển sang bản nháp để tìm và thêm điểm dừng trên bản đồ. Chuyến đi chỉ được lưu khi bạn bấm Lưu.'
        }
      />
      <Card className="max-w-2xl p-6">
        <form
          className="grid gap-4"
          onSubmit={async event => {
            event.preventDefault()
            try {
              if (
                !form.name.trim()
                || !form.city.trim()
                || form.startDate > form.endDate
                || form.adults < 1
                || form.budget <= 0
              ) {
                throw new Error('Vui lòng kiểm tra tên, điểm đến, thời gian, số khách và ngân sách.')
              }
              if (initialPlaceId && !selectedPlace) {
                throw new Error('Không tìm thấy địa điểm đã chọn. Hãy quay lại Khám phá và thử lại.')
              }
              if (selectedPlace && selectedPlace.city !== form.city) {
                throw new Error('Thành phố chuyến đi phải trùng với thành phố của địa điểm đã chọn.')
              }

              if (!id) {
                const initialStop: Stopover | undefined = selectedPlace
                  ? {
                      id: '',
                      tripId: 'draft',
                      placeId: selectedPlace.id,
                      name: selectedPlace.name,
                      address: selectedPlace.region || selectedPlace.city,
                      lat: selectedPlace.lat,
                      lng: selectedPlace.lng,
                      start: `${form.startDate}T09:00`,
                      end: `${form.startDate}T11:00`,
                      order: 1,
                      note: '',
                    }
                  : undefined
                initFromManualForm(user?.id ?? 'guest', { ...form, userId: user?.id ?? '' }, initialStop)
                navigate('/trips/draft')
                return
              }

              const saved = await api.saveTrip(user?.id ?? '', form)
              await queryClient.invalidateQueries({ queryKey: queryKeys.myItineraries(user?.id) })
              navigate(`/trips/${saved.id}`)
            } catch (saveError) {
              setMessage(errorMessage(saveError))
            }
          }}
        >
          <FormField label="Tên chuyến đi">
            <input
              required
              value={form.name}
              onChange={event => set('name', event.target.value)}
              placeholder="Ví dụ: Đà Nẵng cùng gia đình"
            />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label="Điểm đến"
              error={
                placeOptionsError
                  ? 'Không tải được danh sách điểm đến.'
                  : !placeOptionsLoading && cityOptions.length === 0
                    ? 'Hiện chưa có điểm đến nào đang hoạt động.'
                    : undefined
              }
            >
              <select
                required
                disabled={placeOptionsLoading && cityOptions.length === 0}
                value={form.city}
                onChange={event => set('city', event.target.value)}
              >
                {cityOptions.length === 0 ? (
                  <option value="" disabled>
                    {placeOptionsLoading ? 'Đang tải điểm đến...' : 'Chưa có điểm đến khả dụng'}
                  </option>
                ) : (
                  cityOptions.map(city => (
                    <option key={city} value={city}>{city}</option>
                  ))
                )}
              </select>
            </FormField>
            <FormField label="Ngân sách (VND)">
              <input
                type="number"
                min="1"
                value={form.budget}
                onChange={event => set('budget', Number(event.target.value))}
              />
            </FormField>
            <FormField label="Bắt đầu">
              <input
                type="date"
                value={form.startDate}
                onChange={event => set('startDate', event.target.value)}
              />
            </FormField>
            <FormField label="Kết thúc">
              <input
                type="date"
                min={form.startDate}
                value={form.endDate}
                onChange={event => set('endDate', event.target.value)}
              />
            </FormField>
            <FormField label="Người lớn">
              <input
                type="number"
                min="1"
                value={form.adults}
                onChange={event => set('adults', Number(event.target.value))}
              />
            </FormField>
            <FormField label="Trẻ em">
              <input
                type="number"
                min="0"
                value={form.children}
                onChange={event => set('children', Number(event.target.value))}
              />
            </FormField>
          </div>
          <FormField label="Ghi chú">
            <textarea value={form.note} onChange={event => set('note', event.target.value)} />
          </FormField>
          <Feedback message={message} kind="error" />
          <div className="flex gap-2">
            <Button>
              {id
                ? 'Lưu thông tin'
                : initialPlaceId
                  ? 'Tiếp tục chỉnh sửa cùng địa điểm'
                  : 'Tiếp tục tạo bản nháp'}
              {!id && <ArrowRight size={16} />}
            </Button>
            <Button asChild variant="secondary">
              <Link to={id ? `/trips/${id}` : '/trips'}>Hủy</Link>
            </Button>
          </div>
        </form>
      </Card>
    </div>
  )
}
