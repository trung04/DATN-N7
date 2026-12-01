import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Destination, TravelChatResponse } from '@/types/domain'
import { useSession } from '@/stores/session'

const catalogPlaces: Destination[] = [
  {
    id: 'place-1',
    name: 'Bãi biển Mỹ Khê',
    city: 'Đà Nẵng',
    region: 'Sơn Trà',
    category: 'Điểm tham quan',
    description: 'Bãi biển cát trắng mịn',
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
        category: 'Điểm tham quan',
        lat: 16.0999,
        lng: 108.2772,
        rating: 4.6,
        reviewCount: 591,
        image: null,
        price: 0,
        tags: ['Văn hóa'],
        description: 'Ngôi chùa nổi tiếng trên bán đảo Sơn Trà.',
        score: 0.95,
        reason: 'Đi sớm vừa mát vừa vắng, view Sơn Trà rất đẹp.',
      },
      {
        id: 'poi-2',
        type: 'restaurant',
        name: 'Hải sản Bé Mặn',
        city: 'Đà Nẵng',
        address: 'Võ Nguyên Giáp',
        category: 'Nhà hàng',
        lat: 16.071,
        lng: 108.245,
        rating: 4.4,
        reviewCount: 410,
        image: null,
        price: 250000,
        tags: ['Ẩm thực'],
        description: 'Quán hải sản tươi sống ven biển.',
        score: 0.89,
        reason: 'Phù hợp trải nghiệm ẩm thực biển buổi tối.',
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
        { code: 'CULTURE', name: 'Văn hóa' },
        { code: 'PHOTO', name: 'Chụp ảnh' },
        { code: 'COFFEE', name: 'Cà phê' },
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
        { code: 'CULTURE', name: 'Văn hóa' },
        { code: 'PHOTO', name: 'Chụp ảnh' },
        { code: 'COFFEE', name: 'Cà phê' },
      ],
    },
    isLoading: false,
    error: null,
  }),
  useFavorites: () => ({ data: [], isLoading: false, error: null }),
}))

vi.mock('@/features/ai-assistant/poi-results-map', () => ({
  PoiResultsMap: ({ items }: { items: Array<{ id: string; name: string }> }) => (
    <div data-testid="poi-results-map">
      {items.map((item, idx) => (
        <span key={item.id}>{`${idx + 1}:${item.name}`}</span>
      ))}
    </div>
  ),
}))

import { ExploreWorkspacePage } from './explore-workspace'

function renderExplore(initialEntry = '/explore') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/explore" element={<ExploreWorkspacePage />} />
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
    useSession.setState({ user: null, draft: null, plannerSeedPois: [], authReady: true })
  })

  afterEach(cleanup)

  it('allows guest users to chat for POI recommendations and prompts login when transferring to AI planner', async () => {
    exploreChatMock.mockResolvedValueOnce(aiResponse)
    const user = userEvent.setup()
    renderExplore()

    const input = screen.getByLabelText('Nhập câu hỏi cho trợ lý AI')
    await user.type(input, 'Gợi ý Đà Nẵng thích biển và đồ ăn')
    await user.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }))

    await waitFor(() => {
      expect(exploreChatMock).toHaveBeenCalledWith({
        message: 'Gợi ý Đà Nẵng thích biển và đồ ăn',
      })
    })
    expect(chatMock).not.toHaveBeenCalled()
    expect(screen.getByText('1. Chùa Linh Ứng')).toBeInTheDocument()
    expect(screen.getByText('2. Hải sản Bé Mặn')).toBeInTheDocument()
    expect(screen.getByTestId('poi-results-map')).toHaveTextContent('1:Chùa Linh Ứng')

    await user.click(screen.getByRole('button', { name: /Lập lịch trình với AI/i }))
    expect(screen.getByText('Đăng nhập để lập lịch trình với AI')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Đăng nhập ngay/i })).toHaveAttribute(
      'href',
      '/dang-nhap?returnTo=%2Fai%2Ftrip-planner%3Fcity%3D%25C4%2590%25C3%25A0%2520N%25E1%25BA%25B5ng',
    )
    expect(useSession.getState().plannerSeedPois).toHaveLength(2)
  })

  it('uses authenticated tourist chat with preferences and navigates directly to planner', async () => {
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

    const input = screen.getByLabelText('Nhập câu hỏi cho trợ lý AI')
    // Saved chips are pre-selected, unsaved chips are shown, and "+" expands the remaining DB tags
    expect(screen.getByRole('button', { name: 'Biển' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Điểm tham quan' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: /Hiển thị thêm 2 tag sở thích/i }))
    expect(screen.getByRole('button', { name: 'Thiên nhiên' })).toHaveAttribute('aria-pressed', 'false')

    // Toggle an extra tag locally for Explore only (never saves to user preference API)
    await user.click(screen.getByRole('button', { name: 'Thiên nhiên' }))
    expect(screen.getByRole('button', { name: 'Thiên nhiên' })).toHaveAttribute('aria-pressed', 'true')
    expect(savePreferenceMock).not.toHaveBeenCalled()

    await user.type(input, 'Đà Nẵng ăn gì chơi gì')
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
    expect(exploreChatMock).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: /Lập lịch trình với AI/i }))
    expect(await screen.findByText('Planner Destination Page')).toBeInTheDocument()
    expect(useSession.getState().plannerSeedPois).toHaveLength(2)
  })
})
