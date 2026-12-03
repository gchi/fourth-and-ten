import { normalizeOutcome, type Outcome } from "./statistics";
const BASE="https://external-api.kalshi.com/trade-api/v2";

// Only public market metadata is read. No credentials or trading endpoints.
export async function fetchOutcomes(tickers:string[], checkedAt:string, fetcher:typeof fetch=fetch):Promise<Map<string,Outcome>> {
  const found=new Map<string,Outcome>();
  async function read(path:string, requested:string[]) {
    const response=await fetcher(`${BASE}${path}?tickers=${encodeURIComponent(requested.join(","))}`,{
      headers:{Accept:"application/json"},redirect:"manual",signal:AbortSignal.timeout(8000)});
    if(!response.ok)throw new Error(`Market results unavailable (${response.status})`);
    const body=await response.json() as {markets?:Record<string,any>[];cursor?:string};
    if(!Array.isArray(body.markets)||body.cursor)throw new Error("Incomplete market result response");
    const requestedSet=new Set(requested);
    const verified=new Map<string,Outcome>();
    for(const raw of body.markets){
      if(!requestedSet.has(raw.ticker))continue;
      if(verified.has(raw.ticker))throw new Error("Duplicate market result");
      verified.set(raw.ticker,normalizeOutcome(raw,raw.ticker,checkedAt));
    }
    for(const [ticker,outcome] of verified)found.set(ticker,outcome);
  }
  await read("/markets",tickers);
  const missing=tickers.filter(t=>!found.has(t));
  if(missing.length) {
    // Failure of the historical tier must not discard verified live results.
    try{await read("/historical/markets",missing);}catch{}
  }
  return found;
}
