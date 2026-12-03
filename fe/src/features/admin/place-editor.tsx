import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import { ArrowLeft, ArrowRight, ImageIcon, Plus, Trash2, Upload, X } from 'lucide-react'
import { Feedback, FormField } from '@/components/common'
import { HotelLocationPicker } from '@/components/hotel-location-picker'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { hasValidCoordinates } from '@/lib/coordinates'
import { apiAssetUrl } from '@/services/api/client'
import type {
  PlaceAdminInput,
  PlaceAdminRequest,
  PlaceCatalogOptions,
  PlaceReferencePriceInput,
  PlaceStatus,
} from '@/types/domain'

const steps = ['Thông tin', 'Vị trí', 'Chủ đề', 'Giá', 'Ảnh']
const acceptedImages = ['image/jpeg', 'image/png', 'image/webp']
const costTypeOptions = [
  { value: 'ADMISSION', label: 'Vé vào cổng (ADMISSION)' },
  { value: 'TICKET', label: 'Vé tham quan / dịch vụ (TICKET)' },
  { value: 'PARKING', label: 'Gửi xe (PARKING)' },
  { value: 'MEAL', label: 'Ăn uống (MEAL)' },
  { value: 'TOUR', label: 'Hướng dẫn / Tour (TOUR)' },
  { value: 'RENTAL', label: 'Thuê dụng cụ / phương tiện (RENTAL)' },
  { value: 'OTHER', label: 'Chi phí khác (OTHER)' },
]
const currencyOptions = ['VND', 'USD', 'EUR']
const emptyPrice = (): PlaceReferencePriceInput => ({
  costType: 'ADMISSION',
  minPrice: 0,
  maxPrice: 0,
  currency: 'VND',
  pricingUnit: 'người',
  description: '',
  priceSource: 'ADMIN',
  confidenceScore: null,
  validFrom: '',
  validUntil: '',
})
const optionalText = (value: string) => value.trim() || null
const formatBytes = (bytes: number) => bytes >= 1024 * 1024
  ? `${(bytes / (1024 * 1024)).toFixed(2)} MB`
  : `${Math.max(1, Math.round(bytes / 1024))} KB`

interface PlaceEditorProps {
  initial: PlaceAdminInput
  editing: boolean
  options: PlaceCatalogOptions
  busy: boolean
  error: string
  onClose: () => void
  onSave: (input: PlaceAdminRequest, file?: File) => Promise<void>
}

