import { computeDayRoutingSignature } from '@/features/trips/routing-summary'
import type { CancellationPreview, ItineraryRoutingSummary, RoutePreviewRequest } from '@/types/domain'
import type { AdminUser, AdminUserPage, AdminUserQuery, AppData, Booking, BookingInput, CreateAdminUserInput, Itinerary, Payment, PlannerInput, PlannerResult, RoomType, SaveItineraryPlanInput, Stopover, TravelActivity, TravelChatInput, TravelChatResponse, TravelPreferenceInput, TravelRecommendation, TwoFactorRecoveryCodes, TwoFactorSetup, TwoFactorVerification, UpdateAdminUserInput, User, UserProfileInput } from '@/types/domain'
import { assert } from '@/lib/errors'
import { addDay, nights, overlap, stayDays, todayPlus, uid } from '@/lib/utils'
import { DEMO_PASSWORD } from './seed'
import { cancellationQuote } from '@/lib/booking'
import { roomGuestLimits } from '@/lib/room-occupancy'
import { commit, readData } from './store'

const activeHold = (b: Booking) => b.status === 'PENDING_PAYMENT' && Date.parse(b.holdExpiresAt) > Date.now()

function mockCancellationPreview(booking: Booking | undefined): CancellationPreview {
  assert(booking?.status === 'CONFIRMED' || booking?.status === 'PENDING_PAYMENT', 'BOOKING_ACTION_NOT_ALLOWED', 'Đơn đặt phòng hiện không thể hủy.', 409)
  const unpaid = booking.status === 'PENDING_PAYMENT'
  const quote = unpaid ? { allowed: true, fee: 0, refund: 0 } : cancellationQuote(booking)
  assert(quote.allowed, 'BOOKING_CANCELLATION_NOT_ALLOWED', 'Đã đến giờ nhận phòng; không thể hủy trực tuyến.', 409)
  return {
    version: JSON.stringify([booking.id, booking.status, quote.fee, quote.refund]),
    currency: 'VND',
    policyName: unpaid ? 'Hủy trước khi thanh toán' : 'Chính sách hủy của đơn',
    policyDescription: unpaid ? 'Đơn chưa thanh toán được hủy miễn phí.' : booking.policySnapshot,
    feeRate: quote.fee > 0 ? booking.policyTermsSnapshot.lateFeeRate * 100 : 0,
    paidAmount: unpaid ? 0 : booking.total,
    feeAmount: quote.fee,
    refundAmount: quote.refund,
    refundMethod: quote.refund > 0 ? 'TO_BE_CONFIRMED' : null,
  }
}
const roomsBookedIn = (booking: Booking, roomId: string) => booking.roomIds
  ? booking.roomIds.filter(id => id === roomId).length
  : booking.roomId === roomId ? booking.rooms : 0
const soldOn = (data: AppData, roomId: string, date: string) => data.bookings.filter(b => b.checkIn <= date && date < b.checkOut && (b.status === 'CONFIRMED' || b.status === 'COMPLETED')).reduce((n, b) => n + roomsBookedIn(b, roomId), 0)
const heldOn = (data: AppData, roomId: string, date: string) => data.bookings.filter(b => b.checkIn <= date && date < b.checkOut && activeHold(b)).reduce((n, b) => n + roomsBookedIn(b, roomId), 0)
export const inventoryView = (data: AppData, roomId: string, date: string) => {
  const row = data.inventory.find(i => i.roomId === roomId && i.date === date)
  const sold = soldOn(data, roomId, date)
  const held = heldOn(data, roomId, date)
  return { row, sold, held, available: row ? Math.max(0, row.offered - sold - held) : 0 }
}
export const availableForStay = (data: AppData, roomId: string, checkIn: string, checkOut: string) => {
  const dates = stayDays(checkIn, checkOut)
  return dates.length ? Math.min(...dates.map(date => inventoryView(data, roomId, date).available)) : 0
}
const opensDuring = (hours: string | undefined, startHour: number, endHour: number) => {
  if (!hours || hours === 'Cả ngày') return true
  const times = [...hours.matchAll(/(\d{2}):(\d{2})/g)].map(match => Number(match[1]) * 60 + Number(match[2]))
  const [open, close] = times
  return open === undefined || close === undefined || open <= startHour * 60 && close >= endHour * 60
}

async function hash(value: string) {
  const bytes = new TextEncoder().encode(value)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), x => x.toString(16).padStart(2, '0')).join('')
}

