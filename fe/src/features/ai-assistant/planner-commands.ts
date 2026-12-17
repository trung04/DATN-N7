export const plannerCommands = [
  { name: '/search', description: 'Tìm kiếm địa điểm', example: 'Bãi biển đẹp ở Đà Nẵng', needsPlan: false, needsText: true },
  { name: '/recommend', description: 'Gợi ý địa điểm phù hợp', example: 'Nơi yên tĩnh, gần biển ở Đà Nẵng', needsPlan: false, needsText: true },
  { name: '/plan', description: 'Tạo lịch trình du lịch mới', example: 'Đà Nẵng 2 ngày', needsPlan: false, needsText: true },
  { name: '/edit', description: 'Chỉnh sửa lịch trình hiện tại', example: 'Ngày 2 tham quan từ 9h đến 18h', needsPlan: true, needsText: true },
  { name: '/add', description: 'Thêm địa điểm hoặc trải nghiệm', example: 'Chùa Linh Ứng vào ngày 1', needsPlan: true, needsText: true },
  { name: '/remove', description: 'Bỏ địa điểm khỏi lịch', example: 'Điểm đầu tiên ngày 1', needsPlan: true, needsText: true },
  { name: '/replace', description: 'Thay địa điểm trong lịch', example: 'Điểm đầu ngày 1 bằng một điểm tâm linh', needsPlan: true, needsText: true },
  { name: '/optimize', description: 'Tối ưu lại tuyến đường', example: 'Ngày 2', needsPlan: true, needsText: false },
  { name: '/compare', description: 'So sánh các địa điểm', example: 'Mỹ Khê và Mân Thái', needsPlan: false, needsText: true },
  { name: '/detail', description: 'Xem thông tin địa điểm', example: 'Địa điểm đầu tiên ngày 1', needsPlan: false, needsText: true },
  { name: '/summarize', description: 'Tóm tắt lịch trình hiện tại', example: '', needsPlan: true, needsText: false },
  { name: '/help', description: 'Xem hướng dẫn các lệnh', example: '', needsPlan: false, needsText: false },
] as const

export type PlannerCommand = (typeof plannerCommands)[number]

export function matchingCommands(text: string) {
  const query = /^\/([^\s]*)$/.exec(text.trim())?.[1]?.toLowerCase() ?? ''
  return plannerCommands.filter(command => command.name.slice(1).startsWith(query))
}

export function resolvePlannerCommand(text: string, hasPlan: boolean):
  { kind: 'plain' } | { kind: 'help' } | { kind: 'error'; message: string } | { kind: 'message'; message: string } {
  if (!text.trimStart().startsWith('/')) return { kind: 'plain' }
  const match = /^\/(\S+)\s*([\s\S]*)$/.exec(text.trim())
  const name = match?.[1]?.toLowerCase()
  const command = plannerCommands.find(item => item.name === `/${name === 'recommendation' ? 'recommend' : name}`)
  if (!command) return { kind: 'error', message: 'Chọn một lệnh bên trên hoặc nhập yêu cầu bằng lời nhé.' }
  if (command.name === '/help') return { kind: 'help' }
  if (command.needsPlan && !hasPlan) return { kind: 'error', message: 'Bạn cần tạo hoặc mở một lịch trình trước khi dùng lệnh này.' }
  const content = match?.[2]?.trim() ?? ''
  if (command.needsText && !content) return { kind: 'error', message: `Nhập thêm nội dung, ví dụ: ${command.name} ${command.example}` }
  return { kind: 'message', message: `${command.name}${content ? ` ${content}` : ''}` }
}
