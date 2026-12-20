import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Card, EmptyState, ErrorState, Feedback, FormField, LoadingState, PageHeader } from '@/components/common'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useMyPreference, usePreferenceOptions } from '@/hooks/data'
import { currency, errorMessage } from '@/lib/utils'
import { api } from '@/services/api/client'
import { queryKeys } from '@/services/query-keys'
import { useSession } from '@/stores/session'

const preferenceStyles = [
  { value: 'Tiết kiệm', label: 'Tiết kiệm' },
  { value: 'Cân bằng', label: 'Cân bằng' },
  { value: 'Thoải mái', label: 'Thoải mái' },
  { value: 'Nghỉ dưỡng', label: 'Nghỉ dưỡng' },
  { value: 'CULTURE_AND_FOOD', label: 'Văn hóa & ẩm thực' },
]

const preferenceTransports = [
  { value: 'Máy bay', label: 'Máy bay' },
  { value: 'Ô tô', label: 'Ô tô' },
  { value: 'Tàu hỏa', label: 'Tàu hỏa' },
  { value: 'Xe máy', label: 'Xe máy' },
  { value: 'WALKING', label: 'Đi bộ' },
]

const includeCurrentOption = (
  options: Array<{ value: string; label: string }>,
  current: string,
) =>
  options.some(option => option.value === current) || !current
    ? options
    : [{ value: current, label: current }, ...options]

