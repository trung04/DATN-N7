import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes, Link } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Destination, TravelRecommendation } from '@/types/domain'
import { useExploreChatStore } from '@/stores/explore-chat'
import { useSession } from '@/stores/session'

const catalogPlaces: Destination[] = [
  {
    id: 'place-1',
    name: 'Bãi biển Mỹ Khê',
    city: 'Đà Nẵng',
    region: 'Sơn Trà',
    category: 'Điểm tham quan',
    description: 'Bãi biển cát trắng mịn và nước xanh trong.',
    openingHours: '05:00 - 22:00',
    openingHoursWeekly: {
      monday: [{ start: '05:00', end: '22:00' }],
      tuesday: [{ start: '05:00', end: '22:00' }],
    },
    tags: ['Biển'],
    price: 0,
    lat: 16.0603,
    lng: 108.2468,
    rating: 4.5,
    reviewCount: 2809,
    aiReason: 'Phù hợp tìm kiếm quán cà phê và không gian biển yên tĩnh',
  },
]

const recommendedItems: TravelRecommendation[] = [
  {
    id: 'poi-1',
    type: 'destination',
    name: 'Chùa Linh Ứng',
    city: 'Đà Nẵng',
    address: 'Bán đảo Sơn Trà',
    category: 'ATTRACTION',
    lat: 16.0999,
    lng: 108.2772,
    rating: 4.6,
    reviewCount: 591,
    image: null,
    openingHours: '06:00 - 21:00',
    price: 0,
    tags: ['Văn hóa'],
    description: 'Ngôi chùa nổi tiếng với tượng Phật Bà trên bán đảo Sơn Trà.',
    score: 0.95,
    reason: 'Nổi bật tại Đà Nẵng · Đánh giá cao',
  },
]
const firstRecommendation = recommendedItems[0]!
for (const [index, name] of ['Cầu Rồng', 'Bảo tàng Chăm', 'My An Beach', 'Han Market', 'Dragon Bridge Park', 'Bán đảo Sơn Trà'].entries()) {
  recommendedItems.push({ ...firstRecommendation, id: `poi-${index + 2}`, name, reason: undefined })
}

const { usePublicPlacesSpy, useExploreRecSpy } = vi.hoisted(() => ({
  usePublicPlacesSpy: vi.fn(),
  useExploreRecSpy: vi.fn(),
}))

vi.mock('@/services', () => ({
  isMock: false,
  repo: {
    toggleFavorite: vi.fn(),
  },
}))

vi.mock('@/hooks/data', () => ({
  usePublicPlaces: (query: unknown) => {
    usePublicPlacesSpy(query)
    const searchMode = (query as { searchMode?: string })?.searchMode ?? 'keyword'
    return {
      data: {
        data: catalogPlaces,
        meta: { page: 1, limit: 10, total: 1 },
        searchMode,
      },
      isLoading: false,
      isFetching: false,
      error: null,
      refetch: vi.fn(),
    }
  },
  useExploreRecommendations: (input: unknown) => {
    useExploreRecSpy(input)
    return {
      data: { items: recommendedItems, personalized: false },
      isLoading: false,
      isFetching: false,
      error: null,
      refetch: vi.fn(),
    }
  },
  usePublicPlaceOptions: () => ({
    data: {
      cities: ['Đà Nẵng'],
      categories: [
        { code: 'ATTRACTION', name: 'Điểm tham quan' },
        { code: 'RESTAURANT', name: 'Nhà hàng' },
      ],
      topics: [
        { code: 'BEACH', name: 'Biển' },
        { code: 'FOOD', name: 'Ẩm thực' },
        { code: 'NATURE', name: 'Thiên nhiên' },
      ],
    },
    isLoading: false,
    error: null,
  }),
  usePlaceReviews: () => ({
    data: {
      total: 2,
      items: [
        { id: 'r1', rating: 5, text: 'Cảnh đẹp và rất sạch sẽ.', occurredAt: '2026-09-01' },
        { id: 'r2', rating: 4.5, text: 'Nên đi vào sáng sớm.', occurredAt: '2026-09-05' },
      ],
    },
    isLoading: false,
    error: null,
  }),
  useFavorites: () => ({ data: [], isLoading: false, error: null }),
}))