export const mock = {
  publicData: async () => {
    const data = readData()
    const { destinations, hotels, rooms, inventory, restaurants, reviews, categories, services } = data
    const availability = inventory.map(row => ({ roomId: row.roomId, date: row.date, ...inventoryView(data, row.roomId, row.date) }))
    return { destinations, hotels, rooms, inventory, availability, restaurants, reviews, categories, services }
  },
  touristData: async (userId: string) => {
    const { users, preferences, trips, stops, activities, bookings, payments, refunds, reviews, favorites } = readData()
    return { user: users.find(u => u.id === userId), preference: preferences.find(p => p.userId === userId), trips: trips.filter(t => t.userId === userId), stops, activities, bookings: bookings.filter(b => b.userId === userId), payments, refunds, reviews, favorites: favorites[userId] ?? [] }
  },
  partnerData: async (userId: string) => {
    const data = readData()
    const partner = data.partners.find(p => p.userId === userId)
    return { partner, hotels: data.hotels.filter(h => partner?.hotelIds.includes(h.id)), rooms: data.rooms.filter(r => partner?.hotelIds.includes(r.hotelId)), inventory: data.inventory, bookings: data.bookings }
  },
  adminData: async () => {
    const { users, partners, hotels, rooms, bookings, payments, refunds, reviews, categories, services, settlements } = readData()
    return { users, partners, hotels, rooms, bookings, payments, refunds, reviews, categories, services, settlements }
  },
  adminUsers: async (query: AdminUserQuery): Promise<AdminUserPage> => {
    const rows = readData().users.map((user): AdminUser => {
      const [firstName = '', ...rest] = user.name.split(' ')
      return {
        id: user.id,
        username: user.adminMetadata?.username ?? (user.email.split('@')[0] ?? ''),
        email: user.email,
        googleAccountLinked: user.adminMetadata?.googleAccountLinked ?? false,
        firstName: user.adminMetadata?.firstName ?? (firstName || null),
        lastName: user.adminMetadata?.lastName ?? (rest.join(' ') || null),
        displayName: user.adminMetadata?.displayName ?? user.name,
        phoneNumber: user.adminMetadata?.phoneNumber ?? user.phone ?? null,
        dateOfBirth: user.adminMetadata?.dateOfBirth ?? null,
        gender: user.adminMetadata?.gender ?? null,
        status: user.adminMetadata?.status ?? 'ACTIVE',
        role: user.adminMetadata?.role ?? (user.role === 'partner' ? 'HOTEL_OWNER' : user.role === 'admin' ? 'ADMIN' : 'TOURIST'),
        isEmailVerified: user.adminMetadata?.isEmailVerified ?? user.verified,
        createdAt: user.adminMetadata?.createdAt ?? '2026-01-01T00:00:00.000Z',
        updatedAt: user.adminMetadata?.updatedAt ?? '2026-01-01T00:00:00.000Z',
      }
    })
    const search = query.search?.trim().toLowerCase() ?? ''
    const filtered = rows.filter(user =>
      (!search || `${user.username} ${user.email} ${user.displayName ?? ''}`.toLowerCase().includes(search)) &&
      (!query.status || user.status === query.status) &&
      (!query.role || user.role === query.role) &&
      (!query.gender || user.gender === query.gender) &&
      (query.isEmailVerified === undefined || user.isEmailVerified === query.isEmailVerified),
    )
    const direction = query.sortOrder === 'ASC' ? 1 : -1
    filtered.sort((a, b) => String(a[query.sortBy] ?? '').localeCompare(String(b[query.sortBy] ?? ''), 'vi') * direction)
    const offset = (query.page - 1) * query.limit
    return { data: filtered.slice(offset, offset + query.limit), meta: { page: query.page, limit: query.limit, total: filtered.length } }
  },
  adminUser: async (userId: string): Promise<AdminUser> => {
    const user = (await mock.adminUsers({ page: 1, limit: Number.MAX_SAFE_INTEGER, sortBy: 'createdAt', sortOrder: 'DESC' })).data.find(item => item.id === userId)
    assert(user, 'USER_NOT_FOUND', 'Không tìm thấy tài khoản.', 404)
    return user
  },
  createAdminUser: async (input: CreateAdminUserInput): Promise<AdminUser> => {
    const now = new Date().toISOString()
    const normalizedEmail = input.email.trim().toLowerCase()
    const username = input.username.trim().toLowerCase()
    assert(!readData().users.some(user => user.email.toLowerCase() === normalizedEmail || (user.adminMetadata?.username ?? user.email.split('@')[0] ?? '').toLowerCase() === username), 'IDENTITY_CONFLICT', 'Username hoặc email đã được sử dụng.', 409)
    assert(input.password.length >= 8 && /[A-Za-z]/.test(input.password) && /[0-9]/.test(input.password), 'PASSWORD', 'Mật khẩu cần ít nhất 8 ký tự, gồm chữ và số.')
    assert(!input.dateOfBirth || input.dateOfBirth <= now.slice(0, 10), 'DATE_OF_BIRTH', 'Ngày sinh không được ở tương lai.')
    const passwordHash = await hash(input.password)
    const created = commit(data => {
      const name = input.displayName || [input.firstName, input.lastName].filter(Boolean).join(' ') || username
      const user: User = { id: uid('user'), name, email: normalizedEmail, role: 'tourist', phone: input.phoneNumber ?? undefined, verified: false, passwordHash, adminMetadata: { username, googleAccountLinked: false, firstName: input.firstName || null, lastName: input.lastName || null, displayName: input.displayName || null, phoneNumber: input.phoneNumber || null, dateOfBirth: input.dateOfBirth || null, gender: input.gender || null, status: input.status, role: 'TOURIST', isEmailVerified: false, createdAt: now, updatedAt: now } }
      data.users.push(user)
      return user
    })
    return { ...input, id: created.id, username, email: normalizedEmail, googleAccountLinked: false, role: 'TOURIST', isEmailVerified: false, createdAt: now, updatedAt: now, firstName: input.firstName || null, lastName: input.lastName || null, displayName: input.displayName || null, phoneNumber: input.phoneNumber || null, dateOfBirth: input.dateOfBirth || null, gender: input.gender || null }
  },
  updateAdminUser: async (userId: string, input: UpdateAdminUserInput): Promise<AdminUser> => {
    const existing = await mock.adminUser(userId)
    const nextEmail = input.email?.trim().toLowerCase()
    const nextUsername = input.username?.trim().toLowerCase()
    if (nextEmail) assert(!readData().users.some(user => user.id !== userId && user.email.toLowerCase() === nextEmail), 'EMAIL_CONFLICT', 'Email đã được sử dụng.', 409)
    if (nextUsername) assert(!readData().users.some(user => user.id !== userId && (user.adminMetadata?.username ?? user.email.split('@')[0] ?? '').toLowerCase() === nextUsername), 'USERNAME_CONFLICT', 'Username đã được sử dụng.', 409)
    const updated = commit(data => {
      const user = data.users.find(item => item.id === userId)
      assert(user, 'USER_NOT_FOUND', 'Không tìm thấy tài khoản.', 404)
      const name = input.displayName ?? [input.firstName ?? existing.firstName, input.lastName ?? existing.lastName].filter(Boolean).join(' ')
      if (name) user.name = name
      if (nextEmail) user.email = nextEmail
      if (input.phoneNumber !== undefined) user.phone = input.phoneNumber ?? undefined
      if (input.role) user.role = input.role === 'ADMIN' ? 'admin' : input.role === 'HOTEL_OWNER' ? 'partner' : 'tourist'
      const emailChanged = Boolean(nextEmail && nextEmail !== existing.email)
      user.adminMetadata = { username: nextUsername ?? existing.username, googleAccountLinked: existing.googleAccountLinked, firstName: input.firstName === undefined ? existing.firstName : input.firstName, lastName: input.lastName === undefined ? existing.lastName : input.lastName, displayName: input.displayName === undefined ? existing.displayName : input.displayName, phoneNumber: input.phoneNumber === undefined ? existing.phoneNumber : input.phoneNumber, dateOfBirth: input.dateOfBirth === undefined ? existing.dateOfBirth : input.dateOfBirth, gender: input.gender === undefined ? existing.gender : input.gender, status: input.status ?? existing.status, role: input.role ?? existing.role, isEmailVerified: emailChanged ? false : existing.isEmailVerified, createdAt: existing.createdAt, updatedAt: new Date().toISOString() }
      user.adminMetadata.displayName = user.name
      user.verified = user.adminMetadata.isEmailVerified
      return user
    })
    return { ...existing, ...updated.adminMetadata, ...input, email: nextEmail ?? existing.email, displayName: updated.name, updatedAt: updated.adminMetadata?.updatedAt ?? new Date().toISOString() }
  },
  resetAdminUserPassword: async (userId: string, newPassword: string): Promise<void> => {
    assert(await mock.adminUser(userId), 'USER_NOT_FOUND', 'Không tìm thấy tài khoản.', 404)
    assert(newPassword.length >= 8 && newPassword.length <= 72 && /[A-Za-z]/.test(newPassword) && /[0-9]/.test(newPassword), 'PASSWORD', 'Mật khẩu cần từ 8 đến 72 ký tự, gồm chữ và số.')
    const passwordHash = await hash(newPassword)
    commit(data => { const user = data.users.find(item => item.id === userId); assert(user, 'USER_NOT_FOUND', 'Không tìm thấy tài khoản.', 404); user.passwordHash = passwordHash })
  },
  deleteAdminUser: async (userId: string): Promise<void> => commit(data => {
    const index = data.users.findIndex(user => user.id === userId)
    assert(index >= 0, 'USER_NOT_FOUND', 'Không tìm thấy tài khoản.', 404)
    data.users.splice(index, 1)
  }),
  currentUser: async (): Promise<User | null> => null,
  login: async (email: string, password: string): Promise<User> => {
    const user = readData().users.find(u => u.email.toLowerCase() === email.toLowerCase() || u.name.toLowerCase() === email.toLowerCase() || u.adminMetadata?.username?.toLowerCase() === email.toLowerCase())
    assert(user && user.verified, 'LOGIN', 'Tài khoản không tồn tại hoặc chưa xác minh.', 401)
    const valid = user.passwordHash ? user.passwordHash === await hash(password) : user.id.startsWith('user-') && password === DEMO_PASSWORD
    assert(valid, 'LOGIN', 'Mật khẩu không chính xác.', 401)
    return user
  },
  verifyTwoFactor: async (_code: string): Promise<TwoFactorVerification> => { throw new Error('2FA cần backend API.') },
  setupTwoFactor: async (): Promise<TwoFactorSetup> => { throw new Error('2FA cần backend API.') },
  confirmTwoFactor: async (_code: string): Promise<TwoFactorRecoveryCodes> => { throw new Error('2FA cần backend API.') },
  regenerateTwoFactorRecoveryCodes: async (_code: string): Promise<TwoFactorRecoveryCodes> => { throw new Error('2FA cần backend API.') },
  disableTwoFactor: async (_code: string): Promise<void> => { throw new Error('2FA cần backend API.') },
  logout: async (): Promise<void> => undefined,
  register: async (name: string, usernameOrEmail: string, emailOrPassword: string, maybePassword?: string) => {
    const email = maybePassword === undefined ? usernameOrEmail : emailOrPassword
    const password = maybePassword === undefined ? emailOrPassword : maybePassword
    const username = maybePassword === undefined
      ? (email.split('@')[0] ?? 'traveler').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 50).replace(/^[._-]+|[._-]+$/g, '') || 'traveler'
      : usernameOrEmail
    assert(!readData().users.some(u => u.email.toLowerCase() === email.toLowerCase()), 'DUPLICATE', 'Email đã được sử dụng.', 409)
    sessionStorage.setItem('smarttravel.pending', JSON.stringify({ name, username, email, passwordHash: await hash(password), expiresAt: Date.now() + 5 * 60000 }))
    return { demoOtp: '123456' }
  },
  verifyOtp: async (emailOrOtp: string, maybeOtp?: string): Promise<User> => {
    const raw = sessionStorage.getItem('smarttravel.pending')
    assert(raw, 'OTP', 'Không có yêu cầu xác thực. Vui lòng đăng ký lại.')
    const pending = JSON.parse(raw) as { name: string; username: string; email: string; passwordHash: string; expiresAt: number }
    const email = maybeOtp === undefined ? pending.email : emailOrOtp
    const otp = maybeOtp ?? emailOrOtp
    assert(pending.email.toLowerCase() === email.toLowerCase(), 'OTP', 'Email khÃ´ng khá»›p yÃªu cáº§u xÃ¡c minh.')
    assert(pending.expiresAt > Date.now(), 'OTP_EXPIRED', 'Mã OTP đã hết hạn. Vui lòng đăng ký lại.')
    assert(otp === '123456', 'OTP', 'Mã OTP không đúng.')
    const user = commit(data => {
      assert(!data.users.some(u => u.email.toLowerCase() === pending.email.toLowerCase()), 'DUPLICATE', 'Email đã được sử dụng.', 409)
      const now = new Date().toISOString()
      const record: User = { id: uid('tourist'), name: pending.name, email: pending.email, role: 'tourist', verified: true, passwordHash: pending.passwordHash, adminMetadata: { username: pending.username, googleAccountLinked: false, firstName: null, lastName: null, displayName: pending.name, phoneNumber: null, dateOfBirth: null, gender: null, role: 'TOURIST', status: 'ACTIVE', isEmailVerified: true, createdAt: now, updatedAt: now } }
      data.users.push(record)
      return record
    })
    sessionStorage.removeItem('smarttravel.pending')
    return user
  },
  requestOtp: async (email: string) => {
    assert(readData().users.some(u => u.email.toLowerCase() === email.toLowerCase()), 'AUTH_ACCOUNT_NOT_FOUND', 'Không tìm thấy tài khoản với email này.', 404)
    sessionStorage.setItem('smarttravel.reset', JSON.stringify({ email, expiresAt: Date.now() + 5 * 60000 }))
    return { demoOtp: '123456' }
  },
  resendOtp: async (email?: string) => {
    const raw = sessionStorage.getItem('smarttravel.pending')
    assert(raw, 'OTP', 'Không có yêu cầu xác thực.')
    const pending = JSON.parse(raw) as { email: string; expiresAt: number }
    assert(!email || pending.email.toLowerCase() === email.toLowerCase(), 'OTP', 'Email khÃ´ng khá»›p yÃªu cáº§u xÃ¡c minh.')
    pending.expiresAt = Date.now() + 5 * 60000
    sessionStorage.setItem('smarttravel.pending', JSON.stringify(pending))
    return { demoOtp: '123456' }
  },
  resetPassword: async (email: string, password: string, otp: string) => {
    assert(otp === '123456', 'OTP', 'Mã OTP không đúng.')
    const raw = sessionStorage.getItem('smarttravel.reset')
    assert(raw, 'OTP', 'Vui lòng yêu cầu mã đặt lại mật khẩu.')
    const pending = JSON.parse(raw) as { email: string; expiresAt: number }
    assert(pending.email === email && pending.expiresAt > Date.now(), 'OTP_EXPIRED', 'Mã OTP đã hết hạn.')
    const passwordHash = await hash(password)
    commit(data => { const user = data.users.find(u => u.email === email); assert(user, 'USER', 'Không tìm thấy tài khoản.'); user.passwordHash = passwordHash })
    sessionStorage.removeItem('smarttravel.reset')
  },
  saveProfile: async (userId: string, values: UserProfileInput) => commit(data => {
    const user = data.users.find(u => u.id === userId); assert(user, 'USER', 'Không tìm thấy tài khoản.', 404)
    user.name = values.name
    user.phone = values.phone ?? undefined
    user.dateOfBirth = values.dateOfBirth
    user.gender = values.gender
    user.bio = values.bio
    if (user.adminMetadata) user.adminMetadata = { ...user.adminMetadata, displayName: values.name, phoneNumber: values.phone ?? null, dateOfBirth: values.dateOfBirth ?? null, gender: values.gender ?? null, updatedAt: new Date().toISOString() }
    return user
  }),
  requestDeletion: async (userId: string, password: string) => {
    const user = readData().users.find(u => u.id === userId)
    assert(user, 'USER', 'Không tìm thấy tài khoản.', 404)
    const valid = user.passwordHash ? user.passwordHash === await hash(password) : password === DEMO_PASSWORD
    assert(valid, 'PASSWORD', 'Mật khẩu xác thực không đúng.', 401)
    return commit(data => { const record = data.users.find(u => u.id === userId); assert(record, 'USER', 'Không tìm thấy tài khoản.'); record.deletionRequestedAt = new Date().toISOString(); return record })
  },
  savePreference: async (userId: string, pref: TravelPreferenceInput) => commit(data => {
    data.preferences = data.preferences.filter(p => p.userId !== userId)
    const next = {
      userId,
      categories: pref.categoryCodes.map(code => ({ code, name: code })),
      topics: pref.topicCodes.map(code => ({ code, name: code })),
      budget: pref.budget,
      style: pref.style,
      transport: pref.transport,
      destinations: pref.destinations,
    }
    data.preferences.push(next); return next
  }),
  clearPreference: async (userId: string) => commit(data => { data.preferences = data.preferences.filter(p => p.userId !== userId) }),
  toggleFavorite: async (userId: string, id: string) => commit(data => {
    const list = data.favorites[userId] ?? []
    data.favorites[userId] = list.includes(id) ? list.filter(x => x !== id) : [...list, id]
    return data.favorites[userId]
  }),
  recommend: async (query: string, options?: { userId?: string; usePreferences?: boolean }): Promise<TravelRecommendation[]> => {
    const data = readData()
    const pref = options?.usePreferences ? data.preferences.find(p => p.userId === options.userId) : undefined
    const preferenceTerms = pref ? [...pref.categories, ...pref.topics].map(item => item.name).join(' ') : ''
    const terms = (query + ' ' + preferenceTerms).toLowerCase().split(/\s+/).filter(x => x.length > 2)
    const items = [
      ...data.destinations.map(x => ({ id: x.id, type: 'destination' as const, name: x.name, city: x.city, address: x.region || x.city, category: x.category, lat: x.lat ?? null, lng: x.lng ?? null, rating: x.rating ?? 4.6, reviewCount: x.reviewCount ?? 120, image: x.image ?? null, price: x.price, tags: x.tags, description: x.description })),
      ...data.hotels.map(x => ({ id: x.id, type: 'hotel' as const, name: x.name, city: x.city, address: x.address, category: `Khách sạn ${x.stars} sao`, lat: x.lat ?? null, lng: x.lng ?? null, rating: x.rating ?? x.stars, reviewCount: 85, image: x.image ?? null, price: data.rooms.find(r => r.hotelId === x.id)?.basePrice ?? 0, tags: x.amenities, description: x.description })),
      ...data.restaurants.map(x => ({ id: x.id, type: 'restaurant' as const, name: x.name, city: x.city, address: x.area || x.city, category: x.cuisine || 'Nhà hàng', lat: null, lng: null, rating: x.rating ?? 4.5, reviewCount: 64, image: x.image ?? null, price: x.price, tags: [x.cuisine], description: x.description })),
    ]
    return items.map(item => {
      const searchable = (item.name + ' ' + item.city + ' ' + item.tags.join(' ')).toLowerCase()
      const matches = terms.filter(t => searchable.includes(t))
      return { ...item, score: matches.length, reason: matches.length ? 'Phù hợp: ' + matches.slice(0, 3).join(', ') : 'Có trong danh mục du lịch của hệ thống' }
    }).sort((a, b) => b.score - a.score).slice(0, 12)
  },
  exploreChat: async (input: { message: string; mode?: 'search' | 'recommendation'; conversationId?: string; preferences?: string[] }): Promise<TravelChatResponse> => {
    const query = [input.message, ...(input.preferences ?? [])].join(' ')
    const pois = await mock.recommend(query)
    return { conversationId: input.conversationId ?? uid('conversation'), discoveryMode: input.mode ?? 'recommendation', intent: 'recommendation', status: 'answered', message: `Mình tìm được ${pois.length} địa điểm phù hợp trong dữ liệu demo.`, messageSource: 'template', degraded: false, result: { type: 'recommendation', pois } }
  },
  exploreRecommendations: async (input?: { query?: string; city?: string; categoryCode?: string; preferences?: string[]; excludePlaceIds?: string[] }): Promise<{ items: TravelRecommendation[]; personalized: boolean; source?: 'ai' | 'rating_fallback' }> => {
    const query = [input?.query, input?.city, ...(input?.preferences ?? [])].filter(Boolean).join(' ') || 'Địa điểm du lịch nổi bật'
    const excluded = new Set(input?.excludePlaceIds ?? [])
    const items = (await mock.recommend(query)).filter(item => !excluded.has(item.id))
    return { items, personalized: false, source: 'ai' }
  },
  recordRecommendationInteraction: async (_placeId: string, _action: 'view' | 'favorite'): Promise<{ recorded: boolean }> => ({ recorded: true }),
  calculateItineraryRoute: async (input: RoutePreviewRequest): Promise<ItineraryRoutingSummary> => {
    const profile = input.profile ?? 'driving'
    const days = input.days.map(day => {
      const ordered = [...day.stops].sort((a, b) => a.stopOrder - b.stopOrder)
      const legs = ordered.slice(1).map((stop, idx) => {
        const prev = ordered[idx]!
        const dx = (stop.longitude - prev.longitude) * 107
        const dy = (stop.latitude - prev.latitude) * 111
        const km = Math.max(0.2, Math.round(Math.hypot(dx, dy) * 100) / 100)
        const speed = profile === 'walking' ? 4.5 : profile === 'cycling' ? 14 : 30
        return { fromOrder: prev.stopOrder, toOrder: stop.stopOrder, distanceKm: km, durationMinutes: Math.max(1, Math.round((km / speed) * 60)) }
      })
      const totalDistanceKm = Math.round(legs.reduce((s, l) => s + l.distanceKm, 0) * 100) / 100
      const totalTravelMinutes = Math.round(legs.reduce((s, l) => s + l.durationMinutes, 0) * 10) / 10
      return {
        date: day.date,
        profile,
        source: 'mapbox_directions' as const,
        signature: computeDayRoutingSignature(profile, ordered),
        stopCount: ordered.length,
        totalDistanceKm,
        totalTravelMinutes,
        legs,
        returnLeg: null,
        geometry: ordered.length >= 2 ? { type: 'LineString' as const, coordinates: ordered.map(s => [s.longitude, s.latitude] as [number, number]) } : null,
        warnings: [],
      }
    })
    return {
      version: 1,
      defaultProfile: profile,
      calculatedAt: new Date().toISOString(),
      totalDistanceKm: Math.round(days.reduce((s, d) => s + (d.totalDistanceKm ?? 0), 0) * 100) / 100,
      totalTravelMinutes: Math.round(days.reduce((s, d) => s + (d.totalTravelMinutes ?? 0), 0) * 10) / 10,
      days,
    }
  },
  chat: async (input: TravelChatInput): Promise<TravelChatResponse> => {
    if (input.intent === 'recommendation') {
      const query = [input.message, ...(input.preferences ?? [])].join(' ')
      const pois = await mock.recommend(query, { usePreferences: input.usePreferences && !input.preferences })
      return { conversationId: uid('conversation'), intent: input.intent, status: 'answered', message: `Mình tìm được ${pois.length} gợi ý trong dữ liệu demo phù hợp với yêu cầu của bạn.`, messageSource: 'template', degraded: false, result: { type: 'recommendation', pois } }
    }
    const effectivePlanner: PlannerInput | undefined = input.planner ?? (input.currentDraft ? {
      city: input.currentDraft.city,
      startDate: input.currentDraft.startDate,
      endDate: input.currentDraft.endDate,
      adults: input.currentDraft.adults,
      children: input.currentDraft.children,
      budget: input.currentDraft.budget ?? 5000000,
      interests: input.currentDraft.interests ?? [],
      style: 'Cân bằng',
      note: [input.currentDraft.note, input.message].filter(Boolean).join('. '),
    } : undefined)
    assert(effectivePlanner, 'INPUT', 'Cần thông tin chuyến đi để lập lịch trình.')
    const result = await mock.plan(effectivePlanner)
    return { conversationId: input.conversationId ?? uid('conversation'), intent: input.intent, status: input.draftId ? 'preview_updated' : 'preview_created', message: `Mình đã cập nhật bản nháp ${result.trip.name}. Lịch này chưa được lưu.`, messageSource: 'template', degraded: false, result: { type: 'trip_preview', preview: { ...result, draftId: input.draftId ?? result.trip.id, draftVersion: (input.expectedVersion ?? 0) + 1 } } }
  },
  plan: async (input: PlannerInput): Promise<PlannerResult> => {
    assert(input.city.trim(), 'CITY', 'Vui lòng chọn điểm đến.')
    assert(input.startDate >= todayPlus(0), 'DATE', 'Ngày bắt đầu không được ở quá khứ.')
    assert(input.startDate <= input.endDate, 'DATE', 'Ngày kết thúc không hợp lệ.')
    assert(input.adults >= 1 && input.children >= 0 && input.budget > 0, 'INPUT', 'Kiểm tra số khách và ngân sách.')
    const days = nights(input.startDate, input.endDate) + 1
    assert(days > 0 && days <= 10, 'DATE', 'Chuyến đi hỗ trợ từ 1 đến 10 ngày.')
    const data = readData()
    const places = data.destinations.filter(d => d.city.toLowerCase().includes(input.city.toLowerCase()))
    assert(places.length, 'EMPTY', 'Chưa có dữ liệu địa điểm cho điểm đến này.')
    const guests = input.adults + input.children
    const lodgingCost = Math.max(0, days - 1) * 1200000
    const foodCost = days * guests * 250000
    let remainingActivityBudget = Math.max(0, input.budget - lodgingCost - foodCost)
    const matches = (place: typeof places[number]) => input.interests.filter(tag => place.tags.includes(tag) || place.category === tag)
    const requested = (place: typeof places[number]) => input.note.toLowerCase().includes(place.category.toLowerCase())
    const score = (place: typeof places[number]) => matches(place).length * 10 + (requested(place) ? 18 : 0) + (place.rating ?? 0) - (input.style === 'Tiết kiệm' ? place.price / 100000 : 0)
    const ranked = [...places].sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name, 'vi'))
    const tripId = uid('trip')
    const trip: Itinerary = { id: tripId, userId: '', name: 'Khám phá ' + input.city, city: input.city, startDate: input.startDate, endDate: input.endDate, adults: input.adults, children: input.children, budget: input.budget, note: input.note, source: 'demo-planner', status: 'DRAFT' }
    const stops: Stopover[] = []
    const activities: TravelActivity[] = []
    const reasons: Record<string, string> = {}
    let activityCost = 0
    const quiet = input.style === 'Nghỉ dưỡng' || /giảm|ít hoạt động|thư giãn/i.test(input.note)
    for (let d = 0; d < days; d++) {
      const dateText = addDay(input.startDate, d)
      const count = quiet ? 2 : 3
      const usedToday = new Set<string>()
      for (let j = 0; j < count; j++) {
        const startHour = j === 0 ? 9 : j === 1 ? 13 : 16
        const endHour = startHour + (j === 2 ? 1 : 2)
        const openPlaces = ranked.filter(place => !usedToday.has(place.id) && opensDuring(place.openingHours, startHour, endHour))
        const affordable = openPlaces.filter(place => place.price * guests <= Math.max(0, remainingActivityBudget))
        const choices = affordable.length ? affordable : openPlaces
        const place = choices.length ? choices[(d + j) % choices.length] : undefined
        if (!place) continue
        usedToday.add(place.id)
        const start = dateText + 'T' + String(startHour).padStart(2, '0') + ':00'
        const end = dateText + 'T' + String(endHour).padStart(2, '0') + ':00'
        const stopId = uid('stop')
        stops.push({ id: stopId, tripId, placeId: place.id, name: place.name, address: place.region + ', ' + place.city, start, end, order: stops.length + 1, note: place.description })
        activities.push({ id: uid('activity'), stopId, name: 'Tham quan ' + place.name, start, end, placeId: place.id, note: place.openingHours ? 'Giờ tham khảo: ' + place.openingHours : '', cost: place.price })
        const matched = matches(place)
        reasons[stopId] = (requested(place) ? 'Theo yêu cầu về ' + place.category : matched.length ? 'Hợp sở thích ' + matched.join(', ') : 'Có trong danh mục ' + input.city) + '; mở cửa ' + (place.openingHours ?? 'chưa có thông tin')
        activityCost += place.price * guests
        remainingActivityBudget -= place.price * guests
      }
    }
    assert(stops.length > 0, 'OPEN_HOURS', 'Không có địa điểm mở cửa trong khung giờ lịch trình.')
    const costBreakdown = { lodging: lodgingCost, food: foodCost, activities: activityCost }
    const totalCost = costBreakdown.lodging + costBreakdown.food + costBreakdown.activities
    return { trip, stops, activities, totalCost, costBreakdown, reasons, input, explanation: 'Lịch gợi ý chọn địa điểm trong danh mục theo sở thích, ngân sách, giờ mở cửa và nhịp độ đã chọn. Khoảng nghỉ giữa các hoạt động chưa tính thời gian di chuyển. Lưu trú tạm tính 1.200.000 đ/đêm và ăn uống 250.000 đ/người/ngày.' }
  },
  savePlannedTrip: async (userId: string, result: PlannerResult) => commit(data => {
    const trip = { ...result.trip, userId, status: 'SAVED' as const }
    assert(!data.trips.some(t => t.id === trip.id), 'DUPLICATE', 'Lịch trình đã được lưu.')
    data.trips.push(trip); data.stops.push(...result.stops)
    data.activities.push(...result.activities.map(activity => ({ ...activity, cost: activity.cost ?? 0 })))
    return trip
  }),
  saveItineraryPlan: async (userId: string, input: SaveItineraryPlanInput): Promise<Itinerary> => commit(data => {
    assert(input.trip.startDate <= input.trip.endDate, 'DATE', 'Ngày kết thúc phải sau ngày bắt đầu.')
    const existing = input.trip.id ? data.trips.find(t => t.id === input.trip.id) : undefined
    const tripId = existing ? existing.id : uid('trip')
    if (existing) {
      assert(existing.userId === userId, 'FORBIDDEN', 'Không có quyền sửa chuyến đi.', 403)
      const oldStopIds = new Set(data.stops.filter(s => s.tripId === tripId).map(s => s.id))
      data.activities = data.activities.filter(a => !oldStopIds.has(a.stopId))
      data.stops = data.stops.filter(s => s.tripId !== tripId)
      Object.assign(existing, { ...input.trip, id: tripId, userId, status: 'SAVED' as const, updatedAt: new Date().toISOString(), routingSummary: input.routingSummary ?? null })
    } else {
      data.trips.push({ ...input.trip, id: tripId, userId, status: 'SAVED' as const, updatedAt: new Date().toISOString(), routingSummary: input.routingSummary ?? null })
    }
    const sortedStops = [...input.stops].sort((a, b) => a.start.localeCompare(b.start))
    const stopIdMap = new Map<string, string>()
    sortedStops.forEach((stop, index) => {
      const nextStopId = uid('stop')
      stopIdMap.set(stop.id, nextStopId)
      data.stops.push({ ...stop, id: nextStopId, tripId, order: index + 1 })
    })
    input.activities.forEach(activity => {
      const mappedStopId = stopIdMap.get(activity.stopId)
      if (mappedStopId) {
        data.activities.push({ ...activity, id: uid('activity'), stopId: mappedStopId, cost: activity.cost ?? 0 })
      }
    })
    return data.trips.find(t => t.id === tripId)!
  }),
  saveTrip: async (userId: string, values: Itinerary) => commit(data => {
    assert(values.startDate <= values.endDate, 'DATE', 'Ngày kết thúc phải sau ngày bắt đầu.')
    const old = data.trips.find(t => t.id === values.id)
    if (old) {
      assert(old.userId === userId, 'FORBIDDEN', 'Không có quyền sửa chuyến đi.', 403)
      assert(data.stops.filter(s => s.tripId === old.id).every(s => s.start.slice(0, 10) >= values.startDate && s.end.slice(0, 10) <= values.endDate), 'TIME', 'Ngày mới không bao gồm mọi điểm dừng hiện có.')
      Object.assign(old, values); return old
    }
    const trip = { ...values, id: uid('trip'), userId, status: 'SAVED' as const }
    data.trips.push(trip); return trip
  }),
  deleteTrip: async (userId: string, tripId: string) => commit(data => {
    const trip = data.trips.find(t => t.id === tripId); assert(trip?.userId === userId, 'FORBIDDEN', 'Không có quyền xóa chuyến đi.', 403)
    const stopIds = data.stops.filter(s => s.tripId === tripId).map(s => s.id)
    data.activities = data.activities.filter(a => !stopIds.includes(a.stopId))
    data.stops = data.stops.filter(s => s.tripId !== tripId)
    data.trips = data.trips.filter(t => t.id !== tripId)
  }),
  saveStop: async (userId: string, stop: Stopover) => commit(data => {
    const trip = data.trips.find(t => t.id === stop.tripId); assert(trip?.userId === userId, 'FORBIDDEN', 'Không có quyền sửa điểm dừng.', 403)
    assert(stop.start < stop.end && stop.start.slice(0, 10) >= trip.startDate && stop.end.slice(0, 10) <= trip.endDate, 'TIME', 'Thời gian điểm dừng không hợp lệ.')
    assert(!data.stops.some(s => s.tripId === stop.tripId && s.id !== stop.id && overlap(s.start, s.end, stop.start, stop.end)), 'CONFLICT', 'Điểm dừng trùng thời gian.')
    assert(data.activities.filter(a => a.stopId === stop.id).every(a => a.start >= stop.start && a.end <= stop.end), 'TIME', 'Thời gian mới không bao gồm mọi hoạt động hiện có.')
    const old = data.stops.find(s => s.id === stop.id)
    if (old) Object.assign(old, stop)
    else data.stops.push({ ...stop, id: uid('stop') })
  }),
  deleteStop: async (userId: string, stopId: string, _tripId?: string) => commit(data => {
    const stop = data.stops.find(s => s.id === stopId); assert(stop, 'NOT_FOUND', 'Không tìm thấy điểm dừng.', 404)
    assert(data.trips.some(t => t.id === stop.tripId && t.userId === userId), 'FORBIDDEN', 'Không có quyền xóa.', 403)
    data.stops = data.stops.filter(s => s.id !== stopId); data.activities = data.activities.filter(a => a.stopId !== stopId)
  }),
  saveActivity: async (userId: string, activity: TravelActivity) => commit(data => {
    const stop = data.stops.find(s => s.id === activity.stopId); assert(stop, 'NOT_FOUND', 'Không tìm thấy điểm dừng.', 404)
    assert(data.trips.some(t => t.id === stop.tripId && t.userId === userId), 'FORBIDDEN', 'Không có quyền sửa.', 403)
    assert(activity.start < activity.end && activity.start >= stop.start && activity.end <= stop.end, 'TIME', 'Hoạt động phải nằm trong thời gian điểm dừng.')
    assert(!data.activities.some(a => a.stopId === stop.id && a.id !== activity.id && overlap(a.start, a.end, activity.start, activity.end)), 'CONFLICT', 'Hoạt động trùng thời gian.')
    const old = data.activities.find(a => a.id === activity.id)
    if (old) Object.assign(old, activity)
    else data.activities.push({ ...activity, id: uid('activity') })
  }),
  deleteActivity: async (userId: string, activityId: string, _stopId?: string) => commit(data => {
    const activity = data.activities.find(a => a.id === activityId)
    const stop = data.stops.find(s => s.id === activity?.stopId)
    assert(stop && data.trips.some(t => t.id === stop.tripId && t.userId === userId), 'FORBIDDEN', 'Không có quyền xóa.', 403)
    data.activities = data.activities.filter(a => a.id !== activityId)
  }),
  createBooking: async (userId: string, values: BookingInput) => commit(data => {
    assert(values.checkIn >= todayPlus(0) && nights(values.checkIn, values.checkOut) > 0, 'DATE', 'Ngày nhận/trả phòng không hợp lệ.')
    assert(values.rooms > 0 && values.adults > 0, 'GUESTS', 'Số khách và số phòng phải lớn hơn 0.')
    // In mock data one room ID represents a room category. Keep repeated IDs
    // because multiple rooms of the same category are booked as quantities.
    const selectedIds = values.roomIds?.length ? values.roomIds : Array.from({ length: values.rooms }, () => values.roomId)
    assert(selectedIds.length === values.rooms && selectedIds.length <= 10, 'ROOMS', 'Danh sách phòng không hợp lệ.')
    const rooms = selectedIds.map(id => data.rooms.find(room => room.id === id && room.hotelId === values.hotelId)).filter((room): room is RoomType => Boolean(room))
    const hotel = data.hotels.find(h => h.id === values.hotelId)
    assert(rooms.length === selectedIds.length && hotel, 'NOT_FOUND', 'Không tìm thấy phòng.', 404)
    if (values.roomGuests) {
      const allocations = values.roomGuests
      assert(allocations.length === rooms.length && allocations.every((allocation, index) => allocation.roomId === selectedIds[index]), 'GUESTS', 'Cần phân bổ khách cho từng phòng.')
      assert(allocations.reduce((sum, allocation) => sum + allocation.adultCount, 0) === values.adults && allocations.reduce((sum, allocation) => sum + allocation.childAges.length, 0) === values.children, 'GUESTS', 'Tổng khách chưa khớp với phân bổ theo phòng.')
      assert(rooms.every((room, index) => {
        const allocation = allocations[index]
        const limits = roomGuestLimits(room, [])
        return allocation && allocation.adultCount <= limits.maxAdults && allocation.childAges.length <= limits.maxChildren
          && allocation.childAges.every(age => age < limits.adultAgeFrom)
      }), 'CAPACITY', 'Số người lớn, số trẻ em hoặc tuổi trẻ em không hợp lệ.')
    } else {
      const limits = rooms.map(room => roomGuestLimits(room, []))
      assert(values.adults <= limits.reduce((sum, room) => sum + room.maxAdults, 0)
        && values.children <= limits.reduce((sum, room) => sum + room.maxChildren, 0),
      'CAPACITY', 'Số người lớn hoặc số trẻ em vượt giới hạn của các phòng đã chọn.')
    }
    const existing = data.bookings.find(b => b.userId === userId && activeHold(b) && b.checkIn === values.checkIn && b.checkOut === values.checkOut && [...(b.roomIds ?? [b.roomId])].sort().join('|') === [...selectedIds].sort().join('|'))
    if (existing) return existing
    const dates = stayDays(values.checkIn, values.checkOut)
    assert(rooms.every(room => dates.every(date => inventoryView(data, room.id, date).available >= 1)), 'SOLD_OUT', 'Không còn đủ phòng cho toàn bộ kỳ lưu trú.', 409)
    const nightlyPrices = dates.map(date => rooms.reduce((sum, room) => sum + (data.inventory.find(i => i.roomId === room.id && i.date === date)?.price ?? room.basePrice), 0))
    const total = nightlyPrices.reduce((sum, price) => sum + price, 0)
    const booking: Booking = { ...values, roomId: selectedIds[0] ?? values.roomId, roomIds: selectedIds, rooms: selectedIds.length, id: uid('BK'), userId, total, nightlyPrices, status: 'PENDING_PAYMENT', holdExpiresAt: new Date(Date.now() + 15 * 60000).toISOString(), createdAt: new Date().toISOString(), policySnapshot: hotel.cancellationPolicy, policyTermsSnapshot: { ...hotel.cancellationTerms } }
    data.bookings.push(booking)
    data.payments.push({ id: uid('PAY'), bookingId: booking.id, status: 'PENDING', amount: total, createdAt: booking.createdAt })
    return booking
  }),
  payBooking: async (userId: string, bookingId: string, outcome: 'success' | 'failure' | 'expire') => commit(data => {
    const booking = data.bookings.find(b => b.id === bookingId && b.userId === userId)
    assert(booking, 'NOT_FOUND', 'Không tìm thấy booking.', 404)
    assert(booking.status === 'PENDING_PAYMENT' && activeHold(booking), 'EXPIRED', 'Thời gian giữ phòng đã hết.', 409)
    const payment: Payment = { id: uid('PAY'), bookingId, status: 'PROCESSING', amount: booking.total, createdAt: new Date().toISOString() }
    data.payments.push(payment)
    if (outcome === 'success') { payment.status = 'PAID'; booking.status = 'CONFIRMED'; payment.reference = uid('MOCK') }
    else if (outcome === 'failure') payment.status = 'FAILED'
    else { payment.status = 'EXPIRED'; booking.status = 'EXPIRED' }
    return booking
  }),
  previewBookingCancellation: async (userId: string, bookingId: string) =>
    mockCancellationPreview(readData().bookings.find(b => b.id === bookingId && b.userId === userId)),
  cancelBooking: async (userId: string, bookingId: string, previewVersion?: string) => commit(data => {
    const booking = data.bookings.find(b => b.id === bookingId && b.userId === userId)
    assert(booking, 'BOOKING_ACTION_NOT_ALLOWED', 'Đơn đặt phòng hiện không thể hủy.', 409)
    const preview = mockCancellationPreview(booking)
    assert(previewVersion === undefined || previewVersion === preview.version, 'BOOKING_CANCELLATION_PREVIEW_CHANGED', 'Thông tin hủy vừa thay đổi.', 409)
    booking.status = 'CANCELLED'; booking.cancelledAt = new Date().toISOString(); booking.cancellationFee = preview.feeAmount
    if (preview.refundAmount > 0) {
      const refund = { id: uid('REF'), bookingId, status: 'PENDING' as const, amount: preview.refundAmount, createdAt: new Date().toISOString() }
      data.refunds.push(refund); booking.refundId = refund.id
    }
    return booking
  }),
  resolveRefund: async (bookingId: string, outcome: 'PROCESSING' | 'REFUNDED' | 'FAILED') => commit(data => {
    const refund = data.refunds.find(r => r.bookingId === bookingId)
    assert(refund && (refund.status === 'PENDING' && outcome === 'PROCESSING' || refund.status === 'PROCESSING' && (outcome === 'REFUNDED' || outcome === 'FAILED')), 'STATUS', 'Không thể chuyển trạng thái hoàn tiền.', 409)
    refund.status = outcome; return refund
  }),
  addReview: async (userId: string, bookingId: string, stars: number, content: string) => commit(data => {
    const booking = data.bookings.find(b => b.id === bookingId && b.userId === userId)
    assert(booking?.status === 'COMPLETED', 'STATUS', 'Chỉ booking đã hoàn tất mới được đánh giá.', 409)
    assert(!data.reviews.some(r => r.bookingId === bookingId), 'DUPLICATE', 'Booking này đã được đánh giá.', 409)
    assert(stars >= 1 && stars <= 5 && content.trim().length >= 10, 'REVIEW', 'Chọn 1–5 sao và nhập ít nhất 10 ký tự.')
    const review = { id: uid('REV'), bookingId, hotelId: booking.hotelId, userId, stars, content, status: 'VISIBLE' as const, createdAt: new Date().toISOString() }
    data.reviews.push(review); return review
  }),
  saveRoom: async (userId: string, room: RoomType) => commit(data => {
    const partner = data.partners.find(p => p.userId === userId)
    assert(partner?.hotelIds.includes(room.hotelId), 'FORBIDDEN', 'Không có quyền quản lý khách sạn.', 403)
    assert(room.name.trim() && room.capacity > 0 && room.basePrice > 0, 'VALIDATION', 'Tên, sức chứa và giá phòng không hợp lệ.')
    const old = data.rooms.find(r => r.id === room.id)
    if (old) Object.assign(old, room)
    else data.rooms.push({ ...room, id: uid('room') })
  }),
  saveInventory: async (userId: string, roomId: string, rows: { date: string; offered: number; price: number; revision: number }[]) => commit(data => {
    const room = data.rooms.find(r => r.id === roomId)
    const partner = data.partners.find(p => p.userId === userId)
    assert(room && partner?.hotelIds.includes(room.hotelId), 'FORBIDDEN', 'Không có quyền sửa lịch phòng.', 403)
    for (const row of rows) {
      const current = data.inventory.find(i => i.roomId === roomId && i.date === row.date)
      assert((current?.revision ?? 0) === row.revision, 'CONFLICT', 'Lịch phòng đã thay đổi. Vui lòng tải lại.', 409)
      assert(Number.isInteger(row.offered) && row.offered >= 0 && row.price > 0, 'VALIDATION', 'Số phòng hoặc giá không hợp lệ.')
      assert(row.offered >= soldOn(data, roomId, row.date) + heldOn(data, roomId, row.date), 'CAPACITY', 'Số phòng bán thấp hơn số đã đặt và đang giữ.', 409)
    }
    for (const row of rows) {
      const current = data.inventory.find(i => i.roomId === roomId && i.date === row.date)
      if (current) Object.assign(current, { offered: row.offered, price: row.price, revision: current.revision + 1 })
      else data.inventory.push({ roomId, ...row, revision: 1 })
    }
  }),
  verifyPartner: async (id: string, status: 'VERIFIED' | 'REJECTED' | 'NEEDS_INFO', note: string, revision: number) => commit(data => {
    const partner = data.partners.find(p => p.id === id); assert(partner, 'NOT_FOUND', 'Không tìm thấy đối tác.', 404)
    assert(partner.revision === revision, 'CONFLICT', 'Hồ sơ đã thay đổi. Vui lòng tải lại.', 409)
    assert(status === 'VERIFIED' || note.trim(), 'NOTE', 'Vui lòng nhập lý do hoặc nội dung yêu cầu bổ sung.')
    partner.status = status; partner.note = note; partner.revision++
  }),
  saveCategory: async (id: string | undefined, name: string, description: string, active: boolean) => commit(data => {
    assert(name.trim(), 'NAME', 'Tên danh mục không được để trống.')
    const old = data.categories.find(c => c.id === id)
    if (old) Object.assign(old, { name, description, active })
    else data.categories.push({ id: uid('cat'), name, description, active })
  }),
  toggleService: async (id: string) => commit(data => {
    const service = data.services.find(s => s.id === id); assert(service, 'NOT_FOUND', 'Không tìm thấy dịch vụ.', 404)
    service.active = !service.active
  }),
  moderateReview: async (id: string, status: 'VISIBLE' | 'HIDDEN', reason: string) => commit(data => {
    const review = data.reviews.find(r => r.id === id); assert(review, 'NOT_FOUND', 'Không tìm thấy đánh giá.', 404)
    assert(status === 'VISIBLE' || reason.trim(), 'REASON', 'Cần nhập lý do ẩn đánh giá.')
    review.status = status; review.moderationReason = reason
  }),
  transitionSettlement: async (id: string, next: 'APPROVED' | 'PROCESSING' | 'PAID' | 'FAILED', revision: number) => commit(data => {
    const settlement = data.settlements.find(s => s.id === id); assert(settlement, 'NOT_FOUND', 'Không tìm thấy khoản đối soát.', 404)
    assert(settlement.revision === revision, 'CONFLICT', 'Dữ liệu đối soát đã thay đổi.', 409)
    const allowed = { DRAFT: ['APPROVED'], APPROVED: ['PROCESSING'], PROCESSING: ['PAID', 'FAILED'], FAILED: ['APPROVED'], PAID: [] } as const
    assert((allowed[settlement.status] as readonly string[]).includes(next), 'STATUS', 'Không thể chuyển trạng thái đối soát.', 409)
    if (next === 'APPROVED') {
      assert(settlement.bookingIds.every(bookingId => {
        const booking = data.bookings.find(b => b.id === bookingId)
        return booking?.status === 'COMPLETED' && data.payments.some(p => p.bookingId === bookingId && p.status === 'PAID') && !data.settlements.some(s => s.id !== settlement.id && s.bookingIds.includes(bookingId) && ['APPROVED', 'PROCESSING', 'PAID'].includes(s.status))
      }), 'ELIGIBILITY', 'Có booking chưa đủ điều kiện hoặc đã thuộc khoản chi trả khác.', 409)
    }
    settlement.status = next; settlement.revision++
    if (next === 'PAID') settlement.transferReference = uid('MOCK-TRF')
    return settlement
  }),
  reset: async () => { const { resetData } = await import('./store'); resetData() },
}

export type MockRepository = typeof mock
export const snapshot = readData
