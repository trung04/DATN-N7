import type { Hotel } from '@/types/domain'

export const HOTELS_PER_PAGE = 12
export const MAX_SEARCH_CHILDREN = 10

export type HotelPageToken = number | 'ellipsis-left' | 'ellipsis-right'

export function hotelPageTokens(currentPage: number, totalPages: number): HotelPageToken[] {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, index) => index + 1)
  if (currentPage <= 4) return [1, 2, 3, 4, 5, 'ellipsis-right', totalPages]
  if (currentPage >= totalPages - 3) {
    return [1, 'ellipsis-left', totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages]
  }
  return [1, 'ellipsis-left', currentPage - 1, currentPage, currentPage + 1, 'ellipsis-right', totalPages]
}

export function hotelDisplayName(hotel: Hotel): string {
  return hotel.name.replace(/^DEMO\s*[-–:]\s*/i, '')
}

export function hotelLocation(hotel: Hotel): string {
  return hotel.area && hotel.area !== hotel.city ? hotel.area + ', ' + hotel.city : hotel.city
}
