import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TravelAssistantChatPanel } from './chat-panel'

function setup() {
  const onSend = vi.fn().mockResolvedValue(undefined)
  render(<TravelAssistantChatPanel quickChips={[]} messages={[{ id: 'ready', role: 'assistant', text: 'Lịch đã sẵn sàng.', createdAt: 1 }]} busy={false} hasItinerary onSend={onSend} onReset={vi.fn()} />)
  return { user: userEvent.setup(), onSend }
}

describe('Itinerary refinements', () => {
  afterEach(cleanup)
  it('sends a read-only proposal for a selected dining need', async () => {
    const { user, onSend } = setup()
    await user.click(screen.getByRole('button', { name: 'Đề xuất thêm hải sản' }))
    expect(onSend).toHaveBeenCalledWith(expect.stringContaining('Đề xuất thêm một quán ăn'))
    expect(onSend).toHaveBeenCalledWith(expect.stringContaining('áp dụng nếu phù hợp'))
  })

  it('puts Other in the main composer and clears it after sending', async () => {
    const { user, onSend } = setup()
    await user.click(screen.getByRole('button', { name: 'Khác: Bạn muốn bổ sung ăn uống gì?' }))
    const input = screen.getByRole('textbox', { name: 'Nhập câu hỏi cho trợ lý AI' })
    expect(input).toHaveFocus()
    expect(screen.getByRole('button', { name: 'Bỏ câu hỏi khác' })).toBeInTheDocument()
    await user.type(input, 'mì Quảng')
    await user.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }))
    expect(onSend).toHaveBeenCalledWith(expect.stringContaining('một quán ăn mì Quảng'))
    expect(onSend).toHaveBeenCalledWith(expect.stringContaining('áp dụng nếu phù hợp'))
    expect(screen.queryByRole('button', { name: 'Bỏ câu hỏi khác' })).not.toBeInTheDocument()
  })
})
