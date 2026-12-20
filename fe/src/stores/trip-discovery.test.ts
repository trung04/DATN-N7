import { beforeEach, describe, expect, it } from 'vitest'
import { useTripDraftStore } from './trip-draft'
import { useTripDiscoveryStore } from './trip-discovery'

describe('Trip discovery lifecycle', () => {
  beforeEach(() => { useTripDraftStore.getState().clearDraft(); sessionStorage.clear() })
  const seed = () => {
    useTripDiscoveryStore.getState().syncScope('guest:new')
    useTripDiscoveryStore.getState().addTurn({ id: 'result', query: 'Món ăn', message: 'Found', pois: [], degraded: false }, 'search', 'discovery-conversation')
    useTripDiscoveryStore.getState().selectPoi('place-1')
  }
  it.each(['clearDraft', 'initBlankAiDraft', 'resetChatSession'] as const)('%s clears result history, markers and conversation IDs from persisted state', action => {
    seed()
    if (action === 'initBlankAiDraft') useTripDraftStore.getState().initBlankAiDraft('guest')
    else useTripDraftStore.getState()[action]()
    expect(useTripDiscoveryStore.getState()).toMatchObject({ turns: [], activeId: null, selectedId: null, visible: false, conversationIds: {}, visibleCounts: {} })
    const persisted = JSON.parse(sessionStorage.getItem('smarttravel.trip-discovery') ?? '{}')
    expect(persisted.state.turns).toEqual([])
    expect(persisted.state.conversationIds).toEqual({})
  })
})