export function PreferencesPage() {
  const user = useSession(s => s.user)
  const queryClient = useQueryClient()
  const { data, isLoading, error } = useMyPreference()
  const options = usePreferenceOptions()
  const [edit, setEdit] = useState(false)
  const [selectedCategories, setSelectedCategories] = useState<string[]>([])
  const [selectedTopics, setSelectedTopics] = useState<string[]>([])
  const [budget, setBudget] = useState(6000000)
  const [style, setStyle] = useState('Cân bằng')
  const [transport, setTransport] = useState('Máy bay')
  const [destinations, setDestinations] = useState('')
  const [message, setMessage] = useState('')
  const [clearOpen, setClearOpen] = useState(false)

  const startEdit = () => {
    setSelectedCategories((data?.preference?.categories ?? []).map(item => item.code))
    setSelectedTopics((data?.preference?.topics ?? []).map(item => item.code))
    setBudget(data?.preference?.budget ?? 6000000)
    setStyle(data?.preference?.style ?? 'Cân bằng')
    setTransport(data?.preference?.transport ?? 'Máy bay')
    setDestinations((data?.preference?.destinations ?? []).join(', '))
    setMessage('')
    setEdit(true)
  }

  const toggle = (code: string, selected: string[], update: (values: string[]) => void) => {
    update(selected.includes(code) ? selected.filter(value => value !== code) : [...selected, code])
  }

  if (isLoading || options.isLoading) return <LoadingState />
  if (error || options.error) {
    return (
      <div className="container-app section-pad">
        <ErrorState message={errorMessage(error ?? options.error)} />
      </div>
    )
  }

  const preference = data?.preference
  const availableCategories = options.data?.categories ?? []
  const availableTopics = options.data?.topics ?? []
  const preferenceCategories = preference?.categories ?? []
  const preferenceTopics = preference?.topics ?? []
  const preferenceDestinations = preference?.destinations ?? []

  return (
    <div className="container-app section-pad">
      <PageHeader
        title="Sở thích du lịch"
        description="Chọn loại địa điểm và chủ đề đang có trong danh mục."
        actions={!edit && <Button onClick={startEdit}>Chỉnh sửa</Button>}
      />
      <Card className="max-w-3xl p-6">
        {edit ? (
          <form
            className="grid gap-5"
            onSubmit={async event => {
              event.preventDefault()
              try {
                await api.savePreference(user?.id ?? '', {
                  categoryCodes: selectedCategories,
                  topicCodes: selectedTopics,
                  budget,
                  style,
                  transport,
                  destinations: destinations
                    .split(',')
                    .map(value => value.trim())
                    .filter(Boolean),
                })
                await queryClient.invalidateQueries({ queryKey: queryKeys.myPreference(user?.id) })
                setEdit(false)
                setMessage('Đã lưu sở thích.')
              } catch (cause) {
                setMessage(errorMessage(cause))
              }
            }}
          >
            <fieldset>
              <legend className="mb-3 text-sm font-semibold">Loại địa điểm</legend>
              <div className="flex flex-wrap gap-2">
                {availableCategories.map(item => (
                  <label
                    key={item.code}
                    className={
                      'cursor-pointer rounded-full border px-3 py-2 text-sm '
                      + (selectedCategories.includes(item.code)
                        ? 'border-[#1E3A5F] bg-[#EAF0F6] text-[#1E3A5F]'
                        : 'border-slate-200')
                    }
                  >
                    <input
                      className="sr-only"
                      type="checkbox"
                      checked={selectedCategories.includes(item.code)}
                      onChange={() => toggle(item.code, selectedCategories, setSelectedCategories)}
                    />
                    {item.name}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="mb-3 text-sm font-semibold">Chủ đề</legend>
              <div className="flex flex-wrap gap-2">
                {availableTopics.map(item => (
                  <label
                    key={item.code}
                    className={
                      'cursor-pointer rounded-full border px-3 py-2 text-sm '
                      + (selectedTopics.includes(item.code)
                        ? 'border-[#1E3A5F] bg-[#EAF0F6] text-[#1E3A5F]'
                        : 'border-slate-200')
                    }
                  >
                    <input
                      className="sr-only"
                      type="checkbox"
                      checked={selectedTopics.includes(item.code)}
                      onChange={() => toggle(item.code, selectedTopics, setSelectedTopics)}
                    />
                    {item.name}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Ngân sách tham khảo (VND)">
                <input
                  type="number"
                  min="0"
                  step="100000"
                  value={budget}
                  onChange={event => setBudget(Number(event.target.value))}
                />
              </FormField>
              <FormField label="Phong cách">
                <select value={style} onChange={event => setStyle(event.target.value)}>
                  {includeCurrentOption(preferenceStyles, style).map(option => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              </FormField>
              <FormField label="Phương tiện">
                <select value={transport} onChange={event => setTransport(event.target.value)}>
                  {includeCurrentOption(preferenceTransports, transport).map(option => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              </FormField>
              <FormField label="Điểm đến yêu thích" hint="Ngăn cách bằng dấu phẩy">
                <input value={destinations} onChange={event => setDestinations(event.target.value)} />
              </FormField>
            </div>
            <Feedback message={message} kind="error" />
            <div className="flex gap-2">
              <Button>Lưu sở thích</Button>
              <Button type="button" variant="secondary" onClick={() => setEdit(false)}>
                Hủy
              </Button>
            </div>
          </form>
        ) : preference ? (
          <div className="grid gap-5">
            <div>
              <h2 className="text-sm font-semibold">Loại địa điểm</h2>
              <div className="mt-2 flex flex-wrap gap-2">
                {preferenceCategories.map(item => (
                  <span key={item.code} className="rounded-full bg-[#EAF0F6] px-3 py-1 text-sm text-[#1E3A5F]">
                    {item.name}
                  </span>
                ))}
              </div>
            </div>
            <div>
              <h2 className="text-sm font-semibold">Chủ đề</h2>
              <div className="mt-2 flex flex-wrap gap-2">
                {preferenceTopics.map(item => (
                  <span key={item.code} className="rounded-full bg-[#EAF0F6] px-3 py-1 text-sm text-[#1E3A5F]">
                    {item.name}
                  </span>
                ))}
              </div>
            </div>
            <p className="text-sm"><strong>Ngân sách:</strong> {currency(preference.budget)}</p>
            <p className="text-sm"><strong>Phong cách:</strong> {preference.style}</p>
            <p className="text-sm"><strong>Phương tiện:</strong> {preference.transport}</p>
            <p className="text-sm">
              <strong>Điểm đến:</strong> {preferenceDestinations.join(', ') || 'Chưa chọn'}
            </p>
            <Feedback message={message} />
            <Button variant="danger" className="w-fit" onClick={() => setClearOpen(true)}>
              Xóa toàn bộ sở thích
            </Button>
          </div>
        ) : (
          <EmptyState
            title="Chưa có sở thích"
            description="Thêm vài lựa chọn để nhận gợi ý phù hợp hơn."
            action={<Button onClick={startEdit}>Thêm sở thích</Button>}
          />
        )}
      </Card>

      <ConfirmDialog
        open={clearOpen}
        onOpenChange={setClearOpen}
        title="Xóa toàn bộ sở thích?"
        description="Các lựa chọn category và topic sẽ được xóa."
        cancelLabel="Quay lại"
        confirmLabel="Xóa toàn bộ sở thích"
        onConfirm={async () => {
          try {
            await api.clearPreference(user?.id ?? '')
            await queryClient.invalidateQueries({ queryKey: queryKeys.myPreference(user?.id) })
            setClearOpen(false)
            setMessage('Đã xóa toàn bộ sở thích.')
          } catch (cause) {
            setMessage(errorMessage(cause))
          }
        }}
      />
    </div>
  )
}
