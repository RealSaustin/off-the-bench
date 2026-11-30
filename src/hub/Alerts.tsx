import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { SPORT_LABEL, SPORTS, isFootball, type HubGame, type Sport } from './espn'
import { favList, useFavs } from './favorites'
import { disablePush, enablePush, isReminded, sendTest, toggleReminder, updatePrefs, usePush, type PushState, type ScoreMode } from './push'

/** Calendar file for a reminder 30 minutes before the start (fallback where push is not available) */
export function reminderHref(g: HubGame): string {
  const t = new Date(g.start), end = new Date(t.getTime() + 3.5 * 3600e3)
  const z = (x: Date) => x.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Off the Bench//EN', 'BEGIN:VEVENT', `UID:${g.sport}-${g.id}@offthebench`, `DTSTAMP:${z(new Date())}`, `DTSTART:${z(t)}`, `DTEND:${z(end)}`,
    `SUMMARY:${g.away.abbr} at ${g.home.abbr}`, g.venue ? `LOCATION:${g.venue}` : '', 'BEGIN:VALARM', 'TRIGGER:-PT30M', 'ACTION:DISPLAY', `DESCRIPTION:${g.away.abbr} at ${g.home.abbr}`, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].filter(Boolean).join('\r\n')
  return `data:text/calendar;charset=utf-8,${encodeURIComponent(ics)}`
}

const ShareIcon = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-label="Share" className="mx-0.5 inline -translate-y-px"><path d="M12 3v12M8 7l4-4 4 4M5 11v8a2 2 0 002 2h10a2 2 0 002-2v-8" /></svg>
const Bell = ({ off }: { off?: boolean }) => <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden className="shrink-0"><path d="M12 2.5a6.5 6.5 0 0 0-6.5 6.5v4.2L3.6 16.4c-.4.7.1 1.6.9 1.6h15c.8 0 1.3-.9.9-1.6l-1.9-3.2V9A6.5 6.5 0 0 0 12 2.5zM9.4 19.5a2.7 2.7 0 0 0 5.2 0z" />{off && <path d="M3 3l18 18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />}</svg>

function Sheet({ onClose, children, testid }: { onClose: () => void; children: ReactNode; testid: string }) {
  // portaled to <body> so no transformed parent (game header, cards) can trap it under the tab bar
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/60 sm:items-center" onClick={onClose} role="dialog" aria-modal="true">
      <div className="w-full max-w-[440px] rounded-t-[22px] border border-white/[.08] bg-[#14171c] p-5 pb-[max(20px,env(safe-area-inset-bottom))] sm:rounded-[22px]" onClick={e => e.stopPropagation()} data-testid={testid}>
        {children}
        <button type="button" onClick={onClose} className="mt-4 w-full rounded-full bg-white/[.07] py-2.5 text-[14px] font-semibold text-soft">Close</button>
      </div>
    </div>,
    document.body,
  )
}

/** iPhone and iPad only get web push from a Home Screen app (iOS 16.4+), so this replaces a button that could not work */
export function InstallForAlerts({ onClose, g }: { onClose: () => void; g?: HubGame }) {
  return (
    <Sheet onClose={onClose} testid="a2hs-sheet">
      <div className="flex items-center gap-3">
        <img src="./brand/apple-touch-icon-180.png" alt="" width={44} height={44} className="rounded-[11px]" />
        <div className="text-[17px] font-bold leading-tight text-bone">Add to Home Screen to get alerts</div>
      </div>
      <p className="mt-2 text-[13.5px] leading-snug text-mute">iPhone only sends game alerts to apps on your Home Screen.</p>
      <ol className="mt-3 space-y-2 text-[14px] text-soft">
        <li className="flex gap-2.5"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand text-[12px] font-bold text-black">1</span><span>In Safari, tap <ShareIcon /> <b className="text-bone">Share</b></span></li>
        <li className="flex gap-2.5"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand text-[12px] font-bold text-black">2</span><span>Choose <b className="text-bone">Add to Home Screen</b></span></li>
        <li className="flex gap-2.5"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand text-[12px] font-bold text-black">3</span><span>Open Off the Bench from your Home Screen and tap <b className="text-bone">Turn on alerts</b> in More</span></li>
      </ol>
      {g && <a href={reminderHref(g)} download={`${g.away.abbr}-at-${g.home.abbr}.ics`} className="mt-4 block text-center text-[13px] font-semibold text-brand">Or add this game to your calendar</a>}
    </Sheet>
  )
}

