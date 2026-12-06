import { useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { FormField, PageHeader } from '@/components/common'
import { ManagementSearch, SearchButton } from '@/components/management-search'
import { DataTable, type DataTableColumn } from '@/components/shared/data-table'
import { Button } from '@/components/ui/button'
import { DateField } from '@/components/ui/date-input'
import { pageItems } from '@/lib/pagination'
import { usePagination } from '@/lib/use-pagination'
import { useSearchFilters } from '@/lib/use-search-filters'
import { day, errorMessage } from '@/lib/utils'
import { api } from '@/services/api/client'
import { queryKeys } from '@/services/query-keys'
import type { SettlementBatch } from '@/types/domain'
import { SettlementBadge } from '../../bookings/settlement-display'
import { settlementMoney, settlementStatusLabel } from '../../bookings/settlement-format'

import { filterSettlementBatches, readSettlementFilters, settlementStatuses, simulatedSettlement } from '../settlements/settlement-list-filters'

export function AdminSettlementsPage() {
  const [params, setParams] = useSearchParams()
  const applied = readSettlementFilters(params)
  const { filters, changeFilters, applyFilters, resetFilters } = useSearchFilters(params, setParams, applied)
  const batches = useQuery({ queryKey: queryKeys.settlementBatches, queryFn: () => api.settlementBatches() })
  const filtered = batches.data && filterSettlementBatches(batches.data, applied)
  const pagination = usePagination(filtered?.length)
  const activeFilters = Object.values(applied).some(Boolean)
  const search = params.toString()

  function clearFilters() {
    resetFilters()
    const next = new URLSearchParams(params)
    for (const key of [...Object.keys(applied), 'page']) next.delete(key)
    if (next.toString() !== search) setParams(next)
  }

  const columns: DataTableColumn<SettlementBatch>[] = [
    { key: 'hotel', header: 'Khách sạn', cellClassName: 'font-medium', render: row => row.hotelNameSnapshot },
    { key: 'period', header: 'Kỳ', cellClassName: 'whitespace-nowrap', render: row => `${day(row.periodStart)} – ${day(row.periodEnd)}` },
    { key: 'bookings', header: 'Đơn đặt phòng', render: row => row.bookingCount },
    { key: 'gross', header: 'Tổng đã thu', cellClassName: 'whitespace-nowrap', render: row => settlementMoney(row.grossAmount, row.currency) },
    { key: 'commission', header: 'Hoa hồng', cellClassName: 'whitespace-nowrap', render: row => settlementMoney(row.commissionAmount, row.currency) },
    { key: 'net', header: 'Thực trả', cellClassName: 'whitespace-nowrap font-semibold', render: row => settlementMoney(row.netAmount, row.currency) },
    { key: 'status', header: 'Trạng thái', render: row => <SettlementBadge batch={row} /> },
    { key: 'detail', header: 'Thao tác', render: row => <Link className="font-semibold text-brand-navy hover:underline"
      to={{ pathname: `/admin/settlements/${row.id}`, search }}>Chi tiết</Link> },
  ]

  return <div className="management-list">
    <PageHeader title="Đối soát và chi trả" description="Theo dõi bảng kê, số tiền thực trả và trạng thái chi trả cho khách sạn."
      actions={<Button asChild><Link to="/admin/settlements/new"><Plus size={17} aria-hidden="true" />Tạo kỳ đối soát</Link></Button>} />
    <form aria-label="Tìm kiếm bảng kê" className="management-filters grid items-end gap-3 rounded-xl border border-slate-200 bg-white sm:grid-cols-2 xl:grid-cols-[minmax(10rem,1.5fr)_1fr_1fr_1fr_auto]" onSubmit={applyFilters}>
      <FormField label="Tên khách sạn"><ManagementSearch value={filters.q} onChange={event => changeFilters({ q: event.target.value })} placeholder="Tìm theo tên khách sạn" /></FormField>
      <DateField label="Kỳ từ ngày" value={filters.from} onChange={from => changeFilters({ from })} />
      <DateField label="Kỳ đến ngày" value={filters.to} min={filters.from || undefined} onChange={to => changeFilters({ to })} />
      <FormField label="Trạng thái"><select value={filters.status} onChange={event => changeFilters({ status: event.target.value })}>
        <option value="">Tất cả trạng thái</option>
        {settlementStatuses.map(status => <option key={status} value={status}>{settlementStatusLabel(status, false)}</option>)}
        <option value={simulatedSettlement}>{settlementStatusLabel('PAID', true)}</option>
      </select></FormField>
      <div className="flex flex-wrap items-center gap-2">
        <SearchButton />
        <Button type="button" size="sm" variant="secondary" disabled={!activeFilters && !Object.values(filters).some(Boolean)} onClick={clearFilters}>Xóa bộ lọc</Button>
      </div>
    </form>
    <section aria-labelledby="settlement-list-title" className="space-y-3">
      <h2 id="settlement-list-title" className="font-semibold text-slate-900">Bảng kê đã tạo</h2>
      <DataTable columns={columns} rows={pageItems(filtered ?? [], pagination.page, pagination.size)} rowKey={row => row.id}
        loading={batches.isPending} error={batches.isError ? errorMessage(batches.error) : undefined}
        onRetry={() => { void batches.refetch() }} emptyTitle={activeFilters ? 'Không tìm thấy bảng kê phù hợp' : 'Chưa có kỳ đối soát'}
        pagination={{ page: pagination.page, size: pagination.size, total: filtered?.length ?? 0, onPageChange: pagination.setPage, onSizeChange: pagination.setSize, label: 'Phân trang bảng kê' }} />
    </section>
  </div>
}