export function PlaceEditor({ initial, editing, options, busy, error, onClose, onSave }: PlaceEditorProps) {
  const [form, setForm] = useState(initial)
  const [step, setStep] = useState(0)
  const [upload, setUpload] = useState<{ file: File; preview: string }>()
  const [imageError, setImageError] = useState('')
  const [stepError, setStepError] = useState('')
  const [coverUnavailable, setCoverUnavailable] = useState('')
  const lastStep = step === steps.length - 1
  const isStoredImage = form.imageUrl?.startsWith('/api/')
  const imageUrl = form.imageUrl?.trim() ?? ''
  const preview = upload?.preview ?? (isStoredImage ? apiAssetUrl(imageUrl) : imageUrl)

  useEffect(() => () => {
    if (upload) URL.revokeObjectURL(upload.preview)
  }, [upload])

  function field<K extends keyof PlaceAdminInput>(key: K, value: PlaceAdminInput[K]) {
    setForm(current => ({ ...current, [key]: value }))
    setStepError('')
  }

  function updatePrice(index: number, patch: Partial<PlaceReferencePriceInput>) {
    setForm(current => ({
      ...current,
      referencePrices: current.referencePrices.map((item, idx) => idx === index ? { ...item, ...patch } : item),
    }))
    setStepError('')
  }

  function addPrice() {
    if (form.referencePrices.length >= 20) return
    field('referencePrices', [...form.referencePrices, emptyPrice()])
  }

  function removePrice(index: number) {
    field('referencePrices', form.referencePrices.filter((_, idx) => idx !== index))
  }

  function selectImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!acceptedImages.includes(file.type) || file.size === 0 || file.size > 5 * 1024 * 1024) {
      setImageError('Hãy chọn ảnh JPG, PNG hoặc WebP tối đa 5 MB.')
      return
    }
    setImageError('')
    setCoverUnavailable('')
    setUpload({ file, preview: URL.createObjectURL(file) })
  }

  function changeStep(next: number) {
    setStepError('')
    setStep(next)
  }

  function validatePrices(): string {
    for (const [index, price] of form.referencePrices.entries()) {
      const label = `Mức giá #${index + 1}`
      if (!price.costType.trim()) return `${label}: vui lòng chọn loại chi phí.`
      if (!price.pricingUnit.trim()) return `${label}: vui lòng nhập đơn vị tính.`
      if (Number.isNaN(price.minPrice) || Number.isNaN(price.maxPrice) || price.minPrice < 0 || price.maxPrice < price.minPrice) {
        return `${label}: giá cao nhất phải lớn hơn hoặc bằng giá thấp nhất (≥ 0).`
      }
      if (price.confidenceScore !== null && (Number.isNaN(price.confidenceScore) || price.confidenceScore < 0 || price.confidenceScore > 1)) {
        return `${label}: độ tin cậy phải nằm trong khoảng từ 0 đến 1.`
      }
      if (price.validFrom && price.validUntil && price.validUntil < price.validFrom) {
        return `${label}: ngày kết thúc phải lớn hơn hoặc bằng ngày bắt đầu.`
      }
    }
    return ''
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    if (step === 0 && (!form.name.trim() || !form.city.trim() || !form.categoryCode)) {
      setStepError('Nhập tên điểm đến, thành phố và chọn loại hình.')
      return
    }
    if (step === 1 && !hasValidCoordinates(form.latitude, form.longitude)) {
      setStepError('Chọn vị trí trên bản đồ hoặc nhập đủ vĩ độ và kinh độ hợp lệ.')
      return
    }
    if (step === 3) {
      const priceMessage = validatePrices()
      if (priceMessage) {
        setStepError(priceMessage)
        return
      }
    }
    if (!lastStep) {
      changeStep(step + 1)
      return
    }
    if (!hasValidCoordinates(form.latitude, form.longitude)) {
      changeStep(1)
      setStepError('Chọn vị trí trên bản đồ hoặc nhập đủ vĩ độ và kinh độ hợp lệ.')
      return
    }
    const priceMessage = validatePrices()
    if (priceMessage) {
      changeStep(3)
      setStepError(priceMessage)
      return
    }
    if (imageError) return

    const { imageUrl: currentImage, ...fields } = form
    const input: PlaceAdminRequest = {
      ...fields,
      name: form.name.trim(),
      city: form.city.trim(),
      address: optionalText(form.address),
      description: optionalText(form.description),
      countryCode: form.countryCode.trim().toUpperCase(),
      provinceCode: form.provinceCode.trim().toUpperCase(),
      timezone: form.timezone.trim(),
      latitude: form.latitude!,
      longitude: form.longitude!,
      openingTime: optionalText(form.openingTime),
      imageAltText: optionalText(form.imageAltText ?? ''),
      referencePrices: form.referencePrices.map(price => ({
        costType: price.costType.trim().toUpperCase() || 'ADMISSION',
        minPrice: price.minPrice,
        maxPrice: price.maxPrice,
        currency: price.currency.trim().toUpperCase() || 'VND',
        pricingUnit: price.pricingUnit.trim(),
        description: optionalText(price.description),
        priceSource: optionalText(price.priceSource) ?? 'ADMIN',
        confidenceScore: price.confidenceScore,
        validFrom: optionalText(price.validFrom),
        validUntil: optionalText(price.validUntil),
      })),
      ...(!upload && currentImage !== initial.imageUrl ? { imageUrl: imageUrl || null } : {}),
    }
    void onSave(input, upload?.file)
  }

  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}>
    <DialogContent title={editing ? 'Chỉnh sửa điểm đến' : 'Thêm điểm đến'} className="place-editor flex max-w-[820px] flex-col overflow-hidden">
      <nav aria-label="Các bước nhập điểm đến" className="place-editor-steps grid shrink-0 grid-cols-5 gap-1 rounded-lg bg-slate-100 p-1">
        {steps.map((label, index) => <button key={label} type="button" aria-current={step === index ? 'step' : undefined}
          disabled={busy || (!editing && index > step)} onClick={() => changeStep(index)}
          className={`rounded-md px-0.5 ${step === index ? 'bg-white text-[#1E3A5F] shadow-sm' : editing || index < step ? 'text-slate-700 hover:bg-white/70' : 'text-slate-500'}`}>
          {label}
        </button>)}
      </nav>
      <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
        <div key={step} className="place-editor-panel min-h-0 flex-1 overflow-y-auto px-1" role="group" aria-label={steps[step]}>
          {step === 0 && <div className="grid grid-cols-2 gap-x-3 gap-y-2 sm:gap-x-4">
            <FormField label="Tên điểm đến"><input required maxLength={200} value={form.name} onChange={event => field('name', event.target.value)} /></FormField>
            <FormField label="Thành phố"><input required maxLength={120} value={form.city} onChange={event => field('city', event.target.value)} /></FormField>
            <FormField label="Loại hình"><select required value={form.categoryCode} onChange={event => field('categoryCode', event.target.value)}><option value="">Chọn loại hình</option>{options.categories.map(item => <option key={item.code} value={item.code}>{item.name}</option>)}</select></FormField>
            <FormField label="Trạng thái"><select value={form.status} onChange={event => field('status', event.target.value as PlaceStatus)}><option value="ACTIVE">Đang hoạt động</option><option value="INACTIVE">Ngừng hoạt động</option></select></FormField>
            <div className="col-span-2"><FormField label="Mô tả"><textarea rows={3} maxLength={10000} value={form.description} onChange={event => field('description', event.target.value)} /></FormField></div>
          </div>}

          {step === 1 && <div className="grid gap-3">
            <FormField label="Địa chỉ"><input maxLength={500} placeholder="Nhập địa chỉ cụ thể của điểm đến" value={form.address} onChange={event => field('address', event.target.value)} /></FormField>
            <HotelLocationPicker
              latitude={form.latitude}
              longitude={form.longitude}
              address={form.address}
              disabled={busy}
              required
              title="Vị trí điểm đến"
              description="Bấm trên bản đồ, kéo ghim, tìm địa chỉ hoặc nhập tọa độ chính xác của điểm đến."
              entityLabel="điểm đến"
              mapHeightClassName="h-52 sm:h-60"
              showFooterHint={false}
              onChange={point => {
                setForm(current => ({ ...current, latitude: point.latitude, longitude: point.longitude }))
                setStepError('')
              }}
            />
            <div className="grid gap-x-3 gap-y-2 sm:grid-cols-3 sm:gap-x-4">
              <FormField label="Tỉnh/thành (mã)"><input required pattern="[A-Za-z0-9\-]{1,20}" maxLength={20} placeholder="DN, HN, HCM" value={form.provinceCode} onChange={event => field('provinceCode', event.target.value.toUpperCase())} /></FormField>
              <FormField label="Múi giờ"><input required maxLength={100} value={form.timezone} onChange={event => field('timezone', event.target.value)} /></FormField>
              <FormField label="Giờ mở cửa / ghi chú"><input maxLength={255} placeholder="Ví dụ 07:00–17:30" value={form.openingTime} onChange={event => field('openingTime', event.target.value)} /></FormField>
            </div>
          </div>}

          {step === 2 && <fieldset className="grid gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <legend className="text-sm font-medium text-slate-700">
                Chọn chủ đề của điểm đến ({form.topicCodes.length}/20)
              </legend>
              {form.topicCodes.length > 0 && <Button type="button" variant="ghost" size="sm" onClick={() => field('topicCodes', [])}><X size={14} />Bỏ chọn tất cả</Button>}
            </div>
            {options.topics.length ? <div className="flex flex-wrap gap-2">
              {options.topics.map(topic => {
                const checked = form.topicCodes.includes(topic.code)
                return <label key={topic.code} className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors ${checked ? 'border-[#1E3A5F]/40 bg-[#EAF0F6] font-medium text-[#1E3A5F]' : 'border-slate-200 text-slate-700 hover:bg-slate-50'}`}>
                  <input type="checkbox" checked={checked} disabled={!checked && form.topicCodes.length >= 20} onChange={event => field('topicCodes', event.target.checked ? [...form.topicCodes, topic.code] : form.topicCodes.filter(code => code !== topic.code))} />
                  <span>{topic.name}</span>
                  <span className="text-xs text-slate-400">{topic.code}</span>
                </label>
              })}
            </div> : <p className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">Chưa có chủ đề nào trong cơ sở dữ liệu.</p>}
          </fieldset>}

          {step === 3 && <div className="grid gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-slate-800">Giá tham khảo (bảng reference_prices)</p>
                <p className="text-xs text-slate-500">Khai báo một hoặc nhiều mức giá tham khảo; dữ liệu được lưu đồng bộ trong cùng transaction với điểm đến.</p>
              </div>
              <Button type="button" variant="secondary" size="sm" disabled={busy || form.referencePrices.length >= 20} onClick={addPrice}><Plus size={15} />Thêm mức giá</Button>
            </div>
            {form.referencePrices.length === 0 ? <p className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 text-center text-sm text-slate-600">Chưa có mức giá tham khảo. Bạn có thể bỏ qua hoặc bấm “Thêm mức giá” để khai báo.</p>
              : <div className="grid gap-3">{form.referencePrices.map((price, index) => {
                const hasCustomCostType = !costTypeOptions.some(opt => opt.value === price.costType)
                const hasCustomCurrency = !currencyOptions.includes(price.currency)
                return <div key={index} className="grid gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wide text-[#1E3A5F]">Mức giá #{index + 1}</span>
                    <Button type="button" variant="ghost" size="sm" disabled={busy} aria-label={`Xóa mức giá #${index + 1}`} onClick={() => removePrice(index)}><Trash2 size={14} />Xóa</Button>
                  </div>
                  <div className="grid gap-x-3 gap-y-2 sm:grid-cols-3">
                    <FormField label="Loại chi phí">
                      <select required value={price.costType} onChange={event => updatePrice(index, { costType: event.target.value })}>
                        {hasCustomCostType && <option value={price.costType}>{price.costType}</option>}
                        {costTypeOptions.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                      </select>
                    </FormField>
                    <FormField label="Tiền tệ">
                      <select required value={price.currency} onChange={event => updatePrice(index, { currency: event.target.value })}>
                        {hasCustomCurrency && <option value={price.currency}>{price.currency}</option>}
                        {currencyOptions.map(code => <option key={code} value={code}>{code}</option>)}
                      </select>
                    </FormField>
                    <FormField label="Đơn vị tính"><input required maxLength={60} placeholder="người, vé người lớn, lượt…" value={price.pricingUnit} onChange={event => updatePrice(index, { pricingUnit: event.target.value })} /></FormField>
                  </div>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                    <FormField label={`Giá thấp nhất (${price.currency})`}><input required type="number" min={0} step="0.01" value={Number.isNaN(price.minPrice) ? '' : price.minPrice} onChange={event => updatePrice(index, { minPrice: event.target.value === '' ? Number.NaN : event.target.valueAsNumber })} /></FormField>
                    <FormField label={`Giá cao nhất (${price.currency})`}><input required type="number" min={0} step="0.01" value={Number.isNaN(price.maxPrice) ? '' : price.maxPrice} onChange={event => updatePrice(index, { maxPrice: event.target.value === '' ? Number.NaN : event.target.valueAsNumber })} /></FormField>
                  </div>
                  <div className="grid gap-x-3 gap-y-2 sm:grid-cols-4">
                    <FormField label="Hiệu lực từ ngày"><input type="date" value={price.validFrom} onChange={event => updatePrice(index, { validFrom: event.target.value })} /></FormField>
                    <FormField label="Hiệu lực đến ngày"><input type="date" min={price.validFrom || undefined} value={price.validUntil} onChange={event => updatePrice(index, { validUntil: event.target.value })} /></FormField>
                    <FormField label="Nguồn giá"><input maxLength={255} placeholder="ADMIN" value={price.priceSource} onChange={event => updatePrice(index, { priceSource: event.target.value })} /></FormField>
                    <FormField label="Độ tin cậy (0–1)"><input type="number" min={0} max={1} step="0.01" placeholder="Ví dụ: 0.9" value={price.confidenceScore ?? ''} onChange={event => updatePrice(index, { confidenceScore: event.target.value === '' ? null : Number(event.target.value) })} /></FormField>
                  </div>
                  <FormField label="Mô tả / ghi chú về giá"><input maxLength={2000} placeholder="Ví dụ: Miễn phí cho trẻ em dưới 1m, phụ thu cuối tuần…" value={price.description} onChange={event => updatePrice(index, { description: event.target.value })} /></FormField>
                </div>
              })}</div>}
          </div>}

          {lastStep && <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:gap-5">
            <div className="place-editor-cover grid place-items-center overflow-hidden rounded-xl border border-dashed border-slate-300 bg-slate-50 text-slate-500">
              {preview && preview !== coverUnavailable
                ? <img key={preview} src={preview} alt="Xem trước ảnh điểm đến" className="h-full w-full object-cover" onError={() => setCoverUnavailable(preview)} />
                : <div className="grid justify-items-center gap-1.5 px-3 text-center text-xs"><ImageIcon size={26} aria-hidden="true" /><span>{preview ? 'Không tải được ảnh xem trước' : 'Chưa chọn ảnh từ máy'}</span></div>}
            </div>
            <div className="grid min-w-0 content-start gap-3">
              <div>
                <p className="text-sm font-semibold text-slate-800">Tải ảnh điểm đến từ máy</p>
                <p className="mt-0.5 text-xs text-slate-500">Ảnh tải lên sẽ được chuyển sang định dạng WebP và lưu đồng bộ cùng điểm đến.</p>
              </div>
              <div className="place-editor-photo-actions flex flex-wrap items-center gap-2">
                <label className="relative inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-[#1E3A5F] hover:bg-slate-50 focus-within:ring-2 focus-within:ring-[#1E3A5F]">
                  <Upload size={16} aria-hidden="true" />{upload ? 'Đổi tệp ảnh' : 'Chọn ảnh từ máy'}
                  <input type="file" aria-label="Chọn ảnh từ máy" accept={acceptedImages.join(',')} onChange={selectImage} disabled={busy} className="place-editor-file" />
                </label>
                {(upload || imageUrl || imageError) && <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => {
                  if (upload || imageError) setUpload(undefined)
                  else field('imageUrl', null)
                  setImageError('')
                  setCoverUnavailable('')
                }}><X size={14} aria-hidden="true" />{upload || imageError ? 'Bỏ chọn' : 'Xóa ảnh hiện tại'}</Button>}
              </div>
              {imageError
                ? <p role="alert" className="text-xs text-red-700">{imageError}</p>
                : <p className="truncate text-xs text-slate-500" title={upload?.file.name}>{upload ? `${upload.file.name} (${formatBytes(upload.file.size)})` : 'Hỗ trợ JPG, PNG hoặc WebP · tối đa 5 MB'}</p>}
              <FormField label="Mô tả ảnh (Alt text)"><input maxLength={255} placeholder="Mô tả ngắn nội dung ảnh" value={form.imageAltText ?? ''} onChange={event => field('imageAltText', event.target.value)} /></FormField>
            </div>
          </div>}
        </div>
        <div className="shrink-0 border-t border-slate-200 pt-2">
          <Feedback message={stepError || (lastStep ? error : '')} kind="error" />
          <div className="flex justify-between gap-2 pt-1">
            <Button type="button" variant="secondary" disabled={busy} onClick={() => { if (step) changeStep(step - 1); else onClose() }}>{step > 0 ? <><ArrowLeft size={16} />Quay lại</> : 'Hủy'}</Button>
            <Button type="submit" disabled={busy || (lastStep && Boolean(imageError))}>{lastStep ? (busy ? 'Đang lưu…' : 'Lưu điểm đến') : <>Tiếp tục<ArrowRight size={16} /></>}</Button>
          </div>
        </div>
      </form>
    </DialogContent>
  </Dialog>
}
