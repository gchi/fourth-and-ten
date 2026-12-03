import type { Market } from "./domain";

export type BoardRow =
  | { kind: "game"; key: string; markets: Market[] }
  | { kind: "market"; key: string; market: Market };

export function teamName(market: Market) {
  return market.title.match(/^(.+?) wins\??$/i)?.[1] || market.subtitle || market.title;
}

// The event ticker identifies a particular game. Rematches can have identical team names.
export function boardRows(markets: Market[], query = ""): BoardRow[] {
  const rows: BoardRow[] = [];
  const games = new Map<string, Market[]>();
  const seen = new Set<string>();
  for (const market of markets) {
    if (seen.has(market.ticker)) continue;
    seen.add(market.ticker);
    if (market.category !== "Moneyline") {
      rows.push({ kind: "market", key: market.ticker, market });
      continue;
    }
    const key = market.event || market.ticker;
    let teams = games.get(key);
    if (!teams) {
      teams = [];
      games.set(key, teams);
      rows.push({ kind: "game", key, markets: teams });
    }
    teams.push(market);
  }
  for (const teams of games.values()) {
    const matchup = teams.find(m => m.matchup)?.matchup?.toLowerCase() || "";
    const position = (market: Market) => {
      const index = matchup.indexOf(teamName(market).toLowerCase());
      return index < 0 ? Infinity : index;
    };
    teams.sort((a, b) => position(a) - position(b) || teamName(a).localeCompare(teamName(b)));
  }
  const term = query.trim().toLowerCase();
  return term ? rows.filter(row => (row.kind === "game" ? row.markets : [row.market]).some(m =>
    [m.title, m.subtitle, m.ticker, m.matchup, m.rules].join(" ").toLowerCase().includes(term)
  )) : rows;
}
