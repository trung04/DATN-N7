import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Destination, PlaceReviewsResponse } from '@/types/domain'
import { PlacePhotoGallery } from './components/place-photo-gallery'
import { PlaceReferencePricesCard } from './components/place-reference-prices-card'
import { PlaceTaxonomyRows } from './components/place-taxonomy-rows'
import { DestinationCard } from './components/destination-card'

const { usePlaceReviewsSpy, useSimilarPlacesSpy } = vi.hoisted(() => ({
  usePlaceReviewsSpy: vi.fn(),
  useSimilarPlacesSpy: vi.fn(),
}))

const sampleReviews: PlaceReviewsResponse = {
  total: 2,
  meta: { page: 1, limit: 6, total: 2 },
  summary: {
    averageRating: 4.5,
    totalCount: 2,
    distribution: { 1: 0, 2: 0, 3: 0, 4: 1, 5: 1 },
  },
  items: [
    {
      id: 'rev-1',
      placeId: 'place-1',
      userId: null,
      authorName: 'Anonymous',
      isAnonymous: true,
      rating: 5,
      text: 'Bãi biển rất sạch và đẹp.',
      occurredAt: '2026-10-10T08:00:00.000Z',
    },
    {
      id: 'rev-2',
      placeId: 'place-1',
      userId: 'user-1',
      authorName: 'Nguyễn Minh Anh',
      isAnonymous: false,
      rating: 4,
      text: 'Phù hợp cho gia đình vào buổi sáng.',
      occurredAt: '2026-10-08T08:00:00.000Z',
    },
  ],
}

const sampleSimilar: Destination[] = [
  {
    id: 'place-2',
    name: 'Bán đảo Sơn Trà',
    city: 'Đà Nẵng',
    region: 'Quận Sơn Trà',
    category: 'Điểm tham quan',
    categories: [
      { code: 'ATTRACTION', name: 'Điểm tham quan' },
      { code: 'NATURE', name: 'Khu bảo tồn' },
    ],
    description: 'Cung đường ven biển tuyệt đẹp.',
    tags: ['Thiên nhiên', 'Biển', 'Khám phá'],
    price: 0,
    rating: 4.8,
    reviewCount: 410,
  },
]

vi.mock('@/hooks/data', () => ({
  usePlaceReviews: (placeId: string | undefined, options?: unknown) => {
    usePlaceReviewsSpy(placeId, options)
    return {
      data: sampleReviews,
      isLoading: false,
      error: null,
    }
  },
  useSimilarPlaces: (placeId: string | undefined, limit?: number) => {
    useSimilarPlacesSpy(placeId, limit)
    return {
      data: sampleSimilar,
      isLoading: false,
      error: null,
    }
  },
  useFavorites: () => ({ data: [], isLoading: false, error: null }),
}))

import { PlaceCommunityReviews } from './components/place-community-reviews'
import { SimilarPlacesSection } from './components/similar-places-section'

afterEach(() => {
  cleanup()
  usePlaceReviewsSpy.mockReset()
  useSimilarPlacesSpy.mockReset()
})

