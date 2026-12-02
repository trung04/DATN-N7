import { ImagePlus, Star, Trash2 } from 'lucide-react'
import { useEffect, useId, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { Feedback } from './common'
import { Button } from './ui/button'

const maxFiles = 5
const maxBytes = 5 * 1024 * 1024
const imageTypes = ['image/jpeg', 'image/png', 'image/webp']

export type RoomImageDraft = {
  pending: { id: string; file: File }[]
  primaryId?: string
}

function DraftImagePreview({ file, alt }: { file: File; alt: string }) {
  const preview = useRef<HTMLImageElement>(null)
  useEffect(() => {
    const element = preview.current!
    const url = URL.createObjectURL(file)
    element.src = url
    return () => URL.revokeObjectURL(url)
  }, [file])
  return <img ref={preview} alt={alt} className="absolute inset-0 size-full object-cover" />
}

export function RoomImageDraftPicker({ draft, onChange, disabled }: {
  draft: RoomImageDraft
  onChange: Dispatch<SetStateAction<RoomImageDraft>>
  disabled: boolean
}) {
  const inputId = useId()
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState('')
  const [selectedId, setSelectedId] = useState<string>()
  const cover = draft.pending.find(image => image.id === draft.primaryId) ?? draft.pending[0]
  const selected = draft.pending.find(image => image.id === selectedId) ?? cover

  function addFiles(files: FileList | null) {
    if (disabled || !files?.length) return
    const picked = Array.from(files)
    if (draft.pending.length + picked.length > maxFiles) {
      setError('Chỉ có thể thêm tối đa 5 ảnh mỗi lượt lưu phòng.')
      return
    }
    if (picked.some(file => !imageTypes.includes(file.type) || !file.size || file.size > maxBytes)) {
      setError('Chọn ảnh JPEG, PNG hoặc WebP, tối đa 5 MiB mỗi ảnh.')
      return
    }
    setError('')
    const additions = picked.map(file => ({ id: crypto.randomUUID(), file }))
    onChange(current => ({ ...current, pending: [...current.pending, ...additions] }))
  }

  return <div className="grid min-w-0 gap-2">
    <label htmlFor={inputId} className={'flex min-w-0 cursor-pointer flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed px-2.5 py-2 focus-within:ring-2 focus-within:ring-[#1E3A5F]/25 ' +
      (dragging ? 'border-[#1E3A5F] bg-blue-50' : 'border-slate-300 bg-slate-50 hover:bg-slate-100') + (disabled ? ' opacity-60' : '')}
      onDragOver={event => { event.preventDefault(); if (!disabled) setDragging(true) }}
      onDragLeave={event => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false) }}
      onDrop={event => { event.preventDefault(); setDragging(false); addFiles(event.dataTransfer.files) }}>
      <span className="flex min-w-0 items-center gap-2">
        <ImagePlus size={18} className="hidden shrink-0 sm:block" aria-hidden="true" />
        <span><span className="block text-sm font-semibold text-slate-900">Kéo thả hoặc chọn ảnh phòng</span>
          <span className="block text-xs text-slate-600">Tối đa 5 ảnh · JPEG, PNG, WebP · 5 MiB mỗi ảnh</span></span>
      </span>
      <span className="flex items-center gap-2">
        {draft.pending.length > 0 && <span aria-live="polite" className="text-xs font-medium text-slate-600">{draft.pending.length}/5 ảnh đã chọn</span>}
        <span className="rounded-md bg-[#1E3A5F] px-3 py-2 text-xs font-semibold text-white">Chọn ảnh</span>
      </span>
      <input id={inputId} className="sr-only" aria-label="Chọn ảnh phòng" type="file" accept={imageTypes.join(',')} multiple disabled={disabled}
        onChange={event => { addFiles(event.currentTarget.files); event.currentTarget.value = '' }} />
    </label>
    <Feedback kind="error" message={error} />
    {selected && <>
      <figure className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="relative aspect-[16/9] max-h-64 overflow-hidden bg-slate-100">
          <DraftImagePreview file={selected.file} alt={selected.file.name} />
          {selected.id === cover?.id && <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-[#1E3A5F] shadow-sm"><Star size={13} aria-hidden="true" />Ảnh đại diện</span>}
          <Button type="button" variant="secondary" size="icon" className="absolute right-2 top-2 size-8 bg-white text-red-700 shadow-sm" disabled={disabled}
            aria-label={'Xóa ' + selected.file.name} onClick={() => {
              setError('')
              onChange(current => ({
                pending: current.pending.filter(image => image.id !== selected.id),
                primaryId: current.primaryId === selected.id ? undefined : current.primaryId,
              }))
            }}><Trash2 size={15} aria-hidden="true" /></Button>
        </div>
        <figcaption className="flex min-w-0 flex-wrap items-center gap-2 px-3 py-2 text-xs">
          <span className="min-w-0 flex-1 truncate font-semibold text-slate-700" title={selected.file.name}>{selected.file.name}</span>
          {selected.id !== cover?.id && <button type="button" className="font-medium text-[#1E3A5F] hover:underline disabled:opacity-50" disabled={disabled}
            onClick={() => onChange(current => ({ ...current, primaryId: selected.id }))}>Đặt làm ảnh đại diện</button>}
        </figcaption>
      </figure>
      {draft.pending.length > 1 && <div role="group" aria-label="Chọn ảnh để xem" className="flex min-w-0 gap-1.5 overflow-x-auto">
        {draft.pending.map(image => <button key={image.id} type="button" aria-label={'Xem ' + image.file.name} aria-pressed={selected.id === image.id}
          onClick={() => setSelectedId(image.id)} className="relative h-10 w-14 shrink-0 overflow-hidden rounded-md border-2 border-slate-200 bg-slate-100 aria-pressed:border-[#1E3A5F]">
          <DraftImagePreview file={image.file} alt="" />
        </button>)}
      </div>}
    </>}
  </div>
}
