import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Itinerary, Stopover, TravelActivity, TravelChatResponse } from '@/types/domain'
import { useSession } from '@/stores/session'
import { useTripDraftStore } from '@/stores/trip-draft'
import { useTripDiscoveryStore } from '@/stores/trip-discovery'

const savedTrip: Itinerary = {
  id: 'trip-saved-1',
  userId: 'tourist-1',
  name: 'Đà Nẵng cuối tuần',
  city: 'Đà Nẵng',
  startDate: '2026-12-10',
  endDate: '2026-12-11',
  adults: 2,
  children: 0,
  budget: 6000000,
  note: '',
  source: 'demo-planner',
  status: 'SAVED',
  updatedAt: '2026-12-01T10:00:00.000Z',
}

const savedStops: Stopover[] = [
  {
    id: 'stop-1',
    tripId: 'trip-saved-1',
    placeId: 'place-1',
    name: 'Bảo tàng Chăm',
    address: 'Đà Nẵng',
    lat: 16.06,
    lng: 108.22,
    start: '2026-12-10T09:00',
    end: '2026-12-10T10:30',
    order: 1,
    note: '',
  },
]

const savedActivities: TravelActivity[] = []

const { chatMock, exploreChatMock, saveItineraryPlanMock, saveTripMock } = vi.hoisted(() => ({
  chatMock: vi.fn(),
  exploreChatMock: vi.fn(),
  saveItineraryPlanMock: vi.fn(),
  saveTripMock: vi.fn(),
}))

vi.mock('@/services/api/client', () => ({
  api: {
    chat: chatMock,
    exploreChat: exploreChatMock,
    saveItineraryPlan: saveItineraryPlanMock,
    saveTrip: saveTripMock,
    deleteTrip: vi.fn(),
    logout: vi.fn(),
  },
}))

vi.mock('@/hooks/data', () => ({
  useMyItineraries: () => ({
    data: { trips: [savedTrip], stops: savedStops, activities: savedActivities },
    isLoading: false,
    error: null,
  }),
  usePublicPlace: (placeId?: string) => ({
    data: placeId === 'place-1'
      ? { id: 'place-1', name: 'Bảo tàng Chăm', city: 'Đà Nẵng', region: 'Hải Châu', category: 'Điểm tham quan', description: '', tags: [], price: 0 }
      : null,
    isLoading: false,
    isFetching: false,
    error: null,
  }),
  usePublicPlaceOptions: () => ({
    data: { cities: ['Đà Nẵng', 'Huế'], categories: [], topics: [] },
    isLoading: false,
    error: null,
  }),
  useMyPreference: () => ({ data: null, isLoading: false, error: null }),
}))

vi.mock('./itinerary-map-adapter', () => ({
  ItineraryMap: ({
    onMapClick,
    allowManualAdd,
  }: {
    onMapClick: (point: [number, number]) => void
    allowManualAdd?: boolean
  }) => (
    <div data-testid="itinerary-map" data-allow-manual-add={String(Boolean(allowManualAdd))}>
      <button type="button" onClick={() => onMapClick([108.25, 16.07])}>
        Giả lập nhấp đúp bản đồ
      </button>
    </div>
  ),
}))

vi.mock('@/features/ai-assistant/poi-results-map', () => ({
  PoiResultsMap: ({ items }: { items: Array<{ name: string }> }) => <div data-testid="discovery-map">{items.map(item => item.name).join(', ')}</div>,
}))

import { TripDetailPage } from './trip-detail-page'
import { PlannerPage } from './planner'
import { TripsPage, TripFormPage } from './trip-list-pages'

function renderWithDataRouter(initialEntry: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(
    [
      { path: '/ai/trip-planner', element: <PlannerPage /> },
      { path: '/trips', element: <TripsPage /> },
      { path: '/trips/new', element: <TripFormPage /> },
      { path: '/trips/draft', element: <TripDetailPage /> },
      { path: '/trips/:id', element: <TripDetailPage /> },
      { path: '/explore', element: <div>Explore Destination Page</div> },
    ],
    { initialEntries: [initialEntry] },
  )
  return {
    router,
    ...render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    ),
  }
}