describe('Place cards and detail page components', () => {
  it('renders categories and topics on two rows with ellipsis when overflowing', () => {
    render(
      <PlaceTaxonomyRows
        categories={['Điểm tham quan', 'Di sản', 'Ngoài trời']}
        topics={['Biển', 'Nghỉ dưỡng', 'Gia đình', 'Thiên nhiên']}
        maxCategories={2}
        maxTopics={3}
      />,
    )

    const catRow = screen.getByLabelText('Loại hình địa điểm')
    const topicRow = screen.getByLabelText('Chủ đề địa điểm')
    expect(within(catRow).getByText('Điểm tham quan')).toBeInTheDocument()
    expect(within(catRow).getByText('Di sản')).toBeInTheDocument()
    expect(within(catRow).getByText('…')).toBeInTheDocument()
    expect(within(topicRow).getByText('Biển')).toBeInTheDocument()
    expect(within(topicRow).getByText('Nghỉ dưỡng')).toBeInTheDocument()
    expect(within(topicRow).getByText('Gia đình')).toBeInTheDocument()
    expect(within(topicRow).getByText('…')).toBeInTheDocument()
  })

  it('makes DestinationCard fully clickable with prominent city and no Xem chi tiết button', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<DestinationCard item={sampleSimilar[0]!} />} />
          <Route path="/explore/:id" element={<div>Detail destination page</div>} />
        </Routes>
      </MemoryRouter>,
    )

    expect(screen.queryByText('Xem chi tiết')).not.toBeInTheDocument()
    expect(screen.getByText('Đà Nẵng')).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Xem chi tiết Bán đảo Sơn Trà' }))
    expect(screen.getByText('Detail destination page')).toBeInTheDocument()
  })

  it('adapts Tripadvisor photo gallery for 1, 2, and 3+ photos and opens lightbox', async () => {
    const user = userEvent.setup()
    const makeImg = (n: number) => ({
      imageUrl: `https://example.com/${n}.jpg`,
      isPrimary: n === 1,
      altText: `Ảnh ${n}`,
      attributionText: null,
    })

    const { rerender } = render(
      <PlacePhotoGallery name="Mỹ Khê" city="Đà Nẵng" images={[makeImg(1)]} />,
    )
    expect(screen.getAllByRole('button')).toHaveLength(1)

    rerender(
      <PlacePhotoGallery name="Mỹ Khê" city="Đà Nẵng" images={[makeImg(1), makeImg(2)]} />,
    )
    expect(screen.getAllByRole('button')).toHaveLength(2)

    rerender(
      <PlacePhotoGallery
        name="Mỹ Khê"
        city="Đà Nẵng"
        images={[makeImg(1), makeImg(2), makeImg(3), makeImg(4)]}
      />,
    )
    expect(screen.getAllByRole('button')).toHaveLength(3)
    expect(screen.getByText('Xem thêm +1 ảnh')).toBeInTheDocument()

    await user.click(screen.getAllByRole('button')[0]!)
    expect(screen.getByRole('dialog', { name: 'Bộ sưu tập ảnh Mỹ Khê' })).toBeInTheDocument()
    expect(screen.getByText('1 / 4')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Ảnh sau' }))
    expect(screen.getByText('2 / 4')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Đóng xem ảnh' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('renders multiple reference_prices rows with cost types, units, ranges, and validity', () => {
    render(
      <PlaceReferencePricesCard
        referencePrices={[
          {
            id: 'rp-1',
            costType: 'ADMISSION',
            isFree: false,
            minPrice: 250000,
            maxPrice: 290000,
            currency: 'VND',
            pricingUnit: 'vé người lớn',
            description: 'Chưa bao gồm tàu tham quan.',
            priceSource: 'Ban quản lý Vịnh',
            validFrom: '2026-01-01',
            validUntil: '2026-12-31',
          },
          {
            id: 'rp-2',
            costType: 'PARKING',
            isFree: true,
            minPrice: 0,
            maxPrice: 0,
            currency: 'VND',
            pricingUnit: 'xe',
            description: null,
            priceSource: null,
            validFrom: null,
            validUntil: null,
          },
        ]}
      />,
    )

    expect(screen.getByText('Vé tham quan')).toBeInTheDocument()
    expect(screen.getByText('Gửi xe')).toBeInTheDocument()
    expect(screen.getByText('vé người lớn')).toBeInTheDocument()
    expect(screen.getByText('Chưa bao gồm tàu tham quan.')).toBeInTheDocument()
    expect(screen.getByText('Miễn phí')).toBeInTheDocument()
  })

  it('renders community reviews with anonymous fallback and star filtering plus similar places', async () => {
    const user = userEvent.setup()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <PlaceCommunityReviews placeId="place-1" fallbackAverageRating={4.5} fallbackReviewCount={2} />
          <SimilarPlacesSection placeId="place-1" />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(screen.getByText('Ẩn danh')).toBeInTheDocument()
    expect(screen.getByText('Anonymous')).toBeInTheDocument()
    expect(screen.getByText('Nguyễn Minh Anh')).toBeInTheDocument()
    expect(screen.getByText('Thành viên')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Địa điểm tương tự' })).toBeInTheDocument()
    expect(screen.getByText('Bán đảo Sơn Trà')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '5' }))
    expect(usePlaceReviewsSpy).toHaveBeenLastCalledWith(
      'place-1',
      expect.objectContaining({ page: 1, limit: 6, rating: 5 }),
    )
  })
})
