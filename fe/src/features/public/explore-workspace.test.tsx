import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes, Link } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Destination, TravelChatResponse } from '@/types/domain'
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
  },
]

const aiResponse: TravelChatResponse = {
  conversationId: 'conv-explore-1',
  intent: 'recommendation',
  status: 'answered',
  message: 'Mình tìm được 2 địa điểm nổi bật tại Đà Nẵng.',
  messageSource: 'gemini',
  degraded: false,
  result: {
    type: 'recommendation',
    pois: [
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
        reason: 'Xếp hạng theo độ tương đồng BGE-M3 · Điểm chất lượng Bayesian',
      },
      {
        id: 'poi-2',
        type: 'restaurant',
        name: 'Hải sản Bé Mặn',
        city: 'Đà Nẵng',
        address: 'Võ Nguyên Giáp',
        category: 'RESTAURANT',
        lat: 16.071,
        lng: 108.245,
        rating: 4.4,
        reviewCount: 410,
        image: null,
        price: 250000,
        tags: ['Ẩm thực'],
        description: 'Quán hải sản tươi sống ven biển.',
        score: 0.89,
        reason: 'Xếp hạng theo độ tương đồng BGE-M3 · Điểm chất lượng Bayesian',
      },
    ],
  },
}

const { chatMock, exploreChatMock, savePreferenceMock } = vi.hoisted(() => ({
  chatMock: vi.fn(),
  exploreChatMock: vi.fn(),
  savePreferenceMock: vi.fn(),
}))

vi.mock('@/services', () => ({
  isMock: false,
  repo: {
    chat: chatMock,
    exploreChat: exploreChatMock,
    savePreference: savePreferenceMock,
    toggleFavorite: vi.fn(),
  },
}))

