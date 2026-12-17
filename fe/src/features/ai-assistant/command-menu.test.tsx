import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TravelAssistantChatPanel } from './chat-panel'

function setup(hasItinerary=true) {
  const onSend=vi.fn()
  render(<TravelAssistantChatPanel quickChips={[]} messages={[]} busy={false} hasItinerary={hasItinerary} onSend={onSend} onReset={vi.fn()} />)
  return {user:userEvent.setup(),onSend,input:screen.getByRole('textbox',{name:'Nhập câu hỏi cho trợ lý AI'})}
}

describe('Slash command menu', () => {
  afterEach(cleanup)
  it('opens from plus and inserts the selected command without sending',async () => {
    const {user,input,onSend}=setup()
    await user.click(screen.getByRole('button',{name:'Thêm yêu cầu'}))
    expect(screen.getAllByRole('menuitem')).toHaveLength(12)
    await user.click(screen.getByRole('menuitem',{name:/^\/add /}))
    expect(input).toHaveValue('/add ')
    expect(input).toHaveFocus()
    expect(onSend).not.toHaveBeenCalled()
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })
  it('filters while typing slash and closes with Escape',async () => {
    const {user,input}=setup()
    await user.type(input,'/com')
    expect(screen.getAllByRole('menuitem')).toHaveLength(1)
    expect(screen.getByRole('menuitem',{name:/^\/compare /})).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })
  it('shows help locally and prevents missing or unknown command execution',async () => {
    const {user,input,onSend}=setup()
    await user.type(input,'/help{Enter}')
    expect(screen.getByRole('menu',{name:'Lệnh được hỗ trợ'})).toBeInTheDocument()
    expect(onSend).not.toHaveBeenCalled()
    await user.clear(input);await user.type(input,'/add{Enter}')
    expect(screen.getByRole('alert')).toHaveTextContent('Nhập thêm nội dung')
    await user.clear(input);await user.type(input,'/unknown{Enter}')
    expect(screen.getByRole('alert')).toHaveTextContent('Chọn một lệnh')
    expect(onSend).not.toHaveBeenCalled()
  })
  it('keeps plan-only actions unavailable before creation and dispatches valid detail text',async () => {
    const {user,input,onSend}=setup(false)
    await user.click(screen.getByRole('button',{name:'Thêm yêu cầu'}))
    expect(screen.getByRole('menuitem',{name:/^\/edit /})).toBeDisabled()
    await user.type(input,'/detail Mỹ Khê{Enter}')
    expect(onSend).toHaveBeenCalledWith('/detail Mỹ Khê')
  })
})
