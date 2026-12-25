import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Itinerary, Stopover, TravelActivity } from '@/types/domain'
import { ItineraryTray } from './itinerary-tray'

const twelveDays = Array.from({ length: 12 }, (_, idx) => {
  const day = String(idx + 1).padStart(2, '0')
  return `2026-12-${day}`
})

const sampleTrip: Itinerary = {
  id: 'trip-1',
  userId: 'user-1',
  name: 'Khám phá Đà Nẵng 12 ngày',
  city: 'Đà Nẵng',
  startDate: '2026-12-01',
  endDate: '2026-12-12',
  adults: 2,
  children: 1,
  budget: 10_000_000,
  note: '',
  source: 'demo-planner',
  status: 'SAVED',
}

const sampleStops: Stopover[] = [
  {
    id: 'stop-1',
    tripId: 'trip-1',
    placeId: 'place-1',
    name: 'Đường lên đỉnh Bàn Cờ',
    address: 'Yết Kiêu, Sơn Trà, Đà Nẵng',
    lat: 16.118,
    lng: 108.277,
    start: '2026-12-01T09:00',
    end: '2026-12-01T11:00',
    order: 1,
    note: '',
  },
  {
    id: 'stop-2',
    tripId: 'trip-1',
    placeId: 'place-2',
    name: 'Bãi biển Mỹ Khê',
    address: 'Võ Nguyên Giáp, Sơn Trà',
    lat: 16.059,
    lng: 108.246,
    start: '2026-12-01T11:30',
    end: '2026-12-01T13:30',
    order: 2,
    note: '',
  },
]

const sampleActivities: TravelActivity[] = [
  {
    id: 'act-1',
    stopId: 'stop-1',
    name: 'Ngắm toàn cảnh bán đảo Sơn Trà',
    start: '2026-12-01T09:00',
    end: '2026-12-01T10:00',
    note: 'Đi sớm tránh sương mù',
    cost: 150_000,
  },
  {
    id: 'act-2',
    stopId: 'stop-1',
    name: 'Uống cà phê đỉnh núi',
    start: '2026-12-01T10:15',
    end: '2026-12-01T10:50',
    note: '',
    cost: 100_000,
  },
]

function renderTray(overrides: Partial<Parameters<typeof ItineraryTray>[0]> = {}) {
  const props: Parameters<typeof ItineraryTray>[0] = {
    trip: sampleTrip,
    stops: sampleStops,
    activities: sampleActivities,
    days: twelveDays,
    activeDay: '2026-12-01',
    stopForm: null,
    activityForm: null,
    isNewDraft: false,
    dirty: true,
    totalDistanceKm: 12.4,
    routingProfile: 'driving',
    routeDisplayScope: 'active_day',
    canCalculateRoute: true,
    routeNeedsUpdate: true,
    onChangeRoutingProfile: vi.fn(),
    onChangeRouteDisplayScope: vi.fn(),
    onCalculateRoute: vi.fn(),
    onSavePlan: vi.fn(),
    onEditTripMeta: vi.fn(),
    onChangeDay: vi.fn(),
    onAddStop: vi.fn(),
    onEditStop: vi.fn(),
    onChangeStop: vi.fn(),
    onSaveStop: vi.fn(),
    onCancelStop: vi.fn(),
    onAddActivity: vi.fn(),
    onEditActivity: vi.fn(),
    onChangeActivity: vi.fn(),
    onSaveActivity: vi.fn(),
    onCancelActivity: vi.fn(),
    onLocateStop: vi.fn(),
    onDelete: vi.fn(),
    ...overrides,
  }
  return {
    props,
    ...render(
      <MemoryRouter>
        <ItineraryTray {...props} />
      </MemoryRouter>,
    ),
  }
}