vi.mock('@/hooks/data', () => ({
  usePublicPlaces: () => ({
    data: { data: catalogPlaces, meta: { page: 1, limit: 10, total: 1 } },
    isLoading: false,
    isFetching: false,
    error: null,
    refetch: vi.fn(),
  }),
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
  useMyPreference: () => ({
    data: {
      preference: {
        userId: 'tourist-1',
        categories: [{ code: 'ATTRACTION', name: 'Điểm tham quan' }],
        topics: [{ code: 'BEACH', name: 'Biển' }],
        budget: 6000000,
        style: 'Cân bằng',
        transport: 'Ô tô',
        destinations: [],
      },
    },
    isLoading: false,
    error: null,
  }),
  usePreferenceOptions: () => ({
    data: {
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
          <Route path="/ai/trip-planner" element={<div>Planner Destination Page</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('ExploreWorkspacePage', () => {
  beforeEach(() => {
    chatMock.mockReset()
    exploreChatMock.mockReset()
    savePreferenceMock.mockReset()
    sessionStorage.clear()
    useSession.setState({ user: null, draft: null, plannerSeedPois: [], authReady: true })
    useExploreChatStore.setState({
      ownerKey: 'guest',
      chatOpen: true,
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

  it('persists conversation across POI detail navigation, hides technical BGE-M3 text, and resets cleanly via new conversation button', async () => {
    exploreChatMock.mockResolvedValueOnce(aiResponse)
    const user = userEvent.setup()
    renderExplore()

    const input = screen.getByLabelText('Nhập câu hỏi cho trợ lý AI')
    await user.type(input, 'Gợi ý Đà Nẵng thích biển')
    await user.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }))

    await waitFor(() => {
      expect(exploreChatMock).toHaveBeenCalledWith({
        message: 'Gợi ý Đà Nẵng thích biển',
      })
    })

    // Shows POI description & Vietnamese category, NEVER technical BGE-M3/Bayesian debug string
    expect(screen.getByText('1. Chùa Linh Ứng')).toBeInTheDocument()
    expect(screen.getByText('Ngôi chùa nổi tiếng với tượng Phật Bà trên bán đảo Sơn Trà.')).toBeInTheDocument()
    expect(screen.queryByText(/BGE-M3/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/Bayesian/i)).not.toBeInTheDocument()

    // Map must NOT display any marker until user clicks "Trên bản đồ"
    expect(screen.getByTestId('poi-results-map')).toHaveAttribute('data-marker-count', '0')
    const mapLocateButtons = screen.getAllByRole('button', { name: 'Trên bản đồ' })
    await user.click(mapLocateButtons[0]!)
    expect(screen.getByTestId('poi-results-map')).toHaveAttribute('data-marker-count', '1')
    expect(screen.getByTestId('poi-results-map')).toHaveTextContent('Chùa Linh Ứng')

    // Navigate to POI detail and return -> conversation & AI results are preserved!
    const detailLinks = screen.getAllByRole('link', { name: 'Xem chi tiết' })
    await user.click(detailLinks[0]!)
    expect(await screen.findByText('POI Detail Mock')).toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: 'Quay lại Khám phá' }))
    expect(await screen.findByText('1. Chùa Linh Ứng')).toBeInTheDocument()
    expect(screen.getByText('Mình tìm được 2 địa điểm nổi bật tại Đà Nẵng.')).toBeInTheDocument()

    // Click "Hội thoại mới" -> clears conversation and input draft
    await user.type(screen.getByLabelText('Nhập câu hỏi cho trợ lý AI'), 'đang gõ dở')
    await user.click(screen.getByRole('button', { name: 'Hội thoại mới' }))
    expect(screen.getByLabelText('Nhập câu hỏi cho trợ lý AI')).toHaveValue('')
    expect(screen.getByText('Đã bắt đầu hội thoại mới.')).toBeInTheDocument()
    expect(screen.queryByText('1. Chùa Linh Ứng')).not.toBeInTheDocument()
  })

  it('uses compact tag popover for Explore-only preferences without calling savePreference and navigates tourist to planner', async () => {
    useSession.setState({
      user: {
        id: 'tourist-1',
        name: 'Du Khách',
        email: 'khach@demo.vn',
        role: 'tourist',
        verified: true,
      },
      draft: null,
      plannerSeedPois: [],
      authReady: true,
    })
    chatMock.mockResolvedValueOnce(aiResponse)
    const user = userEvent.setup()
    renderExplore()

    // Open compact tag popover
    await user.click(screen.getByRole('button', { name: 'Chọn tag sở thích cho trang khám phá' }))
    expect(screen.getByRole('button', { name: 'Biển' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Thiên nhiên' })).toHaveAttribute('aria-pressed', 'false')

    await user.click(screen.getByRole('button', { name: 'Thiên nhiên' }))
    expect(screen.getByRole('button', { name: 'Thiên nhiên' })).toHaveAttribute('aria-pressed', 'true')
    expect(savePreferenceMock).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Xong' }))

    await user.type(screen.getByLabelText('Nhập câu hỏi cho trợ lý AI'), 'Đà Nẵng ăn gì chơi gì')
    await user.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }))

    await waitFor(() => {
      expect(chatMock).toHaveBeenCalledWith({
        message: 'Đà Nẵng ăn gì chơi gì',
        intent: 'recommendation',
        usePreferences: true,
        preferences: ['Biển', 'Điểm tham quan', 'Thiên nhiên'],
      })
    })
    expect(savePreferenceMock).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: /Lập lịch trình với AI/i }))
    expect(await screen.findByText('Planner Destination Page')).toBeInTheDocument()
    expect(useSession.getState().plannerSeedPois).toHaveLength(2)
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

  it('shows floating bottom-left AI and bottom-right Map buttons when panels are closed', async () => {
    useExploreChatStore.setState({ chatOpen: false, mapOpen: false })
    const user = userEvent.setup()
    renderExplore()

    const aiFab = screen.getByRole('button', { name: 'Mở Trợ lý AI' })
    const mapFab = screen.getByRole('button', { name: 'Mở Bản đồ' })
    expect(aiFab).toBeInTheDocument()
    expect(mapFab).toBeInTheDocument()

    await user.click(aiFab)
    expect(useExploreChatStore.getState().chatOpen).toBe(true)
    expect(screen.queryByRole('button', { name: 'Mở Trợ lý AI' })).not.toBeInTheDocument()

    await user.click(mapFab)
    expect(useExploreChatStore.getState().mapOpen).toBe(true)
    expect(screen.queryByRole('button', { name: 'Mở Bản đồ' })).not.toBeInTheDocument()
  })
})
