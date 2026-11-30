/** Compact red-zone label. Pulse is CSS and turns off under prefers-reduced-motion. */
export function RedZonePill({ className = '', sizer = false }: { className?: string; sizer?: boolean }) {
  return (
    <span
      className={`rz-pill${className ? ` ${className}` : ''}`}
      {...(sizer ? { 'aria-hidden': true } : { 'data-testid': 'red-zone-pill', 'aria-label': 'Red zone' })}
    >RED ZONE</span>
  )
}
