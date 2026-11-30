# Props first screen, navigation and Home: research and proposed plan (Nov 14, 2026)

## What Linemate and Outlier do
- Linemate: a "Discover" feed of the day's top data-backed props you scroll in seconds; every prop carries plain-English trend badges ("Hit in 13 of last 17", "2 of 2 vs JAX", "7 of 8 home"). The Props/Hit Rates area became its own tab (1.24.0). Tap a prop and get a single player view: hit rates (Recent / H2H / Home), per-game stat table, opponent defensive rank, injuries. Filters: one game or all, market, trend type. Home was refreshed to put the games list and tools together (2.2.3).
- Outlier: Props tab = Prop Finder, a single scrollable list. Each row shows the prop plus a "traffic light" row of hit rates (L5, L10, L20, H2H, season, last season) with colour bands. Filters: league, game, player (type or dropdown), prop type, over/under, min odds, book; sort by any hit-rate window or opponent rank; saved filter templates. Search is live as you type and shows an illustrated empty state. Game page tabs: Odds, Insights, Matchup.

Sources: linemate.io/nfl/trends; apps.apple.com/us/app/linemate-find-your-next-bet/id1635246793; betsmart.co/tool-reviews/linemate; oddsplays.com/reviews/linemate; help.outlier.bet/en/articles/6711738; help.outlier.bet/en/articles/9828814; help.outlier.bet/en/articles/6676022; flatstudio.co/work/outlier-ios; apps.apple.com/us/app/outlier-smart-sports-betting/id6443885102; betsmart.co/tool-reviews/outlier

## Plan: Props first screen (no rebuild, keeps the Outlier-style sheet, glass, data and features)
1. Title the page "Props", not "Research". Sport pills, then one big search: "Search any player or team" (every team, including byes and off days; done in this build).
2. Game strip of glass tiles with both logos and time, replacing the text chips (DEN@NO). "All" first.
3. Three-way segment: Top props (today's ranked list), Hot streaks (today's Trends), By game (today's Players tonight). This replaces the separate Prop analyzer / Trends / Players tabs and the separate Research nav item.
4. Market chips (All, PTS, REB, AST, 3PM, PRA; position markets for football) and a Sort sheet (Sim %, L5, L10, H2H, Season, Over or Under only). Replaces the full-width market dropdown and the "i" explainer.
5. Prop card: name, side + line + market, sim %, up to three Linemate-style badges built from data we already have (L10 hits, H2H, home/away, rest), and an Outlier traffic-light row (L5, L10, H2H, L20, season). Line source label stays on the card.
6. Tap opens the existing PropSheet unchanged. Desktop keeps the two-pane layout; the right pane shows the top card's sheet by default.

## Home options
A. "Today" feed (recommended): favorites strip, live and up-next tiles (Scores' compact tiles), Top props today (3 cards into Props), Hot streaks (1 to 3), Headlines. Drop the Apps grid, the long scores list and the duplicate Scores card.
B. Merge into Scores: Scores becomes the landing tab with a Top props strip above the grid; the Home tab goes away.
C. Smart dashboard: only favorites (their next game, live score, top prop for each), falls back to A when no favorites are set.
