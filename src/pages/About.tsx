import { isCbb } from '../league'
import { Mascot, PageHead, Section, Note } from '../ui'

const Item = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <li className="px-4 py-3"><div className="text-[13.5px] font-extrabold text-bone">{title}</div><div className="mt-0.5 text-[13px] leading-relaxed text-soft">{children}</div></li>
)

export default function About() {
  const cbb = isCbb()
  return (
    <div className="max-w-3xl space-y-5">
      <div className="flex justify-center pt-1 sm:justify-start"><Mascot size={132} className="drop-shadow-[0_10px_28px_rgba(0,144,232,.28)]" /></div>
      <PageHead kicker="About" title={<>How it <span className="text-brand">works</span></>}><p>{cbb ? "Off the Bench's college side is a men's Division I basketball simulation and research tool, built on the same engine as the NBA side with college rules." : 'Off the Bench is an NBA simulation and research tool.'} It plays every game 10,000 times, possession by possession, and reads every market from those same games, so the numbers you compare always agree with each other.</p></PageHead>

      {cbb && <Section title="College basketball">
        <Note>The college side (CBB) is the same simulator with college rules: two 20 minute halves, a 30 second shot clock, five fouls to foul out, team fouls that reset each half with the bonus at 7 and double bonus at 10, and late game fouling when a team trails. Team strength comes from schedule adjusted ratings fit on every Division I result, last season shrunk heavily toward average. The season has barely started, so player numbers lean on last season (even with a different team) and position averages for newcomers. College injuries are not published, so check availability yourself and use the In/Out switches. Only Division I against Division I games are shown. The college backtest is far smaller than the NBA one, and no edge over the lines is proven.</Note>
      </Section>}

      <Section title="What it does">
        <ul className="divide-y divide-ink-600">
          <Item title="10,000 simulated games per matchup">Real player rates from season stats, a recent form blend, rest days, home court and opponent defense drive every possession.</Item>
          <Item title="Full market coverage">Player points, rebounds, assists, threes, combos, milestones and doubles. Team totals, spreads, halves and quarters. First basket, first team to score and other first events. A same game parlay checker that keeps correlations intact.</Item>
          <Item title="Research">A Linemate style research section for any player. Pick a stat, set any line, and see how many of the last 5, 10 and 20 games, this season, this opponent, home and away, and with or without a teammate cleared it, next to the sim probability. It also has a game by game bar chart, minutes and usage trends, rest day and win or loss splits, and how the opponent defends that stat. It reads game logs, with no betting lines involved.</Item>
          <Item title="Fair odds and full distributions">Every probability comes with the fair American price and the whole distribution behind it, so you can see the range and not only the average.</Item>
          <Item title={cbb ? 'Availability switches' : 'Injury overrides'}>{cbb ? "No college injury report is published, so no injury listed means no report exists, not that everyone is healthy. Lineups are picked up at tip. Use the In and Out switches for news you know about; only the affected games are simulated again." : 'Injuries come from the injury report. You can mark any player in or out, and only the affected games are simulated again.'} Overrides stay in your browser.</Item>
          <Item title="Live refresh">Always on while the app is open and visible: injuries and lineups are checked every 60 seconds on game days and every 30 seconds in the 90 minutes before tip (every 5 minutes otherwise), along with scores, tip times and the posted DraftKings game lines. When a player's status changes, the affected games are simulated again on their own and the change shows in Latest updates with its source and time. No college injury report is published, so college games only pick up lineups at tip. The button checks right away.</Item>
        </ul>
      </Section>

      <Section title="Fair odds, market gaps and EV">
        <Note>Fair odds are the American price at which a bet would break even if the model probability were exact. They carry no vig. Against a sportsbook price two different numbers are shown: sim vs market is the sim chance minus the book's chance with the vig removed (how far apart they are, not a return), and model EV is what $1 would return on average at the price actually offered if the sim were right, with a push returning the stake. Neither is a proven edge: the closing line has been sharper than the sim in every backtest. DFS apps price both sides flat, so there the number is the sim chance of the better side minus a break even you choose. Lines labeled sim median or last 10 average are starting points, not book lines. Book prop lines show only when a lines snapshot was baked into the build.</Note>
      </Section>

      <Section title="How it measures itself">
        <Note>The sim is checked against real box scores, using only what was known before each game. Closing sportsbook lines have been sharper than the sim on wins, margins and totals. No betting edge has been proven. Prop percentages are shrunk toward each player's own recent hit rate so a default line does not show a 95% chance on a routine prop.</Note>
      </Section>

      <Section title="Data">
        <Note>Player stats, rosters and rest days are baked into this site once a day from public sports data endpoints. Live refreshes are read directly in your browser. Live sports data is read in your browser. If you create an optional account, your email, password hash or Google profile, starred teams, slips and alert settings are stored so they can sync; see the Privacy Policy. If live data cannot be reached the page says so and falls back to the daily snapshot. Availability overrides you set are saved only in this browser and win over the injury report. <a href="/privacy/" target="_blank" rel="noopener noreferrer" className="text-brand">Privacy Policy</a></Note>
      </Section>

      <Section title="What to know">
        <ul className="list-disc space-y-1.5 py-3 pl-9 pr-4 text-[13px] leading-relaxed text-soft">
          <li>The market is still sharper on win probability, margins and totals.</li>
          <li>No betting edge has been proven. The simulator is built to price props and exotic markets that books do not post at every line, and to give you a consistent view to compare against.</li>
          <li>Prop line testing begins as lines are logged. Historical player prop lines are not available for free, so a daily log now collects them for future validation.</li>
          <li>Live data is unofficial. It can lag or change, and the page falls back to the daily snapshot when it does.</li>
          <li>Nothing here is betting advice. Probabilities are model estimates. Must be 21+ where betting is legal.</li>
        </ul>
      </Section>
    </div>
  )
}
