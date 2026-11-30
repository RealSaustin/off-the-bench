import { useEffect, useState, type RefObject } from 'react'

/**
 * True when `ref` intersects the viewport and the document is visible.
 * Starts true so a first paint does not flatten the 3D stage.
 */
export function useOnScreen(ref: RefObject<Element | null>, rootMargin = '120px') {
  const [on, setOn] = useState(true)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let ioOn = true
    const apply = () => setOn(ioOn && (typeof document === 'undefined' || !document.hidden))
    const io = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(([e]) => { ioOn = e.isIntersecting; apply() }, { rootMargin, threshold: 0 })
    io?.observe(el)
    document.addEventListener('visibilitychange', apply)
    apply()
    return () => { io?.disconnect(); document.removeEventListener('visibilitychange', apply) }
  }, [ref, rootMargin])
  return on
}
