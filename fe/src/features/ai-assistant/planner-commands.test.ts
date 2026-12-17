import { describe, expect, it } from 'vitest'
import { matchingCommands, plannerCommands, resolvePlannerCommand } from './planner-commands'

describe('Planner command input', () => {
  it('accepts recommendation as an alias of recommend', () => {
    expect(resolvePlannerCommand('/recommendation biển', false)).toEqual({kind: 'message', message: '/recommend biển'})
  })
  it('lists and filters the supported commands', () => {
    expect(matchingCommands('/')).toHaveLength(12)
    expect(matchingCommands('/').slice(0,3).map(c => c.name)).toEqual(['/search','/recommend','/plan'])
    expect(matchingCommands('/com').map(c => c.name)).toEqual(['/compare'])
    expect(matchingCommands('/unknown')).toEqual([])
  })
  it('never dispatches unknown or incomplete commands', () => {
    for (const text of ['/', '/unknown', '/add', '/replace']) expect(resolvePlannerCommand(text, true).kind).toBe('error')
    expect(resolvePlannerCommand('/remove Điểm đầu ngày 1', false).kind).toBe('error')
  })
  it('preserves arguments and restrictions when converting to the existing chat flow', () => {
    const result=resolvePlannerCommand('/add Chùa Linh Ứng vào ngày 2, giữ ngày 1',true)
    expect(result).toEqual({kind:'message',message:'/add Chùa Linh Ứng vào ngày 2, giữ ngày 1'})
    expect(resolvePlannerCommand('Thêm một ngôi chùa',true)).toEqual({kind:'plain'})
    expect(resolvePlannerCommand('/help',false)).toEqual({kind:'help'})
    expect(plannerCommands.every(c => c.description.length > 0)).toBe(true)
  })
})