function BlockedHelp({ onClose, g }: { onClose: () => void; g?: HubGame }) {
  return (
    <Sheet onClose={onClose} testid="blocked-sheet">
      <div className="text-[17px] font-bold text-bone">Notifications are blocked</div>
      <p className="mt-2 text-[13.5px] leading-snug text-mute">You said no to notifications for this site earlier. To get alerts, allow them in your browser's site settings (the icon left of the address), or in Settings › Notifications › Off the Bench on iPhone, then come back.</p>
      {g && <a href={reminderHref(g)} download={`${g.away.abbr}-at-${g.home.abbr}.ics`} className="mt-4 block text-center text-[13px] font-semibold text-brand">Add this game to your calendar instead</a>}
    </Sheet>
  )
}

const pill = 'shrink-0 inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[14px] font-bold'
/** The game page reminder: real push where it can work, an honest state where it cannot, a calendar file as the fallback */
export function ReminderButton({ g }: { g: HubGame }) {
  const { state, busy, prefs } = usePush()
  useFavs()
  const [sheet, setSheet] = useState<'install' | 'blocked' | null>(null)
  const on = state === 'on' && prefs.games.some(x => x.sport === g.sport && x.id === g.id)
  const ics = (label: string) => <a href={reminderHref(g)} download={`${g.away.abbr}-at-${g.home.abbr}.ics`} className={`${pill} bg-[#eff3f4] text-[#0f1419] hover:bg-white`} data-testid="set-reminder" data-state={state}>{label}</a>
  if (state === 'unconfigured') return ics('Set reminder')
  if (state === 'unsupported') return ics('Add to calendar')
  const btn = (label: ReactNode, onClick: () => void, cls: string, st: string) => <button type="button" disabled={busy} onClick={onClick} className={`${pill} ${cls} disabled:opacity-60`} data-testid="set-reminder" data-state={st} aria-pressed={st === 'on'}>{label}</button>
  return (
    <>
      {state === 'needs-install' ? btn(<><Bell />Get alerts</>, () => setSheet('install'), 'bg-[#eff3f4] text-[#0f1419]', 'needs-install')
        : state === 'blocked' ? btn(<><Bell off />Alerts blocked</>, () => setSheet('blocked'), 'bg-white/[.08] text-mute', 'blocked')
        : on ? btn(<><span aria-hidden>✓</span>Reminder on</>, () => toggleReminder(g, false), 'bg-brand text-black', 'on')
        : btn(busy ? 'Turning on…' : 'Set reminder', async () => { const st = state === 'on' ? 'on' : await enablePush(); if (st === 'on') toggleReminder(g, true); else if (st === 'blocked') setSheet('blocked') }, 'bg-[#eff3f4] text-[#0f1419] hover:bg-white', 'off')}
      {sheet === 'install' && <InstallForAlerts g={g} onClose={() => setSheet(null)} />}
      {sheet === 'blocked' && <BlockedHelp g={g} onClose={() => setSheet(null)} />}
    </>
  )
}
/** Small line under the kickoff time when a starred team already covers this game */
export function TeamAlertNote({ g }: { g: HubGame }) {
  const { state, prefs } = usePush()
  useFavs()
  const fav = favList().some(t => t.sport === g.sport && (t.id === g.home.id || t.id === g.away.id))
  if (state !== 'on' || !fav || !prefs.alerts.start || isReminded(g)) return null
  return <div className="mt-0.5 text-[12px] font-semibold text-brand" data-testid="team-alert-note">★ Team alerts on</div>
}

