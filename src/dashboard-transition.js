import { flushSync } from 'react-dom'

export function transitionDashboard(update) {
  if (
    !document.startViewTransition ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    update()
    return
  }
  return document.startViewTransition(() => flushSync(update))
    .updateCallbackDone
}
