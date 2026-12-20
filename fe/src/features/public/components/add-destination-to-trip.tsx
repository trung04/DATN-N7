import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { EmptyState, ErrorState, LoadingState } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { useMyItineraries } from '@/hooks/data'
import { day, errorMessage } from '@/lib/utils'
import { api } from '@/services/api/client'
import { queryKeys } from '@/services/query-keys'
import { useSession } from '@/stores/session'
import type { Destination, Stopover } from '@/types/domain'

function nextDate(date: string) {
  const next = new Date(date + 'T00:00:00Z')
  next.setUTCDate(next.getUTCDate() + 1)
  return next.toISOString().slice(0, 10)
}

function findNextStopTime(startDate: string, endDate: string, stops: Stopover[]) {
  const booked = stops.map(stop => ({ start: stop.start, end: stop.end }))
  const lastStop = [...stops].sort((a, b) => a.start.localeCompare(b.start)).at(-1)
  const earliestStart = lastStop?.end ?? startDate + 'T09:00'
  for (let date = startDate; date <= endDate; date = nextDate(date)) {
    for (let hour = 9; hour <= 21; hour += 1) {
      const start = date + 'T' + String(hour).padStart(2, '0') + ':00'
      const endHour = hour + 2
      if (endHour > 23) continue
      const end = date + 'T' + String(endHour).padStart(2, '0') + ':00'
      if (start < earliestStart) continue
      if (booked.every(stop => stop.end <= start || stop.start >= end)) return { start, end }
    }
  }
  throw new Error('Chuyến đi đã kín lịch. Hãy kéo dài thời gian chuyến đi hoặc sắp xếp lại điểm dừng.')
}

export function AddDestinationToTrip({ place }: { place: Destination }) {
  const user = useSession(s => s.user)
  const location = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { data, isLoading, error } = useMyItineraries()
  const [open, setOpen] = useState(false)
  const [busyTripId, setBusyTripId] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const trips = (data?.trips ?? []).filter(trip => trip.city === place.city)

  const addToTrip = async (tripId: string) => {
    if (!user || !data) return
    const trip = data.trips.find(item => item.id === tripId)
    if (!trip) return
    setBusyTripId(trip.id)
    setMessage('')
    try {
      const stops = data.stops.filter(stop => stop.tripId === trip.id)
      if (stops.some(stop => stop.placeId === place.id)) {
        throw new Error('Địa điểm này đã có trong chuyến đi.')
      }
      const slot = findNextStopTime(trip.startDate, trip.endDate, stops)
      const order = Math.max(0, ...stops.map(stop => stop.order)) + 1
      await api.saveStop(user.id, {
        id: '',
        tripId: trip.id,
        placeId: place.id,
        name: place.name,
        address: place.region || place.city,
        start: slot.start,
        end: slot.end,
        order,
        note: '',
      })
      await queryClient.invalidateQueries({ queryKey: queryKeys.myItineraries(user.id) })
      setOpen(false)
      navigate('/trips/' + trip.id)
    } catch (err) {
      setMessage(errorMessage(err))
    } finally {
      setBusyTripId(null)
    }
  }

  const openDialog = () => {
    if (!user || user.role !== 'tourist') {
      navigate('/dang-nhap?returnTo=' + encodeURIComponent(location.pathname + location.search))
      return
    }
    setMessage('')
    setOpen(true)
  }

  const createTripUrl = '/trips/new?placeId=' + encodeURIComponent(place.id)
    + '&city=' + encodeURIComponent(place.city)
    + '&placeName=' + encodeURIComponent(place.name)

  return (
    <>
      <Button type="button" onClick={openDialog}>Thêm vào chuyến đi</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Thêm địa điểm vào chuyến đi" description={place.name + ' · ' + place.city}>
          {isLoading ? (
            <LoadingState label="Đang tải chuyến đi..." />
          ) : error ? (
            <ErrorState message={errorMessage(error)} />
          ) : trips.length ? (
            <div className="grid gap-2">
              {trips.map(trip => (
                <Button
                  key={trip.id}
                  type="button"
                  variant="secondary"
                  className="justify-between"
                  disabled={Boolean(busyTripId)}
                  onClick={() => void addToTrip(trip.id)}
                >
                  <span className="truncate">{trip.name}</span>
                  <span className="ml-3 shrink-0 text-xs">{day(trip.startDate)} – {day(trip.endDate)}</span>
                </Button>
              ))}
            </div>
          ) : (
            <EmptyState
              title="Chưa có chuyến đi ở khu vực này"
              description="Tạo chuyến đi mới để lưu địa điểm này vào lịch trình."
            />
          )}
          {message && <p role="alert" className="mt-3 text-sm text-red-700">{message}</p>}
          <div className="mt-5 flex flex-wrap justify-between gap-2">
            <Button asChild variant="secondary"><Link to={createTripUrl}>Tạo chuyến đi mới</Link></Button>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Đóng</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
