import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Itinerary, Stopover, TravelActivity, TravelChatResponse } from '@/types/domain'
import { useSession } from '@/stores/session'
import { useTripDraftStore } from '@/stores/trip-draft'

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

const { chatMock, saveItineraryPlanMock, saveTripMock } = vi.hoisted(() => ({
  chatMock: vi.fn(),
  saveItineraryPlanMock: vi.fn(),
  saveTripMock: vi.fn(),
}))

vi.mock('@/services', () => ({
  isMock: false,
  repo: {
    chat: chatMock,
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
  usePublicPlace: () => ({ data: null, isFetching: false, error: null }),
  useCatalog: () => ({
    data: { destinations: [{ id: 'place-1', name: 'Bảo tàng Chăm', city: 'Đà Nẵng', region: 'Hải Châu', category: 'Điểm tham quan', description: '', tags: [], price: 0 }] },
    isLoading: false,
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
  ItineraryMap: ({ onMapClick }: { onMapClick: (point: [number, number]) => void }) => (
    <div data-testid="itinerary-map">
      <button type="button" onClick={() => onMapClick([108.25, 16.07])}>
        Giả lập nhấp đúp bản đồ
      </button>
    </div>
  ),
}))

import { TripDetailPage } from './trip-detail-page'
import { PlannerPage } from './planner'
import { repo } from '@/services'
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
  })

  afterEach(cleanup)

  it('confirms local draft deletion, allows cancellation and keeps saved trips intact', async () => {
    const user = userEvent.setup()
    useTripDraftStore.getState().initBlankAiDraft('tourist-1')
    useTripDraftStore.getState().upsertStop({...savedStops[0]!, id:'draft-stop',tripId:''})
    useTripDraftStore.getState().appendMessage({id:'draft-message',role:'user',text:'Lập lịch Đà Nẵng',createdAt:Date.now()})
    renderWithDataRouter('/trips')
    await user.click(screen.getByRole('button',{name:'Xóa bản nháp',exact:true}))
    expect(screen.getByRole('dialog',{name:'Xóa bản nháp chưa lưu?'})).toBeInTheDocument()
    await user.click(screen.getByRole('button',{name:'Giữ lại',exact:true}))
    expect(useTripDraftStore.getState().trip).not.toBeNull()
    expect(useTripDraftStore.getState().stops).toHaveLength(1)
    await user.click(screen.getByRole('button',{name:'Xóa bản nháp',exact:true}))
    await user.click(screen.getByRole('button',{name:'Xác nhận xóa bản nháp'}))
    expect(useTripDraftStore.getState().trip).toBeNull()
    expect(useTripDraftStore.getState().stops).toEqual([])
    expect(useTripDraftStore.getState().messages).toEqual([])
    expect(screen.queryByRole('link',{name:'Tiếp tục chỉnh sửa'})).not.toBeInTheDocument()
    expect(screen.getByText(savedTrip.name)).toBeInTheDocument()
    expect(repo.deleteTrip).not.toHaveBeenCalled()
    expect(chatMock).not.toHaveBeenCalled()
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
    expect(screen.getByRole('button', { name: 'Mở Trợ lý AI chỉnh sửa lịch trình' })).toBeInTheDocument()
  })

  it('edits draft via floating chatbot and custom map point, guards navigation with alert dialog, and saves once via transactional plan API', { timeout: 15000 }, async () => {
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
    renderWithDataRouter('/trips/trip-saved-1')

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
    expect(screen.getByText('8.5 km')).toBeInTheDocument()

    // Attempt to leave page via link -> Alert Dialog blocks navigation
    await user.click(screen.getByRole('link', { name: '← Chuyến đi của tôi' }))
    expect(await screen.findByText('Bạn có thay đổi chưa lưu')).toBeInTheDocument()

    // Click "Lưu & thoát" -> calls transactional saveItineraryPlan once and navigates to /trips
    await user.click(screen.getByRole('button', { name: 'Lưu & thoát' }))
    await waitFor(() => {
      expect(saveItineraryPlanMock).toHaveBeenCalledTimes(1)
    })
    expect(await screen.findByRole('heading', { name: 'Chuyến đi của tôi' })).toBeInTheDocument()
  })

  it('redirects /ai/trip-planner directly into /trips/draft with chatbot open and onboarding guide', async () => {
    chatMock.mockResolvedValueOnce({
      conversationId: 'conv-blank-1',
      intent: 'trip_planning',
      status: 'preview_created',
      message: 'Mình đã xếp 2 ngày ở Đà Nẵng.',
      suggestedActions: [{id: 'issued-action', label: 'Xem điểm đầu tiên', kind: 'button', options: [], minSelections: 1, maxSelections: 1}],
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

    expect(await screen.findByText('Mô tả chuyến đi bạn muốn lập')).toBeInTheDocument()
    const input = screen.getByLabelText('Nhập câu hỏi cho trợ lý AI')
    await user.type(input, 'Lập lịch trình Đà Nẵng 2 ngày cho 2 người')
    await user.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }))

    await waitFor(() => {
      expect(chatMock).toHaveBeenCalledWith({
        requestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
        intent: 'trip_planning',
        message: 'Lập lịch trình Đà Nẵng 2 ngày cho 2 người',
      })
    })
    expect(await screen.findByText('Bảo tàng Chăm')).toBeInTheDocument()
    chatMock.mockResolvedValueOnce({conversationId: 'conv-blank-1', intent: 'trip_planning', status: 'answered',
      message: 'Thông tin Bảo tàng Chăm.', messageSource: 'workflow', degraded: false, suggestedActions: [],
      result: {type: 'trip_preview', preview: null}})
    await user.click(await screen.findByRole('button', {name: 'Xem điểm đầu tiên'}))
    await waitFor(() => expect(chatMock).toHaveBeenLastCalledWith(expect.objectContaining({
      actionId: 'issued-action', actionValues: {}, conversationId: 'conv-blank-1', draftId: 'draft-ai-1', expectedVersion: 1,
    })))
    expect(await screen.findByText('Thông tin Bảo tàng Chăm.')).toBeInTheDocument()
    expect(screen.getByText('Bảo tàng Chăm')).toBeInTheDocument()
  })
})
