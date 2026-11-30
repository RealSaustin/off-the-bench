/** Shared SVG paint for the glass look on charts. GlassDefs mounts once (main.tsx) and every chart points at its gradients
 *  by id, so there is no per-chart defs and no filters per bar. Sheen is a pointer-transparent highlight drawn over a bar. */
export function GlassDefs() {
  return (
    <svg width="0" height="0" aria-hidden focusable="false" style={{ position: 'absolute', width: 0, height: 0, overflow: 'hidden' }}>
      <defs>
        <linearGradient id="gl-sheen" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".3" />
          <stop offset=".1" stopColor="#fff" stopOpacity=".14" />
          <stop offset=".5" stopColor="#fff" stopOpacity=".03" />
          <stop offset="1" stopColor="#000" stopOpacity=".04" />
        </linearGradient>
        <linearGradient id="gl-sheen-h" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".3" />
          <stop offset=".45" stopColor="#fff" stopOpacity=".06" />
          <stop offset="1" stopColor="#000" stopOpacity=".1" />
        </linearGradient>
        <linearGradient id="gl-tag" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#5cbcff" stopOpacity=".95" />
          <stop offset="1" stopColor="#0090e8" stopOpacity=".85" />
        </linearGradient>
      </defs>
    </svg>
  )
}

/** Glossy highlight over one bar (same box as the bar) */
export function Sheen({ x, y, width, height, rx }: { x: number; y: number; width: number; height: number; rx?: number }) {
  return <rect x={x} y={y} width={width} height={height} rx={rx} fill="url(#gl-sheen)" className="gl-sheen" pointerEvents="none" aria-hidden />
}
