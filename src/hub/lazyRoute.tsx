/* eslint-disable @typescript-eslint/no-explicit-any */
import { Component, createElement, lazy, useState, type ComponentType, type ReactNode } from 'react'
import { Link } from 'react-router-dom'

const RELOAD_KEY = 'otb-chunk-reload'

/** Dynamic import that reloads the page once if a deploy left this client with a stale chunk URL. */
function lazyLoad<T extends { default: ComponentType<any> }>(loader: () => Promise<T>) {
  return lazy(async () => {
    try {
      const m = await loader()
      try { sessionStorage.removeItem(RELOAD_KEY) } catch { /* private mode */ }
      return m
    } catch (err) {
      try {
        const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0)
        if (!last || Date.now() - last > 15_000) {
          sessionStorage.setItem(RELOAD_KEY, String(Date.now()))
          location.reload()
          return new Promise<T>(() => { /* wait for reload */ })
        }
      } catch { /* private mode */ }
      throw err
    }
  })
}

/** A failed lazy route or render must never leave a black main column with no way back. */
export class RouteErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, { err: Error | null }> {
  state: { err: Error | null } = { err: null }
  static getDerivedStateFromError(err: Error) { return { err } }
  componentDidUpdate(prev: { resetKey?: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.err) this.setState({ err: null })
  }
  render() {
    if (!this.state.err) return this.props.children
    return (
      <div className="panel mx-0 mt-2 p-6 text-soft" data-testid="route-error">
        <p className="font-semibold text-bone">This game could not be opened.</p>
        <p className="mt-1 text-[13px]">The page failed to load. You can try again, or go back to scores.</p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="button" className="btn" onClick={() => { this.setState({ err: null }); location.reload() }}>Try again</button>
          <Link className="text-brand underline" to="/scores">Back to scores</Link>
        </div>
      </div>
    )
  }
}

/** Dynamic import that reloads the page once if a deploy left this client with a stale chunk URL. `preload()` fetches it ahead of time;
 *  once loaded, the page renders directly instead of through React.lazy, so it never suspends (a suspended route waits out React's
 *  300 ms fallback throttle even when the code is already here). */
export function lazyRoute<T extends { default: ComponentType<any> }>(loader: () => Promise<T>) {
  let mod: T | undefined
  let p: Promise<T> | undefined
  const load = () => (p ??= loader().then(m => (mod = m), e => { p = undefined; throw e }))
  const Lazy = lazyLoad(load)
  // Decided once per mount, so a page that mounted through lazy never swaps component type (and loses its state) mid-visit
  const Route = (props: any) => { const [direct] = useState(() => !!mod); return direct && mod ? createElement(mod.default, props) : createElement(Lazy, props) }
  Route.preload = () => load().then(() => undefined)
  return Route
}
