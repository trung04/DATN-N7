import { isValid, parseISO } from 'date-fns'
import { normalizeHotelSearch } from '@/lib/hotel-search'
import type { SettlementBatch, SettlementStatus } from '@/types/domain'

export const settlementStatuses: SettlementStatus[] = ['DRAFT', 'APPROVED', 'PROCESSING', 'PAID', 'FAILED']
export const simulatedSettlement = 'LEGACY_SIMULATED'

function readDate(value: string | null) {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) && isValid(parseISO(value)) ? value : ''
}

export function readSettlementFilters(params: URLSearchParams) {
  const status = params.get('status') ?? ''
  return {
    q: params.get('q') ?? '',
    from: readDate(params.get('from')),
    to: readDate(params.get('to')),
    status: status === simulatedSettlement || settlementStatuses.some(value => value === status) ? status : '',
  }
}

export function filterSettlementBatches(batches: SettlementBatch[], filters: ReturnType<typeof readSettlementFilters>) {
  const words = normalizeHotelSearch(filters.q).split(' ').filter(Boolean)
  return batches.filter(batch => {
    const status = batch.transferMode === simulatedSettlement ? simulatedSettlement : batch.status
    const hotelName = normalizeHotelSearch(batch.hotelNameSnapshot)
    return words.every(word => hotelName.includes(word))
      && (!filters.status || filters.status === status)
      && (!filters.from || batch.periodEnd >= filters.from)
      && (!filters.to || batch.periodStart <= filters.to)
  })
}
