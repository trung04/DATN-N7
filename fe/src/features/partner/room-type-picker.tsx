import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { Check, ChevronDown, Plus } from 'lucide-react'
import { ManagementSearch } from '@/components/management-search'
import { Button } from '@/components/ui/button'
import { roomTypeKey, type RoomGroup } from './room-fields'

export function RoomTypePicker({ groups, selected, creatingType, onSelect, onCreate }: {
  groups: RoomGroup[]
  selected?: RoomGroup
  creatingType: boolean
  onSelect: (group: RoomGroup) => void
  onCreate: (name: string) => void
}) {
  const id = useId()
  const panelId = id + '-picker'
  const listId = id + '-options'
  const trigger = useRef<HTMLButtonElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [activeIndex, setActiveIndex] = useState(-1)
  const query = roomTypeKey(search)
  const matches = groups.filter(group => roomTypeKey(group.roomType).includes(query))
  const activeOptionId = open && matches[activeIndex] ? listId + '-' + activeIndex : undefined

  useEffect(() => {
    if (open) searchInput.current?.focus()
  }, [open])

  useEffect(() => {
    if (activeOptionId) document.getElementById(activeOptionId)?.scrollIntoView?.({ block: 'nearest' })
  }, [activeOptionId])

  function close() {
    setOpen(false)
    setSearch('')
    setActiveIndex(-1)
  }

  function choose(group: RoomGroup) {
    onSelect(group)
    trigger.current?.focus()
    close()
  }

  function create() {
    const alreadyExists = groups.some(group => roomTypeKey(group.roomType) === query)
    onCreate(alreadyExists ? '' : search.trim())
    trigger.current?.focus()
    close()
  }

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const forward = event.key === 'ArrowDown'
      if (!matches.length) return
      setActiveIndex(index => index < 0 ? (forward ? 0 : matches.length - 1)
        : (index + (forward ? 1 : -1) + matches.length) % matches.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const match = matches[activeIndex] ?? (matches.length === 1 ? matches[0] : undefined)
      if (match) choose(match)
    }
  }

  return <div className="relative min-w-0" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) close()
  }}>
    <span id={id} className="block text-sm font-medium text-slate-700">Loại phòng</span>
    <Button asChild variant="secondary" className="mt-1 h-auto min-h-[38px] w-full justify-between px-2.5 text-left">
      <button ref={trigger} type="button" aria-haspopup="dialog" aria-labelledby={id + ' ' + id + '-value'}
        aria-expanded={open} aria-controls={open ? panelId : undefined}
        onClick={() => { if (open) close(); else setOpen(true) }}>
        <span id={id + '-value'} className="truncate">{creatingType ? 'Tạo loại phòng mới' : selected?.roomType ?? 'Chọn loại phòng'}</span>
        <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-slate-600" />
      </button>
    </Button>
    {open && <div id={panelId} role="dialog" aria-labelledby={id} className="absolute inset-x-0 z-20 mt-1 rounded-lg border border-slate-200 bg-white shadow-lg"
      onKeyDown={event => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
        event.preventDefault()
        trigger.current?.focus()
        close()
      }}>
      <div className="border-b border-slate-100 px-2 pb-2 pt-1">
        <ManagementSearch ref={searchInput} role="combobox" aria-label="Tìm kiếm loại phòng"
          aria-autocomplete="list" aria-expanded="true" aria-controls={listId} aria-activedescendant={activeOptionId}
          value={search} maxLength={60} placeholder="Tìm kiếm loại phòng" autoComplete="off" spellCheck={false}
          className="m-0! ps-9!" onKeyDown={handleKey} onChange={event => {
            setSearch(event.target.value)
            setActiveIndex(-1)
          }} />
      </div>
      <div id={listId} role="listbox" aria-label="Loại phòng của khách sạn" className="max-h-56 overflow-y-auto overscroll-contain p-1">
        {matches.map((group, index) => <button key={roomTypeKey(group.roomType)} id={listId + '-' + index}
          type="button" role="option" tabIndex={-1} aria-selected={group === selected} aria-label={`${group.roomType} ${group.rooms.length} phòng`}
          onMouseDown={event => event.preventDefault()} onMouseMove={() => setActiveIndex(index)} onClick={() => choose(group)}
          className={'flex min-h-10 w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm text-slate-900 ' + (activeIndex === index ? 'bg-brand-navy-soft' : 'hover:bg-slate-50')}>
          <span className="min-w-0 flex-1 break-words">{group.roomType}</span>
          <span className="shrink-0 text-xs text-slate-600">{group.rooms.length} phòng</span>
          {group === selected && <Check aria-hidden="true" size={15} className="shrink-0 text-[#1E3A5F]" />}
        </button>)}
      </div>
      {!matches.length && <p role="status" className="px-3 pb-2.5 text-sm text-slate-600">Không tìm thấy loại phòng phù hợp.</p>}
      <div className="border-t border-slate-100 p-1">
        <Button type="button" variant="ghost" className="w-full justify-start px-2.5" onClick={create}>
          <Plus size={16} aria-hidden="true" />Tạo loại phòng mới
        </Button>
      </div>
    </div>}
  </div>
}
