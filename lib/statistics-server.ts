import { context } from "./group";
import { aggregateStatistics, type Outcome, type StatsVote } from "./statistics";
import { fetchOutcomes } from "./settlements";

type CacheRow={ticker:string;data:string|null;checked_at:string|null;attempted_at:string;failed:number};
const SQL=`SELECT b.user,b.round,b.name,b.updated,
 json_extract(v.value,'$.ticker') ticker,json_extract(v.value,'$.side') side,
 json_extract(v.value,'$.direction') direction,json_extract(v.value,'$.market.event') event,
 json_extract(v.value,'$.market.title') title,json_extract(v.value,'$.market.category') category,
 CASE json_extract(v.value,'$.side') WHEN 'yes' THEN json_extract(v.value,'$.market.yes') ELSE json_extract(v.value,'$.market.no') END price,
 json_extract(v.value,'$.market.fetchedAt') quotedAt
 FROM ballots b JOIN json_each(CASE WHEN json_valid(b.votes) THEN b.votes ELSE '[]' END) v
 WHERE b.round<>? OR ?=1 ORDER BY b.updated,b.user,b.round,v.key`;
function parsed(row:CacheRow):Outcome|undefined {try{return row.data?JSON.parse(row.data):undefined;}catch{return undefined;}}
function due(row:CacheRow|undefined,now:number,force:boolean){
  if(!row)return true;
  const ttl=force?60000:parsed(row)?.kind==="settled"?86400000:600000;
  return now-Date.parse(row.attempted_at)>=ttl;
}
export async function lifetimeStatistics(force=false){
  const {db,group}=await context(); // Authentication precedes all database/market reads.
  const [entries,invalid,open]=await db.batch<Record<string,unknown>>([
    db.prepare(SQL).bind(group.round,group.locked),
    db.prepare("SELECT count(*) count FROM ballots WHERE NOT json_valid(votes) AND (round<>? OR ?=1)").bind(group.round,group.locked),
    db.prepare("SELECT coalesce(sum(json_array_length(CASE WHEN json_valid(votes) THEN votes ELSE '[]' END)),0) count FROM ballots WHERE round=? AND ?=0").bind(group.round,group.locked),
  ]);
  const raw=entries.results as unknown as StatsVote[];
  const votes=raw.filter(v=>typeof v.ticker==="string" && v.ticker.length<=200 && ["yes","no"].includes(v.side) && [1,-1].includes(v.direction)).map(v=>({...v,event:v.event??v.ticker,title:v.title??v.ticker,category:v.category??"Other",name:v.name||"Unnamed member"}));
  let rows=(await db.prepare("SELECT * FROM market_settlements").all<CacheRow>()).results;
  let cache=new Map(rows.map(row=>[row.ticker,row]));
  const now=Date.now(),tickers=[...new Set(votes.map(v=>v.ticker))];
  const pending=tickers.filter(t=>due(cache.get(t),now,force)).sort((a,b)=>(cache.get(a)?.attempted_at??"").localeCompare(cache.get(b)?.attempted_at??""));
  if(pending.length){
    // Bound each visit to four small batches. The page continues if more remain.
    const selected=pending.slice(0,100),at=new Date().toISOString();
    await Promise.all(Array.from({length:Math.ceil(selected.length/25)},async(_,index)=>{
      const batch=selected.slice(index*25,index*25+25);let results=new Map<string,Outcome>();
      try{results=await fetchOutcomes(batch,at);}catch{}
      await db.batch(batch.map(ticker=>{
        const outcome=results.get(ticker);
        return db.prepare(`INSERT INTO market_settlements(ticker,data,checked_at,attempted_at,failed) VALUES(?,?,?,?,?)
          ON CONFLICT(ticker) DO UPDATE SET data=coalesce(excluded.data,market_settlements.data),
          checked_at=coalesce(excluded.checked_at,market_settlements.checked_at),attempted_at=excluded.attempted_at,failed=excluded.failed
          WHERE excluded.attempted_at>=market_settlements.attempted_at`).bind(ticker,outcome?JSON.stringify(outcome):null,outcome?at:null,at,outcome?0:1);
      }));
    }));
    rows=(await db.prepare("SELECT * FROM market_settlements").all<CacheRow>()).results;cache=new Map(rows.map(row=>[row.ticker,row]));
  }
  const current=await db.prepare("SELECT round,locked FROM groups WHERE id='club'").first<{round:string;locked:number}>();
  if(current?.round!==group.round||current.locked!==group.locked)throw new Error("The round changed while loading statistics. Refresh the page.");
  const outcomes=new Map<string,Outcome>();for(const row of rows){const data=parsed(row);if(data)outcomes.set(row.ticker,data);}
  return {people:aggregateStatistics(votes,outcomes),generatedAt:new Date().toISOString(),
    summary:{rounds:new Set(votes.map(v=>v.round)).size,votePoints:votes.length,settledMarkets:tickers.filter(t=>outcomes.get(t)?.kind==="settled").length},
    openRoundVotes:Number(open.results[0]?.count??0),invalidVotes:raw.length-votes.length,invalidBallots:Number(invalid.results[0]?.count??0),
    failedMarkets:tickers.filter(t=>cache.get(t)?.failed).length,
    refreshRemaining:tickers.filter(t=>due(cache.get(t),Date.now(),force)).length};
}
export type StatisticsResponse=Awaited<ReturnType<typeof lifetimeStatistics>>;
