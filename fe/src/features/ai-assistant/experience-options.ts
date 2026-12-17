const experiences = [
  'Biển, đảo', 'Ẩm thực', 'Văn hóa, lịch sử', 'Tâm linh',
  'Thiên nhiên, sinh thái', 'Làng nghề, thủ công', 'Vui chơi, giải trí',
  'Nghỉ dưỡng, thư giãn', 'Check-in, chụp ảnh', 'Mua sắm',
]

/** UI priorities only: never exclude a category or claim catalog availability. */
export function experienceOptions(city = ''): string[] {
  const normalized = city.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase().trim()
  const secondary = normalized === 'da nang' ? 'Làng nghề, thủ công'
    : normalized === 'hue' ? 'Vui chơi, giải trí' : null
  return [...experiences.filter(label => label !== secondary), ...experiences.filter(label => label === secondary)]
}
