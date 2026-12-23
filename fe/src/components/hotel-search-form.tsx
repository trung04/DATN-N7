import { DateField } from '@/components/ui/date-input'
import type { FormEventHandler, ReactNode } from 'react'
import { CalendarDays, Search, SlidersHorizontal, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { readChildAges } from '@/lib/room-occupancy'
import { addDay, currency, todayPlus } from '@/lib/utils'
import { buildPriceFilterOptions } from '@/lib/price-filters'

const MAX_SEARCH_CHILDREN = 10
interface HotelSearchFormProps {
  values: URLSearchParams
  onChange: (values: Record<string, string>) => void
  onSubmit: FormEventHandler<HTMLFormElement>
  destination: ReactNode
  leadingAction?: ReactNode
  availableAmenities: string[]
  maxPriceOptions?: readonly number[]
  onToggleFilters?: (open: boolean) => void
  hideFilters?: boolean
  className?: string
  error?: string
  showSort?: boolean
}

export function HotelSearchForm({ values, onChange: updateMany, onSubmit, destination, leadingAction, availableAmenities, maxPriceOptions, onToggleFilters, hideFilters = false, className = '', error, showSort }: HotelSearchFormProps) {
  const priceOptions = maxPriceOptions?.length ? maxPriceOptions : buildPriceFilterOptions([])
  const checkIn = values.get('checkIn') ?? todayPlus(7)
  const checkOut = values.get('checkOut') ?? todayPlus(9)
  const adults = Math.max(1, Math.min(12, Number(values.get('adults')) || 2))
  const children = Math.max(0, Math.min(MAX_SEARCH_CHILDREN, Number(values.get('children')) || 0))
  const rooms = Math.max(1, Math.min(5, Number(values.get('rooms')) || 1))
  const childAges = readChildAges(values.get('childAges'), children)
  const stars = Number(values.get('stars') ?? 0)
  const minRating = Number(values.get('minRating') ?? 0)
  const maxPrice = Number(values.get('maxPrice') ?? 0)
  const selectedAmenities = (values.get('amenities') ?? '').split('|').filter(Boolean)
  const activeFilterCount = Number(stars > 0) + Number(minRating > 0) + Number(maxPrice > 0) + selectedAmenities.length
  const update = (key: string, value: string) => updateMany({ [key]: value })
  const updateChildCount = (count: number) => {
    const ages = childAges.slice(0, count)
    while (ages.length < count) ages.push(5)
    updateMany({ children: String(count), childAges: ages.join(',') })
  }
  const toggleAmenity = (amenity: string) => {
    const nextAmenities = selectedAmenities.includes(amenity)
      ? selectedAmenities.filter(item => item !== amenity)
      : [...selectedAmenities, amenity]
    update('amenities', nextAmenities.join('|'))
  }

  return <form className={'hotel-search-card relative z-20 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-[0_20px_40px_-15px_rgba(15,23,42,0.12)] sm:p-4 ' + className} onSubmit={onSubmit}>
      <div className={leadingAction
        ? 'grid items-end gap-3 md:grid-cols-2 xl:grid-cols-[44px_minmax(210px,2fr)_1fr_1fr_96px_76px_80px_112px]'
        : 'grid items-end gap-3 md:grid-cols-2 xl:grid-cols-[minmax(210px,2fr)_1fr_1fr_96px_76px_80px_112px]'}>
        {leadingAction}
        {destination}
        <DateField className="font-semibold" label={<span className="inline-flex items-center gap-2"><CalendarDays aria-hidden="true" size={16} className="text-brand-navy" />Nhận phòng</span>} required min={todayPlus(0)} value={checkIn} onChange={value => {
          if (value && value >= checkOut) updateMany({ checkIn: value, checkOut: addDay(value, 1) })
          else update('checkIn', value)
        }} />
        <DateField className="font-semibold" label={<span className="inline-flex items-center gap-2"><CalendarDays aria-hidden="true" size={16} className="text-brand-navy" />Trả phòng</span>} required min={checkIn} value={checkOut} onChange={value => update('checkOut', value)} />
        <label className="block min-w-0 text-sm font-semibold text-slate-700"><span className="inline-flex items-center gap-2 whitespace-nowrap"><Users size={16} className="text-brand-navy" />Người lớn</span><select aria-label="Người lớn" value={adults} onChange={event => update('adults', event.target.value)}>{Array.from({ length: 12 }, (_, index) => index + 1).map(value => <option value={value} key={value}>{value}</option>)}</select></label>
        <label className="block min-w-0 text-sm font-semibold text-slate-700"><span className="block whitespace-nowrap">Trẻ em</span><select aria-label="Trẻ em" value={children} onChange={event => updateChildCount(Number(event.target.value))}>{Array.from({ length: MAX_SEARCH_CHILDREN + 1 }, (_, value) => <option value={value} key={value}>{value}</option>)}</select></label>
        <label className="block min-w-0 text-sm font-semibold text-slate-700"><span className="block whitespace-nowrap">Số phòng</span><select aria-label="Số phòng" value={rooms} onChange={event => update('rooms', event.target.value)}>{Array.from({ length: 5 }, (_, index) => index + 1).map(value => <option value={value} key={value}>{value}</option>)}</select></label>
        <div className="flex items-end"><Button className="h-[43px] w-full whitespace-nowrap rounded-xl px-4" type="submit"><Search size={17} />Tìm phòng</Button></div>
      </div>

      {children > 0 && <div className="mt-5 border-t border-slate-100 pt-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-sm font-semibold text-slate-800">Độ tuổi trẻ em</h2><p className="mt-1 text-xs text-slate-500">Mỗi loại phòng có thể áp dụng một mốc tuổi tính là người lớn.</p></div><span className="rounded-full bg-brand-teal-soft px-3 py-1 text-xs font-medium text-brand-teal tabular-nums">{children} trẻ em</span></div>
        <div className="flex flex-wrap gap-3">{childAges.map((age, index) => <label className="w-[calc(50%-6px)] max-w-40 text-xs font-medium text-slate-600 sm:w-32" key={index}>Trẻ em {index + 1}<select className="mt-1.5" aria-label={`Tuổi trẻ em ${index + 1}`} value={age} onChange={event => { const ages = [...childAges]; ages[index] = Number(event.target.value); update('childAges', ages.join(',')) }}>{Array.from({ length: 18 }, (_, value) => <option key={value} value={value}>{value} tuổi</option>)}</select></label>)}</div>
      </div>}

      {!hideFilters && (
      <details className="mt-5 border-t border-slate-100 pt-4" onToggle={event => onToggleFilters?.(event.currentTarget.open)}>
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-slate-700"><span className="inline-flex items-center gap-2"><SlidersHorizontal size={17} className="text-brand-navy" />Bộ lọc khách sạn</span><span className="flex items-center gap-2 text-xs font-medium text-slate-500">{activeFilterCount ? `${activeFilterCount} bộ lọc đang bật` : 'Hạng sao, đánh giá, giá và tiện nghi'}<span aria-hidden="true">⌄</span></span></summary>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <label className="text-sm font-medium text-slate-700">Hạng sao<select aria-label="Hạng sao" value={stars} onChange={event => update('stars', event.target.value)}><option value="0">Tất cả</option><option value="3">Từ 3 sao</option><option value="4">Từ 4 sao</option><option value="5">5 sao</option></select></label>
          <label className="text-sm font-medium text-slate-700">Đánh giá tối thiểu<select aria-label="Đánh giá tối thiểu" value={minRating} onChange={event => update('minRating', event.target.value)}><option value="0">Tất cả đánh giá</option><option value="3">Từ 3.0 / 5</option><option value="4">Từ 4.0 / 5</option><option value="4.5">Từ 4.5 / 5</option></select></label>
          <label className="text-sm font-medium text-slate-700">Giá tối đa / phòng / đêm<select aria-label="Giá tối đa / phòng / đêm" value={maxPrice} onChange={event => update('maxPrice', event.target.value)}><option value="0">Không giới hạn</option>{priceOptions.map(price => <option key={price} value={String(price)}>{currency(price)}</option>)}</select></label>
          {showSort && <label className="text-sm font-medium text-slate-700">Sắp xếp<select value={values.get('sort') ?? 'recommended'} onChange={event => update('sort', event.target.value)}><option value="recommended">Đề xuất phù hợp</option><option value="price-asc">Giá thấp trước</option><option value="price-desc">Giá cao trước</option><option value="rating">Đánh giá cao</option><option value="stars">Hạng sao cao</option></select></label>}
          {availableAmenities.length > 0 && <fieldset className="sm:col-span-2 lg:col-span-3"><legend className="mb-2 text-sm font-medium text-slate-700">Tiện nghi khách sạn</legend><div className="flex flex-wrap gap-2">{availableAmenities.map(amenity => <label className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-medium transition ${selectedAmenities.includes(amenity) ? 'border-brand-navy bg-brand-navy-soft text-brand-navy' : 'border-slate-200 bg-white text-slate-600 hover:border-brand-navy/50 hover:text-brand-navy'}`} key={amenity}><input type="checkbox" checked={selectedAmenities.includes(amenity)} onChange={() => toggleAmenity(amenity)} />{amenity}</label>)}</div></fieldset>}
        </div>
        {activeFilterCount > 0 && <button className="mt-4 text-sm font-semibold text-brand-navy hover:underline" type="button" onClick={() => updateMany({ stars: '', minRating: '', maxPrice: '', amenities: '' })}>Xóa bộ lọc nâng cao</button>}
      </details>
      )}
    {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
    </form>
}
