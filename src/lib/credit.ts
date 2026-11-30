/** Drops a news outlet's reporter credit from injury notes for display, e.g. ", Shams Charania of ESPN reports." -> ".". The stored note is unchanged. */
export function dropOutletCredit(s: string): string
export function dropOutletCredit(s: string | undefined): string | undefined
export function dropOutletCredit(s: string | undefined): string | undefined {
  if (!s) return s
  return s
    .replace(/,?\s*(?:per|according to)?\s*(?:[A-Z][\w.'’-]*\s+){1,4}of ESPN(?:\.com)?(?:\s+(?:reports|reported|report))?(?=\s*[.;)]|\s*$)/g, '')
    .replace(/,?\s*(?:per|according to)\s+ESPN(?:\.com)?(?:'s\s+(?:[A-Z][\w.'’-]*\s*){1,4})?(?=\s*[.;)]|\s*$)/g, '')
    .replace(/\s*\((?:per\s+)?ESPN(?:\.com)?\)/g, '')
}