function Toggle({ on, onChange, label, sub, testid }: { on: boolean; onChange: (v: boolean) => void; label: string; sub?: string; testid?: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-3 px-3.5 py-3" data-testid={testid}>
      <div className="min-w-0 flex-1"><div className="text-[14.5px] font-semibold text-bone">{label}</div>{sub && <div className="text-[12px] leading-snug text-mute">{sub}</div>}</div>
      <input type="checkbox" className="peer sr-only" checked={on} onChange={e => onChange(e.target.checked)} />
      <span className={`relative h-[26px] w-[44px] shrink-0 rounded-full transition-colors ${on ? 'bg-brand' : 'bg-white/[.14]'} peer-focus-visible:ring-2 peer-focus-visible:ring-brand/60`}><span className={`absolute top-[3px] h-5 w-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-[21px]' : 'translate-x-[3px]'}`} /></span>
    </label>
  )
}

const STATUS: Record<PushState, string> = {
  unconfigured: 'Game alerts are almost ready. For now, reminders save to your calendar.',
  unsupported: 'This browser cannot get push alerts. Reminders save to your calendar instead.',
  'needs-install': 'On iPhone, alerts work once Off the Bench is on your Home Screen.',
  blocked: 'Notifications are blocked for this site.',
  off: 'Get pinged when your teams start, score, make big plays and finish.',
  on: 'Alerts are on for this device.',
}
const SCORE_OPTS: { v: ScoreMode; label: string }[] = [{ v: 'all', label: 'Every score' }, { v: 'close', label: 'Lead changes + close late' }, { v: 'off', label: 'Off' }]

