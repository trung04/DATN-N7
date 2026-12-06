import { useDeferredValue, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { ErrorState, FormField, LoadingState } from '@/components/common'
import { api } from '@/services/api/client'
import { queryKeys } from '@/services/query-keys'
import type { PartnerHotelQuery } from '@/types/domain'

interface Props {
  selected: Record<string, string>
  onChange: (hotelId: string, hotelName: string, checked: boolean) => void
  onClear: () => void
}

export function SettlementHotelPicker({ selected, onChange, onClear }: Props) {
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const term = useDeferredValue(search.trim())
  const query: PartnerHotelQuery = { page: term === search.trim() ? page : 1, limit: 10, search: term || undefined, sortBy: 'name', sortOrder: 'ASC' }
  const hotels = useQuery({ queryKey: queryKeys.admin.hotels(query), queryFn: () => api.adminHotels(query) })
  const selectedEntries = Object.entries(selected)
  const total = hotels.data?.meta.total ?? 0

  return <section aria-label="Chọn khách sạn" className="min-w-0 rounded-xl border border-slate-200 p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">{selectedEntries.length} khách sạn đã chọn</h3>
      {selectedEntries.length > 0 && <Button type="button" size="sm" variant="ghost" onClick={onClear}>Bỏ chọn tất cả</Button>}
    </div>
    <FormField label="Tìm khách sạn"><input type="search" value={search} maxLength={120} onChange={event => {
      setSearch(event.target.value); setPage(1)
    }} /></FormField>
    {selectedEntries.length > 0 && <details className="mt-2 text-sm">
      <summary className="cursor-pointer text-brand-navy">Xem các khách sạn đã chọn</summary>
      <ul className="mt-2 max-h-36 space-y-1 overflow-y-auto">
        {selectedEntries.map(([id, name]) => <li key={id}><button type="button" className="text-left underline" onClick={() => onChange(id, name, false)} aria-label={`Bỏ chọn ${name}`}>{name} ×</button></li>)}
      </ul>
    </details>}
    <div className="mt-3">
      {hotels.isPending && <LoadingState label="Đang tải khách sạn…" />}
      {hotels.isError && <ErrorState message="Không tải được danh sách khách sạn." retry={() => { void hotels.refetch() }} />}
      {hotels.data?.data.length === 0 && <p className="text-sm text-slate-600">Không tìm thấy khách sạn.</p>}
      {hotels.data?.data.map(hotel => <label key={hotel.id} className="flex items-center gap-3 border-b border-slate-100 py-2 text-sm">
        <input type="checkbox" className="!h-4 !w-4 !min-h-0 accent-brand-navy" checked={Boolean(selected[hotel.id])}
          onChange={event => onChange(hotel.id, hotel.name, event.target.checked)} />
        {hotel.name}
      </label>)}
    </div>
    {total > query.limit && <div className="mt-3 flex items-center justify-between gap-2 text-sm">
      <Button type="button" size="sm" variant="secondary" disabled={query.page <= 1} onClick={() => setPage(query.page - 1)}>Trước</Button>
      <span>Trang {query.page}/{Math.ceil(total / query.limit)}</span>
      <Button type="button" size="sm" variant="secondary" disabled={query.page * query.limit >= total} onClick={() => setPage(query.page + 1)}>Sau</Button>
    </div>}
  </section>
}
