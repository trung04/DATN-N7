import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { Card, Feedback } from '@/components/common'
import { Button } from '@/components/ui/button'
import { DateField } from '@/components/ui/date-input'
import { errorMessage } from '@/lib/utils'
import { api } from '@/services/api/client'
import { queryKeys } from '@/services/query-keys'
import type { SettlementCreationResult, SettlementPreviewRow } from '@/types/domain'
import { settlementMoney } from '../../bookings/settlement-format'
import { SettlementHotelPicker } from './settlement-hotel-picker'
import { SettlementPreviewDetails } from './settlement-preview-details'

export function SettlementBatchForm() {
  const queryClient = useQueryClient()
  const [scope, setScope] = useState<'SELECTED' | 'ALL'>('SELECTED')
  const [selected, setSelected] = useState<Record<string, string>>({})
  const [periodStart, setPeriodStart] = useState('')
  const [periodEnd, setPeriodEnd] = useState('')
  const [preview, setPreview] = useState<SettlementPreviewRow[] | null>(null)
  const [results, setResults] = useState<SettlementCreationResult[] | null>(null)
  const [pending, setPending] = useState<'preview' | 'create' | null>(null)
  const [error, setError] = useState('')
  const hotelIds = Object.keys(selected)
  const ready = preview?.filter(row => row.status === 'READY') ?? []
  const countsByCurrency = new Map<string, number>()
  for (const row of ready) countsByCurrency.set(row.currency, (countsByCurrency.get(row.currency) ?? 0) + row.netAmount)
  const resultsByHotel = new Map(results?.map(row => [row.hotelId, row]))
  const created = results?.filter(row => row.status === 'CREATED').length ?? 0
  const canPreview = Boolean(periodStart && periodEnd && periodStart <= periodEnd && (scope === 'ALL' || hotelIds.length))

  function resetPreview() {
    setPreview(null)
    setResults(null)
    setError('')
  }

  function toggleHotel(id: string, name: string, checked: boolean) {
    setSelected(previous => {
      const next = { ...previous }
      if (checked) next[id] = name
      else delete next[id]
      return next
    })
    resetPreview()
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || !canPreview) return
    const intent = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value')
    const period = { periodStart, periodEnd }
    setError('')
    if (intent === 'create') {
      if (!ready.length || results) return
      setPending('create')
      try {
        setResults(await api.createSettlementBatches({ ...period, hotels: ready.map(({ hotelId, version }) => ({ hotelId, version })) }))
        await queryClient.invalidateQueries({ queryKey: queryKeys.settlementBatches })
      } catch (cause) { setError(errorMessage(cause)) } finally { setPending(null) }
      return
    }
    setPreview(null)
    setResults(null)
    setPending('preview')
    try {
      setPreview(await api.previewSettlementBatches(scope === 'ALL' ? { ...period, scope } : { ...period, scope, hotelIds }))
    } catch (cause) { setError(errorMessage(cause)) } finally { setPending(null) }
  }

  return <Card className="management-filters">
    <p className="mt-1 text-sm text-slate-600">Lấy theo ngày trả phòng trong kỳ. Đơn phải đến giờ trả phòng, đã hoàn tất, đã thanh toán và chưa phát sinh hoàn tiền. Mỗi đơn chỉ thuộc một kỳ.</p>
    <form onSubmit={submit} className="mt-4">
      <fieldset disabled={Boolean(pending)} className="min-w-0 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_2fr]">
          <DateField label="Từ ngày" required value={periodStart} onChange={value => { setPeriodStart(value); resetPreview() }} />
          <DateField label="Đến ngày" required min={periodStart || undefined} value={periodEnd} onChange={value => { setPeriodEnd(value); resetPreview() }} />
          <fieldset className="min-w-0 sm:col-span-2 xl:col-span-1">
            <legend className="text-sm font-medium text-slate-700">Phạm vi</legend>
            <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2 text-sm">
              <label className="flex items-center gap-2"><input type="radio" name="settlement-scope" className="!h-4 !w-4 !min-h-0 accent-brand-navy" checked={scope === 'SELECTED'} onChange={() => { setScope('SELECTED'); resetPreview() }} />Khách sạn được chọn</label>
              <label className="flex items-center gap-2"><input type="radio" name="settlement-scope" className="!h-4 !w-4 !min-h-0 accent-brand-navy" checked={scope === 'ALL'} onChange={() => { setScope('ALL'); resetPreview() }} />Tất cả có đơn đủ điều kiện</label>
            </div>
          </fieldset>
        </div>
        <div className={scope === 'SELECTED' ? 'grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,3fr)]' : ''}>
          {scope === 'SELECTED' && <SettlementHotelPicker selected={selected} onChange={toggleHotel} onClear={() => { setSelected({}); resetPreview() }} />}
          <section aria-label="Xem trước bảng kê" aria-busy={pending === 'preview'} className="min-w-0 rounded-xl border border-slate-200">
            <div className="px-4 py-3">
              <h3 className="font-semibold">{results ? 'Kết quả tạo bảng kê' : 'Xem trước bảng kê'}</h3>
              <p className="mt-1 text-sm text-slate-600" role="status">
                {results ? `Đã tạo ${created} bảng kê · ${(preview?.length ?? 0) - created} chưa tạo trong lượt này`
                  : preview ? `${ready.length} đủ điều kiện · ${preview.length - ready.length} bỏ qua`
                    : pending === 'preview' ? 'Đang kiểm tra đơn trong kỳ…' : 'Chọn kỳ và phạm vi để xem số liệu theo từng khách sạn.'}
              </p>
            </div>
            {preview?.length === 0 && <p className="border-t border-slate-100 px-4 py-3 text-sm text-slate-600">Không có khách sạn có đơn đủ điều kiện trong kỳ.</p>}
            {Boolean(preview?.length) && <div className="table-scroll max-h-96"><table>
              <thead><tr><th>Khách sạn</th><th>Số đơn</th><th>Đã thu</th><th>Hoa hồng</th><th>Thực trả</th><th>Kết quả</th>{!results && <th>Thao tác</th>}</tr></thead>
              <tbody>{preview?.map(row => {
                const hotelName = row.hotelName || selected[row.hotelId] || row.hotelId
                return <tr key={row.hotelId}>
                  <td className="font-medium">{hotelName}</td>
                  <td>{row.status === 'READY' ? row.bookingCount : '—'}</td>
                  <td className="whitespace-nowrap">{row.status === 'READY' ? settlementMoney(row.grossAmount, row.currency) : '—'}</td>
                  <td className="whitespace-nowrap">{row.status === 'READY' ? settlementMoney(row.commissionAmount, row.currency) : '—'}</td>
                  <td className="whitespace-nowrap font-semibold">{row.status === 'READY' ? settlementMoney(row.netAmount, row.currency) : '—'}</td>
                  <td><RowStatus row={resultsByHotel.get(row.hotelId) ?? row} /></td>
                  {!results && <td className="whitespace-nowrap">{row.status === 'READY' &&
                    <SettlementPreviewDetails row={row} hotelName={hotelName} period={{ periodStart, periodEnd }} />
                  }</td>}
                </tr>
              })}</tbody>
            </table></div>}
          </section>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-4">
          <div className="text-sm text-slate-600">
            {!results && countsByCurrency.size > 0 && <p>Tổng thực trả dự kiến{' '}
              <strong className="text-base text-brand-navy">{[...countsByCurrency].map(([currency, total]) => settlementMoney(total, currency)).join(' + ')}</strong>
            </p>}
            <p>Bảng kê được tạo ở trạng thái Bản nháp.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" value="preview" variant={ready.length && !results ? 'secondary' : 'default'} disabled={!canPreview || Boolean(pending)}>
              {pending === 'preview' ? 'Đang xem trước…' : preview ? 'Xem trước lại' : 'Xem trước'}
            </Button>
            {ready.length > 0 && !results && <Button type="submit" value="create" disabled={Boolean(pending)}>
              {pending === 'create' ? 'Đang tạo…' : `Tạo ${ready.length} bảng kê`}
            </Button>}
            {results && <Button asChild variant="secondary"><Link to="/admin/settlements">Quay lại danh sách</Link></Button>}
          </div>
        </div>
      </fieldset>
      <Feedback message={error} kind="error" />
    </form>
  </Card>
}

function RowStatus({ row }: { row: SettlementCreationResult | SettlementPreviewRow }) {
  switch (row.status) {
    case 'READY': return <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-800">Đủ điều kiện</span>
    case 'CREATED':
    case 'EXISTS': return <Link className="font-medium text-brand-navy underline" to={`/admin/settlements/${row.batchId}`}>
      {row.status === 'CREATED' ? 'Đã tạo bản nháp' : 'Đã có bảng kê'}
    </Link>
    default: return <span className={row.status === 'FAILED' ? 'text-red-700' : 'text-amber-800'}>{row.reason}</span>
  }
}
