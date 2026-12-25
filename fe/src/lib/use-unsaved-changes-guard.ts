import { useContext, useEffect } from 'react'
import { UNSAFE_DataRouterContext, useBlocker } from 'react-router'

export interface UnsavedChangesBlocker {
  state: 'unblocked' | 'blocked' | 'proceeding'
  proceed: () => void
  reset: () => void
}

function useActiveDataRouterBlocker(
  shouldBlock: () => boolean,
): UnsavedChangesBlocker {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      shouldBlock() &&
      (currentLocation.pathname !== nextLocation.pathname ||
        currentLocation.search !== nextLocation.search),
  )

  return {
    state: blocker.state,
    proceed: () => {
      if (blocker.state === 'blocked') blocker.proceed()
    },
    reset: () => {
      if (blocker.state === 'blocked') blocker.reset()
    },
  }
}

export function useUnsavedChangesGuard(
  when: boolean,
  liveCheck?: () => boolean,
  blockNavigation = true,
): UnsavedChangesBlocker {
  const dataRouterContext = useContext(UNSAFE_DataRouterContext)

  useEffect(() => {
    if (!when) return
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (liveCheck && !liveCheck()) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [liveCheck, when])

  if (!dataRouterContext) {
    return {
      state: 'unblocked',
      proceed: () => undefined,
      reset: () => undefined,
    }
  }

  // Hook order is stable because a component tree is either mounted inside a DataRouter or not.
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return useActiveDataRouterBlocker(() => blockNavigation && (liveCheck ? liveCheck() : when))
}