describe('ItineraryTray minimalist redesign', () => {
  afterEach(cleanup)

  it('shows full trip overview, compact Save & Budget in header, and paginates 12 days in 5-day pages (2 clicks to reach Day 12)', async () => {
    const user = userEvent.setup()
    const { props } = renderTray()

    // Full overview metadata visible in header
    const header = screen.getByRole('banner')
    expect(within(header).getByText('Khám phá Đà Nẵng 12 ngày')).toBeInTheDocument()
    expect(within(header).getByText('2 điểm dừng')).toBeInTheDocument()
    expect(within(header).getByText('2 hoạt động')).toBeInTheDocument()
    expect(within(header).getByText('2 NL · 1 TE')).toBeInTheDocument()
    expect(within(header).getByText('12.4 km')).toBeInTheDocument()
    expect(within(header).getByRole('button', { name: 'Lưu' })).toBeEnabled()
    expect(within(header).getByText(/Đã chi/)).toBeInTheDocument()
    expect(within(header).getByText(/Còn/)).toBeInTheDocument()

    // Fixed 5-day page 1: N1..N5
    const rail = screen.getByRole('navigation', { name: 'Điều khiển lịch trình' })
    expect(within(rail).getByRole('button', { name: 'Ngày 1' })).toBeInTheDocument()
    expect(within(rail).getByRole('button', { name: 'Ngày 5' })).toBeInTheDocument()
    expect(within(rail).queryByRole('button', { name: 'Ngày 6' })).not.toBeInTheDocument()
    expect(within(rail).getByText('1/3')).toBeInTheDocument()

    // Click 1 -> N6..N10
    await user.click(within(rail).getByRole('button', { name: 'Nhóm ngày tiếp theo' }))
    expect(within(rail).getByRole('button', { name: 'Ngày 6' })).toBeInTheDocument()
    expect(within(rail).getByRole('button', { name: 'Ngày 10' })).toBeInTheDocument()
    expect(within(rail).getByText('2/3')).toBeInTheDocument()

    // Click 2 -> N11..N12
    await user.click(within(rail).getByRole('button', { name: 'Nhóm ngày tiếp theo' }))
    expect(within(rail).getByRole('button', { name: 'Ngày 11' })).toBeInTheDocument()
    expect(within(rail).getByRole('button', { name: 'Ngày 12' })).toBeInTheDocument()
    expect(within(rail).getByText('3/3')).toBeInTheDocument()

    await user.click(within(rail).getByRole('button', { name: 'Ngày 12' }))
    expect(props.onChangeDay).toHaveBeenCalledWith('2026-12-12')

    // Route actions remain available without a transport selector.
    expect(within(rail).queryByRole('group', { name: 'Phương tiện di chuyển' })).not.toBeInTheDocument()
    expect(props.onChangeRoutingProfile).not.toHaveBeenCalled()

    await user.click(within(rail).getByRole('button', { name: 'Tính đường đi' }))
    expect(props.onCalculateRoute).toHaveBeenCalledTimes(1)

    await user.click(
      within(rail).getByRole('button', { name: 'Hiển thị tuyến: Ngày đang chọn' }),
    )
    expect(props.onChangeRouteDisplayScope).toHaveBeenCalledWith('all_days')
  })

  it('renders numbered activity icon badges instead of nested cards and supports editing & quick-switching inside in-tray modal', async () => {
    const user = userEvent.setup()
    const { props, rerender } = renderTray()

    // Activities are rendered as compact numbered buttons, NOT nested detail cards
    const act1Btn = screen.getByRole('button', {
      name: 'Hoạt động 1: Ngắm toàn cảnh bán đảo Sơn Trà',
    })
    const act2Btn = screen.getByRole('button', {
      name: 'Hoạt động 2: Uống cà phê đỉnh núi',
    })
    expect(act1Btn).toHaveTextContent('1')
    expect(act2Btn).toHaveTextContent('2')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    const firstActivity = sampleActivities[0]!
    const secondActivity = sampleActivities[1]!

    await user.click(act1Btn)
    expect(props.onEditActivity).toHaveBeenCalledWith(firstActivity)

    // Re-render with activityForm set -> in-tray ActivityModal opens
    rerender(
      <MemoryRouter>
        <ItineraryTray {...props} activityForm={firstActivity} />
      </MemoryRouter>,
    )

    const dialog = screen.getByRole('dialog', { name: 'Hoạt động #1' })
    expect(dialog).toBeInTheDocument()
    expect(within(dialog).getByDisplayValue('Ngắm toàn cảnh bán đảo Sơn Trà')).toBeInTheDocument()

    // Quick-switch to activity #2 directly inside modal
    await user.click(
      within(dialog).getByRole('button', {
        name: 'Chuyển sang hoạt động 2: Uống cà phê đỉnh núi',
      }),
    )
    expect(props.onEditActivity).toHaveBeenCalledWith(secondActivity)

    // Delete action inside modal
    await user.click(
      within(dialog).getByRole('button', {
        name: 'Xóa hoạt động Ngắm toàn cảnh bán đảo Sơn Trà',
      }),
    )
    expect(props.onDelete).toHaveBeenCalledWith({
      kind: 'activity',
      id: 'act-1',
      stopId: 'stop-1',
    })
  })

  it('shows the footer add-stop button only when allowManualAdd is enabled', async () => {
    const user = userEvent.setup()
    const { props, rerender } = renderTray({ allowManualAdd: false })
    expect(screen.queryByRole('button', { name: /Thêm điểm dừng vào ngày/i })).not.toBeInTheDocument()

    rerender(
      <MemoryRouter>
        <ItineraryTray {...props} allowManualAdd />
      </MemoryRouter>,
    )
    const addBtn = screen.getByRole('button', { name: 'Thêm điểm dừng vào ngày 1' })
    await user.click(addBtn)
    expect(props.onAddStop).toHaveBeenCalledWith('2026-12-01')
  })
})
