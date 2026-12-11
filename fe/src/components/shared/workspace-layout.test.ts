import { describe, expect, it } from 'vitest'
import { workspacePaneClass } from './workspace-layout'

describe('workspacePaneClass', () => {
  it('hides pane on desktop (lg:hidden) when desktopOpen is false even if mobileActive is true', () => {
    expect(workspacePaneClass({ mobileActive: true, desktopOpen: false })).toBe(
      'block lg:hidden min-h-0',
    )
  })

  it('shows pane on both breakpoints when mobileActive and desktopOpen are true', () => {
    expect(workspacePaneClass({ mobileActive: true, desktopOpen: true })).toBe(
      'block lg:block min-h-0',
    )
  })

  it('shows pane only on desktop when mobileActive is false and desktopOpen is true', () => {
    expect(workspacePaneClass({ mobileActive: false, desktopOpen: true })).toBe(
      'hidden lg:block min-h-0',
    )
  })

  it('hides pane on both breakpoints when mobileActive and desktopOpen are false', () => {
    expect(workspacePaneClass({ mobileActive: false, desktopOpen: false })).toBe(
      'hidden lg:hidden min-h-0',
    )
  })

  it('supports flex display mode and custom className without injecting base min-h-0', () => {
    expect(
      workspacePaneClass({
        mobileActive: true,
        display: 'flex',
        className: 'min-h-[540px] flex-col lg:min-h-0',
      }),
    ).toBe('flex lg:flex min-h-[540px] flex-col lg:min-h-0')

    expect(
      workspacePaneClass({
        mobileActive: false,
        display: 'flex',
        className: 'min-h-[540px]',
      }),
    ).toBe('hidden lg:flex min-h-[540px]')
  })
})
