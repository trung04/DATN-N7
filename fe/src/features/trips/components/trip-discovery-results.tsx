import { useState } from 'react'
import { ChevronLeft, ChevronRight, Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { ExplorePoiCard } from '@/features/ai-assistant/explore-poi-card'
import type { ExplorePoiItem, ExploreResultTurn } from '@/features/ai-assistant/types'
import { recommendationToPoi } from '@/features/public/explore/explore-mappers'

interface Props {
  turns: ExploreResultTurn[]
  activeId: string | null
  selectedId: string | null
  dayCount: number
  busy: boolean
  existingIds: string[]
  onOpen: (id: string) => void
  onSelect: (id: string) => void
  onAdd: (item: ExplorePoiItem, day: number) => Promise<void>
  onClose: () => void
}

export function TripDiscoveryResults({ turns, activeId, selectedId, dayCount, busy, existingIds, onOpen, onSelect, onAdd, onClose }: Props) {
  const [adding, setAdding] = useState<ExplorePoiItem | null>(null)
  const [day, setDay] = useState(1)
  const [shown, setShown] = useState({ id: activeId, count: 6 })
  const index = turns.findIndex(turn => turn.id === activeId)
  const turn = turns[index]
  const count = shown.id === activeId ? shown.count : 6
  if (!turn) return <p className="p-5 text-sm text-slate-500">Gõ /search hoặc /recommend để khám phá địa điểm.</p>
  const items = turn.pois.map(recommendationToPoi)
  return <section aria-label="Kết quả khám phá trong lịch trình" className="flex min-h-0 flex-1 flex-col overflow-hidden">
    <header className="z-10 flex shrink-0 items-center gap-2 bg-white px-3 py-3 sm:px-4">
      <Button variant="ghost" size="icon" aria-label={index <= 0 ? 'Quay lại lịch trình' : 'Lượt tìm kiếm trước'} onClick={() => index <= 0 ? onClose() : onOpen(turns[index - 1]!.id)}><ChevronLeft size={18} /></Button>
      <span className="shrink-0 text-sm font-semibold">{index + 2} / {turns.length + 1}</span>
      <Button variant="ghost" size="icon" aria-label="Lượt tìm kiếm sau" disabled={index >= turns.length - 1} onClick={() => onOpen(turns[index + 1]!.id)}><ChevronRight size={18} /></Button>
      <h2 className="min-w-0 flex-1 break-words text-sm font-semibold text-[#1E3A5F]">Kết quả cho “{turn.query}”</h2>
      <Button variant="ghost" size="icon" aria-label="Đóng kết quả, về lịch trình" onClick={onClose}><X size={17} /></Button>
    </header>
    <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-3 pb-3 sm:px-4 sm:pb-4">
    {items.length === 0 ? <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600">{turn.message || 'Chưa có địa điểm phù hợp.'}</p> : <>
      <div className="grid gap-4 @min-[640px]:grid-cols-2">
        {items.slice(0, count).map((item, itemIndex) => <div key={item.id} className="flex min-w-0 flex-col gap-2">
          <div className="min-w-0 flex-1"><ExplorePoiCard index={itemIndex} item={item} layout="grid" active={selectedId === item.id} onSelect={poi => onSelect(poi.id)} eagerImage={itemIndex < 2} /></div>
          <Button className="w-full shrink-0" variant="secondary" disabled={busy || dayCount === 0 || item.type === 'hotel' || existingIds.includes(item.id)} onClick={() => { setDay(1); setAdding(item) }}>
            <Plus size={15} /> {existingIds.includes(item.id) ? 'Đã có trong lịch' : item.type === 'hotel' ? 'Khách sạn không thêm vào lịch tham quan' : dayCount === 0 ? 'Tạo lịch trình trước khi thêm' : 'Thêm vào lịch'}
          </Button>
        </div>)}
      </div>
      {items.length > count && <Button variant="secondary" className="mt-4 w-full" onClick={() => setShown({ id: activeId, count: count + 6 })}>Xem thêm địa điểm</Button>}
    </>}
    </div>
    <Dialog open={Boolean(adding)} onOpenChange={open => { if (!open) setAdding(null) }}>
      <DialogContent title={`Thêm ${adding?.name ?? 'địa điểm'} vào lịch`} description="AI sẽ kiểm tra giờ mở cửa, thời gian di chuyển và lịch hiện tại trước khi thêm.">
        <label className="mb-4 block text-sm font-medium">Chọn ngày
          <select aria-label="Ngày thêm địa điểm" className="mt-2 w-full rounded-lg border p-2" value={day} onChange={event => setDay(Number(event.target.value))}>
            {Array.from({ length: dayCount }, (_, i) => <option key={i} value={i + 1}>Ngày {i + 1}</option>)}
          </select>
        </label>
        <Button disabled={busy || !adding} onClick={() => { if (adding) { const item = adding; setAdding(null); void onAdd(item, day) } }}>Thêm vào lịch</Button>
      </DialogContent>
    </Dialog>
  </section>
}