describe('Unified trip draft editor & chatbot flow', () => {
  beforeEach(() => {
    chatMock.mockReset()
    exploreChatMock.mockReset()
    saveItineraryPlanMock.mockReset()
    saveTripMock.mockReset()
    sessionStorage.clear()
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
    useTripDraftStore.getState().clearDraft()
    useTripDiscoveryStore.getState().reset()
  })

  afterEach(cleanup)

  it('shows result cards and history without rerunning searches or changing the plan, then delegates Add to the planner', { timeout: 15000 }, async () => {
    const user=userEvent.setup()
    const poi={id:'food-1',type:'restaurant' as const,name:'Quán món địa phương',city:'Đà Nẵng',description:'Món địa phương',price:null,rating:4.5,reviewCount:12,lat:16.06,lng:108.22}
    exploreChatMock.mockResolvedValueOnce({conversationId:'food-search',intent:'recommendation',status:'answered',message:'Có một quán phù hợp.',messageSource:'gemini',degraded:false,result:{type:'recommendation',pois:[poi]}})
      .mockResolvedValueOnce({conversationId:'food-search',intent:'recommendation',status:'answered',message:'Không có kết quả mới.',messageSource:'template',degraded:false,result:{type:'recommendation',pois:[]}})
    chatMock.mockResolvedValue({conversationId:'planner-current',intent:'trip_planning',status:'needs_clarification',message:'Mình đang giữ lịch để kiểm tra.',messageSource:'workflow',degraded:false,result:{type:'trip_preview',preview:null}})
    renderWithDataRouter('/trips/trip-saved-1')
    await user.click(await screen.findByRole('button',{name:'Mở Trợ lý AI chỉnh sửa lịch trình'}))
    expect(screen.queryByRole('tablist',{name:'Nội dung chuyến đi'})).not.toBeInTheDocument()
    const before=useTripDraftStore.getState().stops
    const input=screen.getByRole('textbox',{name:'Nhập câu hỏi cho trợ lý AI'})
    await user.type(input,'/search Món ăn địa phương{Enter}')
    expect(await screen.findByRole('link',{name:'Xem chi tiết Quán món địa phương'})).toBeInTheDocument()
    expect(exploreChatMock).toHaveBeenLastCalledWith(expect.objectContaining({city:'Đà Nẵng',message:'/search Món ăn địa phương'}))
    expect(screen.getByTestId('discovery-map')).toHaveTextContent('Quán món địa phương')
    expect(chatMock).not.toHaveBeenCalled()
    await user.type(input,'/search Món khác{Enter}')
    expect(await screen.findByText('Kết quả cho “Món khác”')).toBeInTheDocument()
    expect(screen.getByTestId('discovery-map')).toHaveTextContent('')
    expect(screen.queryByRole('link',{name:'Xem chi tiết Quán món địa phương'})).not.toBeInTheDocument()
    await user.click(screen.getByRole('button',{name:'Lượt tìm kiếm trước'}))
    expect(await screen.findByRole('link',{name:'Xem chi tiết Quán món địa phương'})).toBeInTheDocument()
    expect(exploreChatMock).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('tablist',{name:'Nội dung chuyến đi'})).not.toBeInTheDocument()
    expect(useTripDraftStore.getState().stops).toEqual(before)
    await user.click(screen.getByRole('button',{name:'Thêm vào lịch'}))
    await user.selectOptions(screen.getByRole('combobox',{name:'Ngày thêm địa điểm'}),'2')
    await user.click(screen.getByRole('button',{name:'Thêm vào lịch'}))
    await waitFor(() =>
  expect(chatMock).toHaveBeenCalledWith(
    expect.objectContaining({ message: '/add [place:food-1] day:2' }),
  ),
)
    expect(useTripDraftStore.getState().stops).toEqual(before)
  })

  it('shows ten cards and map places together, expanding both without another API call', async () => {
    const user = userEvent.setup()
    const pois = Array.from({length: 23}, (_, i) => ({id: `poi-${i}`, type: 'destination' as const, name: `Địa điểm ${String(i + 1).padStart(2, '0')}`, city: 'Đà Nẵng', description: 'Điểm tham quan', price: null, lat: 16.06, lng: 108.22}))
    exploreChatMock.mockResolvedValue({conversationId: 'many-results', intent: 'recommendation', status: 'answered', message: 'Gợi ý 10 địa điểm đầu tiên.', messageSource: 'gemini', degraded: false, result: {type: 'recommendation', pois}})
    renderWithDataRouter('/trips/trip-saved-1')
    await user.click(await screen.findByRole('button', {name: 'Mở Trợ lý AI chỉnh sửa lịch trình'}))
    await user.type(screen.getByRole('textbox', {name: 'Nhập câu hỏi cho trợ lý AI'}), '/search địa điểm tham quan{Enter}')
    expect(await screen.findByRole('link', {name: 'Xem chi tiết Địa điểm 10'})).toBeInTheDocument()
    expect(screen.queryByRole('link', {name: 'Xem chi tiết Địa điểm 11'})).not.toBeInTheDocument()
    expect(screen.getByTestId('discovery-map')).toHaveTextContent('Địa điểm 10')
    expect(screen.getByTestId('discovery-map')).not.toHaveTextContent('Địa điểm 11')
    await user.click(screen.getByRole('button', {name: 'Xem thêm địa điểm'}))
    expect(await screen.findByRole('link', {name: 'Xem chi tiết Địa điểm 20'})).toBeInTheDocument()
    expect(screen.queryByRole('link', {name: 'Xem chi tiết Địa điểm 21'})).not.toBeInTheDocument()
    expect(screen.getByTestId('discovery-map')).toHaveTextContent('Địa điểm 20')
    expect(screen.getByTestId('discovery-map')).not.toHaveTextContent('Địa điểm 21')
    await user.click(screen.getByRole('button', {name: 'Xem thêm địa điểm'}))
    expect(await screen.findByRole('link', {name: 'Xem chi tiết Địa điểm 23'})).toBeInTheDocument()
    expect(screen.getByTestId('discovery-map')).toHaveTextContent('Địa điểm 23')
    expect(screen.queryByRole('button', {name: 'Xem thêm địa điểm'})).not.toBeInTheDocument()
    expect(exploreChatMock).toHaveBeenCalledTimes(1)
    expect(chatMock).not.toHaveBeenCalled()
  })

  it.each([
    ['/search', 'search', 'Bãi biển đẹp ở Đà Nẵng'],
    ['/recommend', 'recommendation', 'Nơi yên tĩnh ở Đà Nẵng'],
  ])('routes %s through discovery without changing the active plan', async (command, mode, query) => {
    const user=userEvent.setup()
    exploreChatMock.mockResolvedValue({conversationId:'discovery-only',intent:'recommendation',status:'answered',message:'Các địa điểm phù hợp.',messageSource:'template',degraded:false,result:{type:'recommendation',pois:[]}})
    renderWithDataRouter('/trips/trip-saved-1')
    await user.click(await screen.findByRole('button',{name:'Mở Trợ lý AI chỉnh sửa lịch trình'}))
    useTripDraftStore.getState().setConversationId('planner-current')
    const before=useTripDraftStore.getState()
    await user.type(screen.getByRole('textbox',{name:'Nhập câu hỏi cho trợ lý AI'}),`${command} ${query}`)
    await user.click(screen.getByRole('button',{name:'Gửi tin nhắn'}))
    expect((await screen.findAllByText('Các địa điểm phù hợp.')).length).toBeGreaterThan(0)
    expect(exploreChatMock).toHaveBeenCalledWith(expect.objectContaining({mode,message:`${command} ${query}`}))
    expect(exploreChatMock.mock.calls[0]?.[0]).not.toHaveProperty('conversationId')
    expect(chatMock).not.toHaveBeenCalled()
    expect(useTripDraftStore.getState().stops).toEqual(before.stops)
    expect(useTripDraftStore.getState().trip).toEqual(before.trip)
    expect(useTripDraftStore.getState().conversationId).toBe('planner-current')
    expect(saveItineraryPlanMock).not.toHaveBeenCalled()
  })

  it('starts a genuinely blank trip from New instead of offering edits to the previous plan', async () => {
    const user = userEvent.setup()
    const { router } = renderWithDataRouter('/trips/trip-saved-1')
    await user.click(await screen.findByRole('button', { name: 'Mở Trợ lý AI chỉnh sửa lịch trình' }))
    await user.click(screen.getByRole('button', { name: 'Hội thoại mới' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/trips/draft'))
    expect(await screen.findByText('Bạn muốn đi đâu?')).toBeInTheDocument()
    const state=useTripDraftStore.getState()
    expect(state.trip?.city).toBe('')
    expect(state.stops).toEqual([])
    expect(state.activities).toEqual([])
    expect(state.messages).toEqual([])
    expect(state.conversationId).toBeUndefined()
    expect(state.aiDraftId).toBeUndefined()
    expect(state.aiDraftVersion).toBeUndefined()
    expect(screen.queryByRole('button', { name: /Bỏ Bảo tàng Chăm/ })).not.toBeInTheDocument()
    expect(saveTripMock).not.toHaveBeenCalled()
    expect(saveItineraryPlanMock).not.toHaveBeenCalled()
  })

  it('shows "Tạo bằng AI" label on /trips and opens /trips/new as an unsaved draft', async () => {
    const user = userEvent.setup()
    renderWithDataRouter('/trips')

    expect(screen.getByRole('link', { name: /Tạo bằng AI/i })).toBeInTheDocument()
    expect(screen.queryByText(/Tạo bằng demo/i)).not.toBeInTheDocument()
    expect(screen.getByText('Lịch trình AI')).toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: /Tạo thủ công/i }))
    await user.type(screen.getByLabelText('Tên chuyến đi'), 'Chuyến đi tự chọn')
    await user.click(screen.getByRole('button', { name: /Tiếp tục tạo bản nháp/i }))

    expect(saveTripMock).not.toHaveBeenCalled()
    expect(await screen.findByText('Bản nháp chưa lưu')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Mở Trợ lý AI chỉnh sửa lịch trình' })).not.toBeInTheDocument()
    expect(screen.queryByRole('complementary', { name: 'Trợ lý AI Lịch trình' })).not.toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Trợ lý AI' })).not.toBeInTheDocument()
    expect(screen.getByText(/bấm nút Thêm điểm dừng bên dưới/i)).toBeInTheDocument()
    expect(screen.getByTestId('itinerary-map')).toHaveAttribute('data-allow-manual-add', 'true')
    expect(screen.getByRole('button', { name: 'Thêm điểm dừng vào ngày 1' })).toBeInTheDocument()
  })

  it('preserves chatbot and map edits across navigation and saves only on explicit request', { timeout: 15000 }, async () => {
    const replanResponse: TravelChatResponse = {
      conversationId: 'conv-trip-1',
      intent: 'trip_planning',
      status: 'preview_updated',
      message: 'Đã cập nhật ngày 1 theo yêu cầu của bạn.',
      messageSource: 'template',
      degraded: false,
      result: {
        type: 'trip_preview',
        preview: {
          trip: { ...savedTrip, status: 'DRAFT' },
          draftId: 'ai-draft-99',
          draftVersion: 2,
          changedDay: 1,
          totalDistanceKm: 8.5,
          stops: [
            {
              id: 'ai-stop-1',
              tripId: 'ai-draft-99',
              placeId: 'place-2',
              name: 'Cầu Rồng',
              address: 'Đà Nẵng',
              lat: 16.061,
              lng: 108.227,
              start: '2026-12-10T09:00',
              end: '2026-12-10T10:30',
              order: 1,
              note: '',
            },
          ],
          activities: [],
          totalCost: null,
          explanation: 'Đã đổi sang Cầu Rồng',
        },
      },
    }
    chatMock.mockResolvedValueOnce(replanResponse)
    saveItineraryPlanMock.mockResolvedValueOnce({
      ...savedTrip,
      updatedAt: '2026-12-01T12:00:00.000Z',
    })

    const user = userEvent.setup()
    const { router } = renderWithDataRouter('/trips/trip-saved-1')

    expect(await screen.findByText('Bảo tàng Chăm')).toBeInTheDocument()

    // Add a custom point from double-click callback on map -> edits draft only
    await user.click(screen.getByRole('button', { name: 'Giả lập nhấp đúp bản đồ' }))
    await user.clear(screen.getByLabelText('Tên điểm dừng'))
    await user.type(screen.getByLabelText('Tên điểm dừng'), 'Quán cà phê ven sông')
    await user.click(screen.getByRole('button', { name: 'Thêm điểm dừng' }))

    expect(saveItineraryPlanMock).not.toHaveBeenCalled()
    expect(screen.getByText('Quán cà phê ven sông')).toBeInTheDocument()
    expect(screen.getByText('Có thay đổi chưa lưu')).toBeInTheDocument()

    // Open floating Chatbot button at bottom-left and send replanning prompt
    await user.click(screen.getByRole('button', { name: 'Mở Trợ lý AI chỉnh sửa lịch trình' }))
    await user.type(screen.getByLabelText('Nhập câu hỏi cho trợ lý AI'), 'Ngày 1 tối đa 2 điểm')
    await user.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }))

    await waitFor(() => {
      expect(chatMock).toHaveBeenCalledWith(
        expect.objectContaining({
          intent: 'trip_planning',
          syncSnapshot: true,
        }),
      )
    })
    // Both AI updated stop and custom map stop coexist in the draft
    expect(await screen.findByText('Cầu Rồng')).toBeInTheDocument()
    expect(screen.getByText('Quán cà phê ven sông')).toBeInTheDocument()
    expect(screen.getByTestId('itinerary-map')).toHaveAttribute('data-allow-manual-add', 'false')
    expect(screen.queryByRole('button', { name: /Thêm điểm dừng vào ngày/i })).not.toBeInTheDocument()
    expect(screen.getByText('8.5 km')).toBeInTheDocument()

    const draftBeforeNavigation = useTripDraftStore.getState()
    // Internal navigation keeps the session draft without forcing a save.
    await user.click(screen.getByRole('link', { name: '← Chuyến đi của tôi' }))
    expect(await screen.findByRole('heading', { name: 'Chuyến đi của tôi' })).toBeInTheDocument()
    expect(screen.queryByText('Bạn có thay đổi chưa lưu')).not.toBeInTheDocument()
    expect(saveItineraryPlanMock).not.toHaveBeenCalled()
    expect(useTripDraftStore.getState().stops).toEqual(draftBeforeNavigation.stops)
    expect(useTripDraftStore.getState().dirty).toBe(true)

    await act(async () => { await router.navigate('/trips/trip-saved-1') })
    expect(await screen.findByText('Cầu Rồng')).toBeInTheDocument()
    expect(screen.getByText('Quán cà phê ven sông')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Lưu' }))
    await waitFor(() => {
      expect(saveItineraryPlanMock).toHaveBeenCalledTimes(1)
    })
    expect(useTripDraftStore.getState().dirty).toBe(false)
  })

  it('redirects /ai/trip-planner directly into /trips/draft with chatbot open and onboarding guide', async () => {
    chatMock.mockResolvedValueOnce({
      conversationId: 'conv-blank-1',
      intent: 'trip_planning',
      status: 'preview_created',
      message: 'Mình đã xếp 2 ngày ở Đà Nẵng.',
      messageSource: 'template',
      degraded: false,
      result: {
        type: 'trip_preview',
        preview: {
          trip: { ...savedTrip, id: 'draft-ai-1', status: 'DRAFT' },
          draftId: 'draft-ai-1',
          draftVersion: 1,
          changedDay: null,
          totalDistanceKm: 4.2,
          stops: [
            {
              id: 'stop-new-1',
              tripId: 'draft-ai-1',
              placeId: 'place-1',
              name: 'Bảo tàng Chăm',
              address: 'Đà Nẵng',
              start: '2026-12-10T09:00',
              end: '2026-12-10T10:30',
              order: 1,
              note: '',
            },
          ],
          activities: [],
          totalCost: null,
          explanation: 'Tạo mới',
        },
      },
    })

    const user = userEvent.setup()
    renderWithDataRouter('/ai/trip-planner')

    expect(await screen.findByText('Bạn muốn đi đâu?')).toBeInTheDocument()
    const input = screen.getByLabelText('Nhập câu hỏi cho trợ lý AI')
    await user.type(input, 'Lập lịch trình Đà Nẵng 2 ngày cho 2 người')
    await user.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }))

    await waitFor(() => {
      expect(chatMock).toHaveBeenCalledWith(
        expect.objectContaining({
          intent: 'trip_planning',
          message: 'Lập lịch trình Đà Nẵng 2 ngày cho 2 người',
        }),
      )
    })
    expect(await screen.findByText('Bảo tàng Chăm')).toBeInTheDocument()
  })

  it('hides AI chat pane on desktop (lg:hidden) when closing chat from a blank AI draft', async () => {
    const user = userEvent.setup()
    renderWithDataRouter('/ai/trip-planner')

    const chatAside = await screen.findByRole('complementary', { name: 'Trợ lý AI Lịch trình' })
    const chatWrapper = chatAside.parentElement
    expect(chatWrapper).not.toBeNull()
    expect(chatWrapper).toHaveClass('block', 'lg:block')
    expect(chatWrapper).not.toHaveClass('lg:hidden')

    await user.click(screen.getByRole('button', { name: 'Đóng khung trợ lý AI' }))

    expect(chatWrapper).toHaveClass('lg:hidden')
    expect(chatWrapper).not.toHaveClass('lg:block')
    expect(screen.getByRole('button', { name: 'Mở Trợ lý AI chỉnh sửa lịch trình' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Mở Trợ lý AI chỉnh sửa lịch trình' }))

    expect(chatWrapper).toHaveClass('lg:block')
    expect(chatWrapper).not.toHaveClass('lg:hidden')
  })
})
