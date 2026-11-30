import { PageHead, Note, Section } from '../../ui'

const Item = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <li className="px-4 py-3"><div className="text-[13.5px] font-extrabold text-bone">{title}</div><div className="mt-0.5 text-[13px] leading-relaxed text-soft">{children}</div></li>
)

export default function About() {
  return (
    <div className="max-w-3xl space-y-5">
      <PageHead kicker="About" title={<>How the NFL side <span className="text-brand">works</span></>}><p>Every game is played 10,000 times, play by play: down, distance, field position, clock, coverage, blitz and pressure on every dropback. Every market on the page comes from those same games, so a quarterback's passing yards, his receiver's catches and the final score always agree with each other.</p></PageHead>

      <Section title="What the sim uses">
        <ul className="divide-y divide-ink-700">
          <Item title="Play calling and pace">Pass rate by down, distance, field position, score and time, each offense's own pass tilt, and seconds per play. Hurry up, kneel downs, two minute drills, punts, field goal and fourth down decisions, penalties, turnovers, defensive touchdowns and overtime are all played out.</Item>
          <Item title="Coverage, blitz and pressure">The defense's charted man and zone rates, Cover 2, 3 and 4 shells, blitz rate and pressure rate decide what each dropback looks like. League wide, man coverage lowers completion rate and raises yards per catch, a blitz raises yards per catch and cuts scrambles, and pressure is the main driver of sacks and interceptions. The sim uses those measured ratios, then adds how this quarterback and these receivers have actually done against man, zone, blitz and pressure. Every player split is shrunk hard toward his own average, so one big game cannot swing it. See the Coverage matchup tab for every number.</Item>
          <Item title="Players">Quarterback accuracy, interception, sack and scramble tendencies. Receiver target share, catch rate and yards per catch, with red zone and goal line usage. Running back carries, goal line work and receiving. Kicker field goal accuracy by distance. A player with no history gets generic numbers and is marked.</Item>
          <Item title="Defenders">Each team's healthy defenders come from the roster and depth chart. The sim does not play them one by one. Every sack, interception, tackle and pass defended the team already produces is handed to a defender by his expected snap share and his real nflverse rates, shrunk toward his position when he has few snaps, so team totals and results are unchanged. That feeds the Defense player props, team sacks, interceptions and takeaways, Research, and the numbered defenders and tackle credits in the Field replay. Forced fumbles show in the replay only. A defender with no charted history is marked generic, and a team with no usable roster is left uncredited.</Item>
          <Item title="Availability and weather">Out, Doubtful, injured reserve and suspended players are left out when the data is built. Questionable players stay in and are flagged. Wind cuts field goal accuracy as measured on past games. A dome removes weather. Wind effects on passing are not modeled because the data did not show a reliable effect.</Item>
          <Item title="Markets">Moneyline, spread, totals, team totals, halves and quarters. First, last and anytime touchdown scorers, 2+ touchdowns, first score type. Passing yards, completions, attempts, touchdowns and interceptions. Rushing yards and attempts, receptions, receiving yards, longest reception and rush, quarterback rushing yards, kicker points and field goals. Defender tackles plus assists, solo tackles, sacks, tackles for loss, interceptions and passes defended, and team sacks, interceptions and takeaways. A same game parlay checker keeps the correlations.</Item>
          <Item title="Research">Pick any player in this week's games, a stat and a line, and see how many of his last 5, 10 and 20 games cleared it, with a game by game chart, trends and splits, next to the sim probability. It reads game logs; no betting lines are involved.</Item>
        </ul>
      </Section>

      <Section title="Measured versus inferred">
        <ul className="list-disc space-y-1.5 py-3 pl-9 pr-4 text-[13px] leading-relaxed text-soft">
          <li><b className="text-good">Measured</b>: man and zone coverage, shells, number of pass rushers and pressure, taken from charted participation data for 2023 to 2025, and every outcome on every play.</li>
          <li><b className="text-brand">Inferred</b>: 2026 coverage and pressure. Participation charting for the current season is not published yet, so 2026 tendencies carry over from the charted seasons, and pressure also uses this season's sacks plus quarterback hits as a proxy.</li>
          <li>The charted man share moved from about 42% to 49% to 32% across the last three seasons. Part of that is how the charting is done, not only what defenses did. The sim therefore measures each team against its own season and shrinks it toward the league.</li>
          <li>Anything with few charted plays is shown with its sample size and pulled most of the way back to average.</li>
        </ul>
      </Section>

      <Section title="How it measures itself">
        <Note>The sim is checked against real results, using only what was known before each game. Closing lines have been sharper than the sim on spreads and totals. No betting edge has been proven. Prop percentages are shrunk toward each player's own recent hit rate so a default line does not show a 95% chance on a routine prop.</Note>
      </Section>

      <Section title="Data and rights">
        <Note>Play by play, schedules, charting and results come from nflverse (nflfastR and nflreadr data), published under CC BY 4.0, and are baked into this site by a script. Schedule, injuries, depth charts, weather, game logs and the DraftKings lines come from public sports data endpoints, read once when the data is built. The NFL pages do not call any outside site from your browser, and nothing about you is sent anywhere. No betting data subscription or API key is used and none is in this build.</Note>
      </Section>

      <Section title="What to know">
        <ul className="list-disc space-y-1.5 py-3 pl-9 pr-4 text-[13px] leading-relaxed text-soft">
          <li>The market is sharper than this model on spreads and totals. No betting edge has been proven.</li>
          <li>The lineup is fixed at build time. If a player's status changes after the build, the sim does not know.</li>
          <li>Player prop lines are not published for free, so the grid starts at the sim median and you type your book's line.</li>
          <li>Kicker data is thinner than for other positions.</li>
          <li>Nothing here is betting advice. Must be 21+ where betting is legal.</li>
        </ul>
      </Section>
    </div>
  )
}
