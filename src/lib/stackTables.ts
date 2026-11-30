/**
 * Phones get stacked rows for wide tables. Any <table class="tbl tbl-stack"> has its header text copied onto each cell
 * as data-label, and the cell under a header named in data-key-label (e.g. "PTS|YDS") marked data-key, so CSS can show
 * the row as a name line, the key number large on the right, and the other cells as labeled tiles. Desktop is untouched.
 */
function label(table: HTMLTableElement) {
  const head = table.tHead?.rows[table.tHead.rows.length - 1]
  if (!head) return
  const names: string[] = []
  for (const c of Array.from(head.cells)) for (let k = 0; k < (c.colSpan || 1); k++) names.push((c.textContent ?? '').trim())
  const keys = (table.dataset.keyLabel ?? '').split('|').filter(Boolean)
  const keyIdx = names.findIndex(n => keys.includes(n))
  for (const body of Array.from(table.tBodies)) for (const row of Array.from(body.rows)) {
    let i = 0
    for (const cell of Array.from(row.cells)) {
      const n = cell.colSpan > 1 ? '' : names[i] ?? ''
      if (n && cell.dataset.label !== n) cell.dataset.label = n
      else if (!n && cell.dataset.label) delete cell.dataset.label
      if (i === keyIdx && i > 0 && cell.colSpan === 1) { if (cell.dataset.key === undefined) cell.dataset.key = '' }
      else if (cell.dataset.key !== undefined) delete cell.dataset.key
      i += cell.colSpan || 1
    }
  }
}

export function startStackTables() {
  if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return
  let queued = false
  const run = () => { queued = false; document.querySelectorAll<HTMLTableElement>('table.tbl-stack').forEach(label) }
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(run) } }
  new MutationObserver(queue).observe(document.body, { childList: true, subtree: true, characterData: true })
  queue()
}
