import { parseISO } from 'date-fns'
import { localizedErrorMessage } from './error-messages'
import { DomainError } from './errors'

const MILLISECONDS_PER_DAY = 86_400_000

const vndCurrencyFormatter = new Intl.NumberFormat('vi-VN', {
  style: 'currency',
  currency: 'VND',
  maximumFractionDigits: 0,
})

const vietnamDayFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Ho_Chi_Minh',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

const vietnamTimeFormatter = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

const localDateTimePattern = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?)?$/

const statusLabelsByCode: Record<string, string> = {
  PENDING_PAYMENT: 'Chờ thanh toán',
  CONFIRMED: 'Đã xác nhận',
  COMPLETED: 'Hoàn tất',
  CANCELLED: 'Đã hủy',
  EXPIRED: 'Hết hạn',
  PENDING: 'Chờ xử lý',
  PROCESSING: 'Đang xử lý',
  PAID: 'Đã thanh toán',
  FAILED: 'Thất bại',
  REFUNDED: 'Đã hoàn tiền',
  DRAFT: 'Bản nháp',
  PENDING_APPROVAL: 'Chờ duyệt',
  APPROVED: 'Đã duyệt',
  VERIFIED: 'Đã xác minh',
  REJECTED: 'Bị từ chối',
  NEEDS_INFO: 'Cần bổ sung',
  SUSPENDED: 'Tạm đình chỉ',
  ACTIVE: 'Hoạt động',
  INACTIVE: 'Không hoạt động',
  DEACTIVATED: 'Đã vô hiệu hóa',
  VISIBLE: 'Hiển thị',
  HIDDEN: 'Đã ẩn',
  SAVED: 'Đã lưu',
  AVAILABLE: 'Đang kinh doanh',
  MAINTENANCE: 'Đang bảo trì',
  OUT_OF_SERVICE: 'Ngừng khai thác',
  PAYMENT_PENDING: 'Chờ thanh toán',
  SETTLED: 'Đã đối soát',
  NONE: 'Chưa phát sinh',
  SUBMITTED: 'Đã gửi xét duyệt',
  REACTIVATED: 'Đã kích hoạt lại',
}

export const formatVnd = (amount: number): string => vndCurrencyFormatter.format(amount)

export const formatDateVn = (value: string): string => {
  const localMatch = localDateTimePattern.exec(value)
  if (localMatch) return `${localMatch[3]}/${localMatch[2]}/${localMatch[1]}`
  const parsedDate = parseISO(value)
  return Number.isFinite(parsedDate.getTime()) ? vietnamDayFormatter.format(parsedDate) : '—'
}

export const formatDateTimeVn = (value: string): string => {
  const localMatch = localDateTimePattern.exec(value)
  if (localMatch) {
    return localMatch[4] ? `${formatDateVn(value)} ${localMatch[4]}` : formatDateVn(value)
  }
  const parsedDate = parseISO(value)
  return Number.isFinite(parsedDate.getTime())
    ? `${vietnamDayFormatter.format(parsedDate)} ${vietnamTimeFormatter.format(parsedDate)}`
    : '—'
}

export const addDaysToIsoDate = (startIsoDate: string, offsetDays: number): string => {
  const utcDate = new Date(`${startIsoDate}T00:00:00Z`)
  utcDate.setUTCDate(utcDate.getUTCDate() + offsetDays)
  return utcDate.toISOString().slice(0, 10)
}

export const getDateAfterDays = (offsetDays: number): string => {
  const parts = vietnamDayFormatter.formatToParts(new Date())
  const readPart = (partType: Intl.DateTimeFormatPartTypes) =>
    parts.find(part => part.type === partType)?.value ?? ''
  return addDaysToIsoDate(`${readPart('year')}-${readPart('month')}-${readPart('day')}`, offsetDays)
}

export const countNights = (checkInIsoDate: string, checkOutIsoDate: string): number =>
  Math.round(
    (Date.parse(`${checkOutIsoDate}T00:00:00Z`) - Date.parse(`${checkInIsoDate}T00:00:00Z`))
      / MILLISECONDS_PER_DAY,
  )

export const listStayDates = (checkInIsoDate: string, checkOutIsoDate: string): string[] =>
  Array.from(
    { length: Math.max(0, countNights(checkInIsoDate, checkOutIsoDate)) },
    (_unused, dayIndex) => addDaysToIsoDate(checkInIsoDate, dayIndex),
  )

export const createShortId = (prefix: string): string => `${prefix}-${crypto.randomUUID().slice(0, 8)}`

export const doDateRangesOverlap = (
  firstStart: string,
  firstEnd: string,
  secondStart: string,
  secondEnd: string,
): boolean => firstStart < secondEnd && secondStart < firstEnd

export const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value))

export const formatStatusLabel = (status: string): string =>
  statusLabelsByCode[status] ?? 'Chưa xác định'

export const getErrorMessage = (error: unknown): string =>
  localizedErrorMessage(
    error instanceof Error ? error.message : undefined,
    error instanceof DomainError ? error.code : undefined,
    error instanceof DomainError ? error.status : undefined,
  )

// Backward-compatible aliases kept to avoid churning existing imports across the codebase.
export const currency = formatVnd
export const day = formatDateVn
export const dateTime = formatDateTimeVn
export const addDay = addDaysToIsoDate
export const todayPlus = getDateAfterDays
export const nights = countNights
export const stayDays = listStayDates
export const uid = createShortId
export const overlap = doDateRangesOverlap
export const formatStatus = formatStatusLabel
export const errorMessage = getErrorMessage
