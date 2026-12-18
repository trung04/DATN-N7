import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSession } from '@/stores/session'
import { NotificationBell } from './notification-bell'

const { notificationsMock, markNotificationReadMock } = vi.hoisted(() => ({
  notificationsMock: vi.fn(),
  markNotificationReadMock: vi.fn(),
}))

vi.mock('@/services', () => ({
  isMock: false,
}))

vi.mock('@/services/api/client', () => ({
  api: {
    notifications: notificationsMock,
    markNotificationRead: markNotificationReadMock,
  },
}))

function renderNotificationBell(initialEntry = '/') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(
    [
      { path: '/', element: <NotificationBell /> },
      { path: '/notifications', element: <div>Trang thông báo chi tiết</div> },
      { path: '/bookings/:id', element: <div>Chi tiết đơn đặt phòng</div> },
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

describe('NotificationBell', () => {
  beforeEach(() => {
    notificationsMock.mockReset()
    markNotificationReadMock.mockReset()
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
  })

  afterEach(cleanup)

  it('fetches up to 3 latest notifications, opens popover on bell click, and navigates to /notifications via detail button', async () => {
    notificationsMock.mockResolvedValue({
      data: [
        {
          id: 'noti-1',
          type: 'BOOKING_CONFIRMED',
          title: 'Xác nhận booking mới',
          message: 'Đơn #101 đã được xác nhận.',
          link: '/bookings/b-101',
          readAt: null,
          createdAt: '2026-12-18T08:00:00.000Z',
        },
        {
          id: 'noti-2',
          type: 'PAYMENT_SUCCEEDED',
          title: 'Thanh toán thành công',
          message: 'Bạn đã thanh toán đơn #101.',
          link: '/bookings/b-101',
          readAt: '2026-12-18T08:05:00.000Z',
          createdAt: '2026-12-18T08:01:00.000Z',
        },
        {
          id: 'noti-3',
          type: 'BOOKING_CREATED',
          title: 'Tạo đơn thành công',
          message: 'Đơn #100 vừa được tạo.',
          link: '/bookings/b-100',
          readAt: '2026-12-18T07:00:00.000Z',
          createdAt: '2026-12-18T07:00:00.000Z',
        },
      ],
      meta: { page: 1, limit: 3, total: 5, unreadCount: 1 },
    })

    const user = userEvent.setup()
    const { router } = renderNotificationBell()

    await waitFor(() => {
      expect(notificationsMock).toHaveBeenCalledWith(1, 3)
    })

    const bell = await screen.findByRole('button', { name: 'Thông báo, 1 chưa đọc' })
    await user.click(bell)

    expect(screen.getByRole('dialog', { name: 'Danh sách thông báo nhanh' })).toBeInTheDocument()
    expect(screen.getByText('Xác nhận đơn đặt phòng mới')).toBeInTheDocument()
    expect(screen.getByText('Thanh toán thành công')).toBeInTheDocument()
    expect(screen.getByText('Tạo đơn thành công')).toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: /Xem chi tiết/i }))
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/notifications')
    })
  })

  it('marks an unread notification as read and navigates to its target link when clicked', async () => {
    notificationsMock.mockResolvedValue({
      data: [
        {
          id: 'noti-1',
          type: 'BOOKING_CONFIRMED',
          title: 'Đơn đã xác nhận',
          message: 'Phòng sẵn sàng nhận khách.',
          link: '/bookings/b-101',
          readAt: null,
          createdAt: '2026-12-18T08:00:00.000Z',
        },
      ],
      meta: { page: 1, limit: 3, total: 1, unreadCount: 1 },
    })
    markNotificationReadMock.mockResolvedValue({ id: 'noti-1', readAt: '2026-12-18T09:00:00.000Z' })

    const user = userEvent.setup()
    const { router } = renderNotificationBell()

    await user.click(await screen.findByRole('button', { name: 'Thông báo, 1 chưa đọc' }))
    await user.click(screen.getByRole('button', { name: /Đơn đã xác nhận/i }))

    await waitFor(() => {
      expect(markNotificationReadMock).toHaveBeenCalledWith('noti-1', expect.anything())
      expect(router.state.location.pathname).toBe('/bookings/b-101')
    })
  })
})
