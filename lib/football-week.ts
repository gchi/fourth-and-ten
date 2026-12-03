import type { Market } from "./domain";

export type Game = {
  pair: string; day: string; kickoff: string | null; indoor: boolean; forecast: string | null;
};
export type FootballWeek = {
  id: string; label: string; start: string; end: string; games: Game[];
};

const months = ["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"];
// Game contracts use the original local game date and the two team codes across series.
export function gameIdentity(event: string) {
  const match = /^[^-]+-(\d{2})([A-Z]{3})(\d{2})([A-Z0-9]+)(?:-|$)/.exec(event);
  if (!match) return null;
  const month = months.indexOf(match[2]) + 1;
  if (!month || Number(match[3]) < 1 || Number(match[3]) > 31) return null;
  return {day: '20'+match[1]+'-'+String(month).padStart(2,"0")+'-'+match[3], pair: match[4]};
}
export function scheduledGame(market: Market, games: Game[]) {
  const key = gameIdentity(market.event);
  if (!key) return undefined;
  return games.find(g => g.pair === key.pair && (g.day === key.day ||
    // Rescheduling can leave the original date in the ticker. Confirm against kickoff.
    (g.kickoff && Math.abs(Date.parse(market.occurs) - Date.parse(g.kickoff)) <= 6*3600000)));
}
export function inNflWeek(market: Market, week: FootballWeek) {
  return market.league === "NFL" && !!scheduledGame(market, week.games);
}
export function inFootballWeek(market: Market, week: FootballWeek) {
  if (market.league === "NFL" || market.series?.startsWith("KXNFL")) return !!scheduledGame(market,week.games);
  const key = gameIdentity(market.event);
  return !!key && key.day >= week.start && key.day <= week.end;
}
