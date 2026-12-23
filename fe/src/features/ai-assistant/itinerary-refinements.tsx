import { Plus } from 'lucide-react'
import { useState } from 'react'
import { experienceOptions, extraHoiAnExperiences, hoiAnExperiences } from './experience-options'
import { suggestionChipClass } from './suggestion-styles'

interface Props {
  city?: string
  disabled: boolean
  onSuggest: (message: string) => void
  onOther: (question: string) => void
}

const groups = [
  { question: 'Bạn muốn thêm trải nghiệm nào vào lịch?', prefix: 'một điểm tham quan', options: experienceOptions() },
  { question: 'Bạn muốn bổ sung ăn uống gì?', prefix: 'một quán ăn', options: ['Hải sản', 'Món địa phương', 'Món chay', 'Cà phê'] },
]

export function ItineraryRefinements({ city, disabled, onSuggest, onOther }: Props) {
  const [showAll, setShowAll] = useState(false)
  const isHoiAn = city?.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase() === 'hoi an'
  const options = isHoiAn
    ? [...hoiAnExperiences.slice(0, 3), ...(showAll ? extraHoiAnExperiences : []), hoiAnExperiences[3]]
    : experienceOptions(city).slice(0, showAll ? undefined : 4)
  return (
    <section aria-label="Bổ sung trải nghiệm cho lịch trình" className="mt-5 space-y-5 bg-white py-1">
      {groups.map((group, index) => (
        <div key={group.question} className="space-y-3">
          <p className="text-base font-semibold leading-6 text-brand-navy">{group.question}</p>
          <div className="flex flex-wrap gap-x-2.5 gap-y-2">
            {[...(index === 0 ? options : group.options), 'Khác'].map(option => (
              <button key={option} type="button" disabled={disabled}
                aria-label={option === 'Khác' ? `Khác: ${group.question}` : `Đề xuất thêm ${option.toLowerCase()}`}
                className={isHoiAn && index === 0 && option === hoiAnExperiences[3] ? `${suggestionChipClass} min-w-0 basis-[calc(100%-8rem)]` : suggestionChipClass}
                onClick={() => option === 'Khác' ? onOther(group.question) : onSuggest(`Đề xuất thêm ${option === 'Ẩm thực' ? 'một quán ăn' : group.prefix} về ${option.toLowerCase()} vào lịch trình hiện tại, áp dụng nếu phù hợp. Giữ các ràng buộc đã chốt và kiểm tra khung giờ trước khi đề xuất.`)}>
                <Plus size={24} strokeWidth={1.3} className="shrink-0" />{option}
              </button>
            ))}
          </div>
          {index === 0 && (
            <button type="button" disabled={disabled} aria-expanded={showAll}
              className="text-[11px] font-medium text-[#1E3A5F] underline underline-offset-2"
              onClick={() => setShowAll(current => !current)}>
              {showAll ? 'Thu gọn' : 'Xem thêm trải nghiệm'}
            </button>
          )}
        </div>
      ))}
      <p className="text-[11px] leading-4 text-slate-500">AI có thể sắp xếp lại lịch theo trải nghiệm mới trong giờ bạn đã chọn. Nếu chưa chốt giờ, AI ưu tiên giữ các điểm cũ. Tự áp dụng sau khi kiểm tra lịch hợp lệ.</p>
    </section>
  )
}
