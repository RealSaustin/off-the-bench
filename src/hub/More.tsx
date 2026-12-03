import { Link } from 'react-router-dom'
import { SPORT_LABEL, SPORTS } from './espn'
import { lastSport } from './Chrome'
import { Icon, PageTitle } from './ui'
import { TeamPicker } from './TeamPicker'
import { InstallHint } from './InstallHint'
import { AlertSettings, SportPicker } from './Alerts'
import { AccountCard } from '../account/AccountEntry'
import { LegalLinks } from '../account/LegalLinks'
import { IntroToggle } from './IntroToggle'

export default function More() {
  const s = lastSport()
  const rows: { to: string; icon: Parameters<typeof Icon>[0]['name']; title: string; sub: string }[] = [
    { to: '/scores', icon: 'live', title: 'Scores', sub: 'Live games, past finals with box scores, and the schedule' },
    { to: '/standings', icon: 'report', title: 'Standings', sub: 'NBA, NFL, college basketball and college football tables and polls; tap a team' },
    { to: '/feed', icon: 'feed', title: 'Feed', sub: 'Big plays, finals and headlines' },
    { to: `/${s}/research?view=trends`, icon: 'trends', title: 'Trends', sub: 'Streaks and hit rates on upcoming games' },
    { to: `/${s}/about`, icon: 'about', title: 'About', sub: 'How it works and what it does not know' },
  ]
  return (
    <div className="space-y-4" data-testid="more-page">
      <PageTitle title="More" />
      <AccountCard />
      <InstallHint />
      <AlertSettings />
      <TeamPicker />
      <SportPicker />
      <IntroToggle />
      <div className="panel overflow-hidden !rounded-[16px]" data-testid="more-list">
        {rows.map((r, i) => <Link key={r.to} to={r.to} className={`lrow flex items-center gap-3 px-3.5 py-3 hover:bg-white/[.03] ${i ? 'border-t border-white/[.06]' : ''}`}><span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-white/[.05] text-brand"><Icon name={r.icon} size={18} /></span><div className="min-w-0 flex-1"><div className="text-[15px] font-bold text-bone">{r.title}</div><div className="text-[12.5px] leading-snug text-mute">{r.sub}</div></div><span className="text-mute">›</span></Link>)}
      </div>
      <div className="label pt-2">Sims by sport</div>
      <div className="grid grid-cols-4 gap-2">{SPORTS.map(x => <Link key={x} to={x === 'cfb' ? '/scores?sport=cfb' : `/${x}`} className="panel lift !rounded-[14px] p-3 text-center"><span className="mx-auto mb-1 grid place-items-center text-brand"><Icon name={x === 'nfl' || x === 'cfb' ? 'football' : 'ball'} size={26} /></span><span className="display-sm text-[16px]">{SPORT_LABEL[x]}</span></Link>)}</div>
      <LegalLinks className="pt-2 text-center text-[12.5px] text-mute lg:text-left" />
    </div>
  )
}