vi.mock('@/features/ai-assistant/poi-results-map', () => ({
  PoiResultsMap: ({
    items,
    activeId,
    onlyShowActiveMarker,
  }: {
    items: Array<{ id: string; name: string }>
    activeId?: string | null
    onlyShowActiveMarker?: boolean
  }) => {
    const visible = onlyShowActiveMarker
      ? items.filter(item => activeId && item.id === activeId)
      : items
    return (
      <div data-testid="poi-results-map" data-marker-count={visible.length}>
        {visible.map((item, idx) => (
          <span key={item.id}>{`${idx + 1}:${item.name}`}</span>
        ))}
      </div>
    )
  },
}))

import { ExploreWorkspacePage } from './explore-workspace'
import { OpeningHoursList, PlaceReviewsSlide } from './place-detail-sections'

function renderExplore(initialEntry = '/explore') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/explore" element={<ExploreWorkspacePage />} />
          <Route
            path="/explore/:id"
            element={
              <div>
                <p>POI Detail Mock</p>
                <Link to="/explore">Quay lại Khám phá</Link>
              </div>
            }
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('ExploreWorkspacePage', () => {
  beforeEach(() => {
    usePublicPlacesSpy.mockReset()
    useExploreRecSpy.mockReset()
    sessionStorage.clear()
    useSession.setState({ user: null, draft: null, plannerSeedPois: [], authReady: true })
    useExploreChatStore.setState({
      ownerKey: 'guest',
      chatOpen: false,
      mapOpen: true,
      viewMode: 'catalog',
      conversationId: undefined,
      messages: [],
      turns: [],
      activeTurnId: null,
      activePoiId: null,
      selectedPlannerIds: [],
      usePreferences: true,
      exploreTagOverrides: {},
    })
  })

  afterEach(cleanup)

  it('offers automatic detection and the three broad place types for search and recommendations', async () => {
    const user=userEvent.setup()
    renderExplore()
    await user.click(screen.getByRole('button',{name:'Bộ lọc'}))
    const select=screen.getByLabelText('Loại hình')
    expect(within(select).getAllByRole('option').map(option=>option.textContent)).toEqual(['Tự nhận diện','Nhà hàng','Khách sạn','Điểm tham quan'])
    await user.selectOptions(select,'HOTEL')
    expect(usePublicPlacesSpy).toHaveBeenLastCalledWith(expect.objectContaining({categoryCode:'HOTEL'}))
    expect(useExploreRecSpy).toHaveBeenLastCalledWith(expect.objectContaining({categoryCode:'HOTEL'}))
    await user.selectOptions(select,'')
    expect(usePublicPlacesSpy).toHaveBeenLastCalledWith(expect.objectContaining({categoryCode:undefined}))
  })

  it('pages recommendations by six and toggles them while searching', async () => {
    const user = userEvent.setup()
    renderExplore()
    const recommendations = within(screen.getByRole('region', { name: 'Gợi ý bởi AI dành cho bạn' }))
    const cards = () => recommendations.queryAllByRole('heading', { level: 3 })
    expect(cards()).toHaveLength(6)
    await user.click(recommendations.getByRole('button', { name: 'Gợi ý tiếp theo' }))
    expect(cards()).toHaveLength(1)
    expect(cards()[0]).toHaveTextContent('Bán đảo Sơn Trà')
    await user.click(recommendations.getByRole('button', { name: 'Gợi ý trước' }))
    expect(cards()).toHaveLength(6)

    await user.type(screen.getByLabelText('Tìm địa điểm'), 'bien my khe{Enter}')
    expect(cards()).toHaveLength(0)
    await user.click(recommendations.getByRole('button', { name: 'Xem gợi ý' }))
    expect(cards()).toHaveLength(6)
    await user.click(recommendations.getByRole('button', { name: 'Thu gọn' }))
    expect(cards()).toHaveLength(0)
    await user.click(screen.getByRole('button', { name: 'Xóa từ khóa' }))
    expect(cards()).toHaveLength(6)
  })

  it('renders no chatbot UI on /explore and switches cleanly between keyword and semantic AI search', async () => {
    const user = userEvent.setup()
    renderExplore()

    expect(screen.queryByRole('button', { name: 'Mở Trợ lý AI' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Nhập câu hỏi cho trợ lý AI')).not.toBeInTheDocument()

    // Shows "Gợi ý bởi AI dành cho bạn" section with recommended POIs and reasons
    expect(screen.getByRole('heading', { name: 'Gợi ý bởi AI dành cho bạn' })).toBeInTheDocument()
    expect(screen.getByText('1. Chùa Linh Ứng')).toBeInTheDocument()
    expect(screen.getByText('Nổi bật tại Đà Nẵng · Đánh giá cao')).toBeInTheDocument()

    // Select a quick preference chip for AI recommendations
    await user.click(screen.getByRole('button', { name: 'Biển' }))
    expect(useExploreRecSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ preferences: ['Biển'] }),
    )

    // Default keyword search
    const searchInput = screen.getByLabelText('Tìm địa điểm')
    await user.type(searchInput, 'bien my khe')
    await user.click(screen.getByRole('button', { name: 'Tìm kiếm' }))
    expect(usePublicPlacesSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        search: 'bien my khe',
        searchMode: 'keyword',
      }),
    )

    // Toggle to semantic AI search
    await user.click(screen.getByRole('button', { name: /Tìm ngữ nghĩa AI/i }))
    expect(usePublicPlacesSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        search: 'bien my khe',
        searchMode: 'semantic',
        relevance: true,
      }),
    )
    expect(screen.getByText('Phù hợp tìm kiếm quán cà phê và không gian biển yên tĩnh')).toBeInTheDocument()

    // Map only shows active marker when user clicks "Trên bản đồ"
    expect(screen.getByTestId('poi-results-map')).toHaveAttribute('data-marker-count', '0')
    await user.click(screen.getAllByRole('button', { name: 'Trên bản đồ' })[0]!)
    expect(screen.getByTestId('poi-results-map')).toHaveAttribute('data-marker-count', '1')
  })

  it('renders opening hours list and review slider on POI detail sections', async () => {
    const user = userEvent.setup()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <OpeningHoursList weekly={catalogPlaces[0]!.openingHoursWeekly} />
        <PlaceReviewsSlide placeId="place-1" averageRating={4.5} reviewCount={2809} />
      </QueryClientProvider>,
    )

    expect(screen.getByRole('list', { name: 'Danh sách giờ hoạt động' })).toBeInTheDocument()
    expect(screen.getByText('Thứ 2')).toBeInTheDocument()
    expect(screen.getByText(/Cảnh đẹp và rất sạch sẽ\./)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Đánh giá tiếp theo' }))
    expect(screen.getByText(/Nên đi vào sáng sớm\./)).toBeInTheDocument()
  })

  it('shows floating bottom-right Map button when map panel is closed', async () => {
    useExploreChatStore.setState({ mapOpen: false })
    const user = userEvent.setup()
    renderExplore()

    expect(screen.queryByRole('button', { name: 'Mở Trợ lý AI' })).not.toBeInTheDocument()
    const mapFab = screen.getByRole('button', { name: 'Mở Bản đồ' })
    expect(mapFab).toBeInTheDocument()

    await user.click(mapFab)
    expect(useExploreChatStore.getState().mapOpen).toBe(true)
    expect(screen.queryByRole('button', { name: 'Mở Bản đồ' })).not.toBeInTheDocument()
  })
})
