import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { PoiDetailsCard } from './itinerary-map'

describe('itinerary POI details card', () => {
  const place = {
    id: 'place-1', name: 'Cầu Rồng', city: 'Đà Nẵng', region: 'Nguyễn Văn Linh',
    category: 'Điểm tham quan', description: 'Cây cầu biểu tượng của thành phố.', tags: [],
    price: 0, rating: 4.6, reviewCount: 1250, estimatedVisitDurationMinutes: 60,
    openingHours: 'Mở cửa cả ngày',
  }

  it('shows useful POI details and exposes the itinerary action', async () => {
    const onAdd = vi.fn()
    render(<PoiDetailsCard place={place} onAdd={onAdd} onClose={vi.fn()} />)

    expect(screen.getByRole('region', { name: 'Chi tiết địa điểm đang chọn' })).toHaveTextContent('Cầu Rồng')
    expect(screen.getByText(/4.6/)).toBeInTheDocument()
    expect(screen.getByText(/60 phút/)).toBeInTheDocument()
    expect(screen.getByText(/Mở cửa cả ngày/)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Thêm vào lịch trình' }))
    expect(onAdd).toHaveBeenCalledWith(place)
  })
})
