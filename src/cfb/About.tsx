import type { ReactNode } from 'react'
import { PageHead, Note } from '../ui'

function Item({ title, children }: { title: string; children: ReactNode }) {
  return <div><h4 className="text-[14px] font-bold text-bone">{title}</h4><p className="mt-1 text-[13.5px] leading-relaxed text-soft">{children}</p></div>
}

export default function CfbAbout() {
  return (
    <div>
      <PageHead kicker="About" title={<>How the CFB side <span className="text-brand">works</span></>}>
        <p>Each FBS game is played thousands of times, play by play: down, distance, field position and the clock on every snap. Player props, the score and parlays all come from those same games, so they always agree with each other.</p>
      </PageHead>
      <div className="mt-6 grid gap-5 sm:grid-cols-2">
        <div className="panel space-y-5 p-5">
          <Item title="Where the rates come from">Team pace, passing and rushing efficiency, explosiveness, turnovers and home-field edge are measured from box scores this season, plus a shrunk prior from last season. College has huge talent gaps, so every rate is opponent-adjusted: beating a weak defense does not make an offense look like it beat Ohio State.</Item>
          <Item title="Players">Quarterback passing yards, running back rushing yards and receiver yards come from each player's share of his team's passing and rushing in those same boxes. Targets are not published for college, so receptions stand in for target share. A player with a small sample is shrunk toward a replacement level.</Item>
          <Item title="Who is in the lineup">The bake uses the depth chart and injury report when they exist, then fills gaps from recent usage. If an injury note says the backup is starting, he starts. FCS opponents on the FBS slate are rated from their games against FBS teams, or a generic below-average profile when they have none.</Item>
        </div>
        <div className="panel space-y-5 p-5">
          <Item title="The engine">The snaps themselves use the same play-by-play engine as the NFL sim, with college scoring, pace and completion rates overlaid. Coverage, blitz and pressure splits are not charted in box scores, so those tables stay at league average rather than pretending we measured them. College overtime is not modeled separately.</Item>
          <Item title="The market">When a DraftKings spread or total is posted, the displayed sim blends part of the way toward that line. Games with no posted line are left as the raw sim. The blend is only kept when it improved walk-forward tests against games the model had not seen.</Item>
          <Item title="What this is not">It will not beat the market every Saturday. Use it to see a realistic range of scores, to test a lineup change, and to notice where the sim and the book disagree by a lot.</Item>
        </div>
      </div>
      <div className="mt-5 space-y-3">
        <Note>Schedule, box scores, depth charts, injuries, weather and DraftKings lines come from public sports data endpoints, read when the data is built. The CFB pages do not call a betting API, and no API key is used for lines. FCS vs FCS games are not simulated.</Note>
      </div>
    </div>
  )
}