/** More › Game alerts: one switch, what to send, quiet hours, test */
export function AlertSettings() {
  const { state, busy, error, prefs } = usePush()
  useFavs()
  const [sheet, setSheet] = useState<'install' | 'blocked' | null>(null)
  const [note, setNote] = useState('')
  const teams = favList().length, a = prefs.alerts
  const setA = (p: Partial<typeof a>) => updatePrefs(x => ({ ...x, alerts: { ...x.alerts, ...p } }))
  const editable = state === 'on' || state === 'off'
  return (
    <section className="space-y-2.5" data-testid="alert-settings" data-state={state}>
      <div className="label">Game alerts</div>
      <div className="panel !rounded-[16px] p-3.5">
        <div className="flex items-start gap-3">
          <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-[10px] ${state === 'on' ? 'bg-brand text-black' : 'bg-white/[.05] text-brand'}`}><Bell off={state === 'blocked'} /></span>
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-bold text-bone">{state === 'on' ? 'Alerts on' : 'Game alerts'}</div>
            <div className="text-[12.5px] leading-snug text-mute" data-testid="alert-status">{STATUS[state]}</div>
            {state === 'on' && <div className="mt-1 text-[12px] text-soft">Following {teams} {teams === 1 ? 'team' : 'teams'} and {prefs.games.length} {prefs.games.length === 1 ? 'reminder' : 'reminders'}.{teams ? '' : ' Star teams below to follow them.'}</div>}
            {error && <div className="mt-1 text-[12px] text-warn">{error}</div>}
          </div>
        </div>
        {state === 'off' && <button type="button" disabled={busy} onClick={async () => { const st = await enablePush(); if (st === 'blocked') setSheet('blocked') }} className="btn btn-brand mt-3 w-full" data-testid="alerts-enable">{busy ? 'Turning on…' : 'Turn on alerts'}</button>}
        {state === 'needs-install' && <button type="button" onClick={() => setSheet('install')} className="btn btn-brand mt-3 w-full" data-testid="alerts-install">How to add to Home Screen</button>}
        {state === 'blocked' && <button type="button" onClick={() => setSheet('blocked')} className="mt-3 w-full rounded-full bg-white/[.07] py-2.5 text-[14px] font-semibold text-soft">How to allow notifications</button>}
        {state === 'on' && <div className="mt-3 flex items-center gap-3">
          <button type="button" onClick={async () => setNote(await sendTest())} className="rounded-full bg-white/[.08] px-4 py-2 text-[13px] font-semibold text-bone" data-testid="alerts-test">Send a test</button>
          <button type="button" disabled={busy} onClick={() => disablePush()} className="text-[13px] font-semibold text-mute underline-offset-2 hover:underline" data-testid="alerts-disable">Turn off</button>
          {note && <span className="min-w-0 flex-1 text-right text-[12px] text-mute">{note}</span>}
        </div>}
      </div>
      {editable && <div className="panel overflow-hidden !rounded-[16px] divide-y divide-white/[.06]" data-testid="alert-prefs">
        <Toggle on={a.start} onChange={v => setA({ start: v })} label="Game starting" sub="10 minutes before your teams play" testid="pref-start" />
        <div className="px-3.5 py-3" data-testid="pref-score">
          <div className="text-[14.5px] font-semibold text-bone">Score updates</div>
          <div className="mt-2 grid grid-cols-3 gap-1 rounded-[12px] bg-white/[.05] p-1">
            {SCORE_OPTS.map(o => <button key={o.v} type="button" onClick={() => setA({ score: o.v })} aria-pressed={a.score === o.v} className={`rounded-[9px] px-1.5 py-1.5 text-[12px] font-semibold leading-tight ${a.score === o.v ? 'bg-white text-[#0f1419]' : 'text-soft'}`}>{o.label}</button>)}
          </div>
        </div>
        <Toggle on={a.big} onChange={v => setA({ big: v })} label="Big plays" sub="TDs, turnovers, 40+ yard plays, go-ahead buckets late" testid="pref-big" />
        <Toggle on={a.breaks} onChange={v => setA({ breaks: v })} label="Period breaks" sub="Halftime and end of quarters, with the score" testid="pref-breaks" />
        <Toggle on={a.final} onChange={v => setA({ final: v })} label="Final scores" testid="pref-final" />
        <Toggle on={a.news} onChange={v => setA({ news: v })} label="Team news" sub="Trades, injuries and breaking news" testid="pref-news" />
        <div data-testid="pref-quiet">
          <Toggle on={prefs.quiet.on} onChange={v => updatePrefs(x => ({ ...x, quiet: { ...x.quiet, on: v } }))} label="Quiet hours" sub="No alerts during these hours" />
          {prefs.quiet.on && <div className="flex items-center gap-2 px-3.5 pb-3 text-[13px] text-soft">
            <input type="time" value={prefs.quiet.from} onChange={e => e.target.value && updatePrefs(x => ({ ...x, quiet: { ...x.quiet, from: e.target.value } }))} className="field !w-auto !py-1.5" aria-label="Quiet from" />
            <span>to</span>
            <input type="time" value={prefs.quiet.to} onChange={e => e.target.value && updatePrefs(x => ({ ...x, quiet: { ...x.quiet, to: e.target.value } }))} className="field !w-auto !py-1.5" aria-label="Quiet until" />
          </div>}
        </div>
      </div>}
      {sheet === 'install' && <InstallForAlerts onClose={() => setSheet(null)} />}
      {sheet === 'blocked' && <BlockedHelp onClose={() => setSheet(null)} />}
    </section>
  )
}

/** Favorite sports: puts them first on Scores (All). Alerts stay team-based so a whole sport never floods the phone. */
export function SportPicker() {
  const { prefs } = usePush()
  const toggle = (s: Sport) => updatePrefs(x => ({ ...x, sports: x.sports.includes(s) ? x.sports.filter(y => y !== s) : [...x.sports, s] }))
  return (
    <section className="space-y-2" data-testid="sport-picker">
      <div className="label">Your sports</div>
      <div className="flex flex-wrap gap-2">
        {SPORTS.map(s => { const on = prefs.sports.includes(s); return <button key={s} type="button" aria-pressed={on} onClick={() => toggle(s)} className={`rounded-full border px-3.5 py-1.5 text-[13px] font-bold ${on ? 'border-brand bg-brand/15 text-brand' : 'border-white/[.1] text-soft'}`}>{on ? '★ ' : ''}{SPORT_LABEL[s]}<span className="sr-only">{isFootball(s) ? ' football' : ' basketball'}</span></button> })}
      </div>
      <div className="text-[12px] text-mute">Shown first on Scores.</div>
    </section>
  )
}
/** Sport order for Scores (All): favorite sports first, the rest keep their order */
export function useSportOrder(): Sport[] {
  const { prefs } = usePush()
  return prefs.sports.length ? [...SPORTS.filter(s => prefs.sports.includes(s)), ...SPORTS.filter(s => !prefs.sports.includes(s))] : SPORTS
}
