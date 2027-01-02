# NBA Gameday

A free, ad-free, low-data NBA live dashboard: **[nsanders.me/nba-gameday](https://nsanders.me/nba-gameday)**

- **Home**: every game of the day with its quarter-by-quarter line score and top three players per team, plus the day's leaders in points, rebounds, assists and Game Score. The 🏀 logo always returns here.
- **Games**: live play-by-play (filter by scoring plays, team or quarter) next to a full box score.
- **Game flow**: for every game, the score line plot and lead margin over game time (hover or touch to read any moment), lead changes, biggest leads and runs, time in the lead, and a quarter-by-quarter stats table for each team (points, shooting, rebounds, assists, turnovers, efficiency). Game cards show a small margin sparkline and the home page lists the day's biggest comebacks, runs and closest finishes. All of it comes from data the page has already downloaded. A stat chart adds rolling 3P%/FG%/FT% (last 5, 10, 20 shots or the whole game) and running totals of rebounds, assists, steals, blocks, turnovers and fouls for both teams.
- **Shots**: a full-court shot chart for every game on its own tab (away shoots left, home right, each paint in its team's colour), with makes and misses, filters for team, quarter, shot type, result and player, shooting by zone (rim, paint, mid-range), new shots appearing with a brief pulse as they happen, and older shots fading out (a toggle, on by default). Tap a shot to read the play. Locations come with the play-by-play, so it uses no extra data.
- **Standings**: both conferences in seed order (with the playoff and play-in lines), or by division, with record, streak, last ten, home/road splits and point differential; your followed teams are highlighted. One small request when you open it.
- **Box score**: sortable by any column (starters first, then Game Score, by default); counting stats plus advanced stats computed in the browser (TS%, eFG%, USG%, AST%, TOV%, rebound/steal/block rates, Game Score), team pace, possessions, offensive/defensive rating and the four factors. Pick which team is listed first.
- **Top performers**: leaders across every game on a given day in 12 categories.
- **Season**: per-game averages for every player, and the season's best individual and team games, all sortable and filterable by team or player, and by home/away, starters/bench, minutes, position, height, age and experience. Click any player's name (box score, leaderboards, Season) for a card with bio and season averages.
- Works on phones and desktops, light and dark mode. Player names link to Basketball Reference.

## Low data by design

It's one static `index.html`: no build step, no frameworks, no images, no trackers.
Data is only fetched while it can change: play-by-play every 10 s while the game you're watching is live,
every other game once a minute (one scoreboard request covers them all) while any game is live, and nothing while the tab is hidden. Finished games are cached in
your browser and never downloaded again.

While you watch a live game, only the new plays (a couple of KB) are fetched every 10 s; the full box score is
refreshed about once a minute, and only when something happened. Polling slows down during timeouts, between
quarters and at halftime. Watching a whole live game uses at most about 9 MB (it was ~30 MB when the whole game was re-downloaded every 10 s).

The ⚙ button lets you change every refresh interval and shows the estimated and actual data used. If another page on the same domain installs a service worker that caches everything (a common PWA setting), the app finds and removes it, because such a worker serves frozen copies of the app and of the live data. If you run it as an installed or home-screen app (no reload button), ⚙ has a Reload button, the page refreshes itself when it wakes from being frozen in the background, and a banner offers a reload when a newer version of the page is published. If scores ever stall, the page notices (the status says "no new plays since …", tap it to refresh), checks whether a cache between you and the data source is serving old copies and bypasses it if so, and ⚙ → Diagnostics shows what the page has been doing, with a button to copy a report.

Season stats come from small files in `data/<season>/` (one folder per season, with a season picker on the Season tab; 2023-24 onwards), rebuilt every morning by a GitHub Action
(`scripts/build-season.mjs`), which downloads only the games finished since its last run. Opening the Season tab
downloads about 25 KB; filtering best games by team or player loads every game of the season once
(about 100 KB now, up to about 400 KB by April).

## Links

URLs are shareable and the browser Back button works: (no hash) home, `#d=20261122` (date), `#g=<gameId>` (game), `#t=box` / `#t=flow` (box score or game flow tab), `#v=leaders` (top performers), `#v=season` (season; `&s=pg` or `&s=tg` for best player or team games).

Sorts and filters are part of the URL too, so a link opens exactly the view you see: on a game, `pf=scoring` or `pf=MIA` (play filter), `pq=2` (quarter), `po=old` (oldest first), `sort=PTS&dir=asc` (box score); in Season, `team=DEN` or `team=followed`, `q=jokic`, `all=1`, `sort=ast&dir=asc`, and the Filters panel: `vn=h|a`, `rl=s|b`, `mn=10|20|30`, `pos=G|F|C`, `ht=`, `age=`, `exp=`. Changing them replaces the URL rather than adding Back-button steps.

## Development

Open `index.html` in a browser (or `npx http-server .`). Tests run the page in jsdom against recorded game data:

```bash
npm install
```

```bash
npm test
```

Not affiliated with the NBA or Sports Reference.
