import { describe, expect, it } from 'vitest'
import { displayChatMessage } from './chat-message-display'

describe('Preset message presentation', () => {
  it('shows a natural request without execution instructions', () => {
    expect(displayChatMessage('Đề xuất thêm một điểm tham quan về ngắm cảnh vào lịch trình hiện tại, áp dụng nếu phù hợp. Giữ các ràng buộc đã chốt và kiểm tra khung giờ trước khi đề xuất.'))
      .toBe('Thêm trải nghiệm ngắm cảnh vào lịch giúp tôi nhé.')
  })
  it('preserves the meaning of proposal-only presets', () => {
    expect(displayChatMessage('Đề xuất thêm một quán ăn về món địa phương vào lịch trình hiện tại, chưa áp dụng. Giữ các điểm đang có và kiểm tra khung giờ trước khi đề xuất.'))
      .toBe('Gợi ý thêm một quán món địa phương vào lịch giúp tôi, chưa thay đổi lịch nhé.')
  })
  it('does not rewrite free text or silently drop extra constraints', () => {
    const message='Thêm chùa vào ngày 2, giữ ngày 1.'
    expect(displayChatMessage(message)).toBe(message)
    const custom='Đề xuất thêm một điểm tham quan về ngắm cảnh vào lịch trình hiện tại, áp dụng nếu phù hợp. Giữ các ràng buộc đã chốt và kiểm tra khung giờ trước khi đề xuất. Không đi núi.'
    expect(displayChatMessage(custom)).toBe(custom)
  })
})
