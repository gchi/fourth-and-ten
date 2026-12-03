import { catalog, kalshi, normalize } from "@/lib/kalshi";
import { currentWeek } from "@/lib/nfl-schedule";
import { inNflWeek } from "@/lib/football-week";
import type { Market } from "@/lib/domain";
export async function GET(request:Request) {
  try {
    const query = new URL(request.url).searchParams;
    const [footballSeries,week] = await Promise.all([catalog(),currentWeek()]);
    const series = footballSeries.filter(s => s.league === "NFL");
    const eligible = (m:Market) => inNflWeek(m,week);
    const tickers = query.get("tickers");
    if (tickers) {
      const keys = tickers.split(",");
      if (keys.length>50 || keys.some(t=>!footballSeries.some(s=>t.startsWith(`${s.ticker}-`)))) return Response.json({error:"Invalid football market tickers"},{status:400});
      const data = await kalshi(`/markets?tickers=${encodeURIComponent(tickers)}&limit=100`);
      return Response.json({markets:(data.markets??[]).map((m:any)=>normalize(m,footballSeries.find(s=>m.ticker.startsWith(`${s.ticker}-`)))).filter(eligible),at:new Date().toISOString()});
    }
    const selected = series.find(s=>s.ticker === query.get("series"));
    if (!selected) return Response.json({error:"Select an NFL market series"},{status:400});
    const data=await kalshi(`/markets?series_ticker=${encodeURIComponent(selected.ticker)}&status=open&limit=200${query.get("cursor")?`&cursor=${encodeURIComponent(query.get("cursor")!)}`:""}`);
    const markets:Market[]=(data.markets??[]).map((m:any)=>normalize(m,selected)).filter(eligible);
    return Response.json({markets,cursor:data.cursor || "",at:new Date().toISOString()});
  } catch(e) { return Response.json({error:(e as Error).message},{status:502}); }
}
