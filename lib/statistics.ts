export type Outcome = {
  ticker: string; kind: "settled" | "pending" | "excluded";
  result: "yes" | "no" | null; closes: string | null; settledAt: string | null;
  checkedAt: string; reason: string | null;
};
export type StatsVote = {
  user: string; name: string; round: string; updated: string;
  ticker: string; event: string; title: string; category: string;
  side: "yes" | "no"; direction: 1 | -1; price: number | null; quotedAt: string | null;
};
export type VoteStatus = "won" | "lost" | "pending" | "unavailable" | "excluded" | "unverified";
export type VoteRecord = {
  round: string; ticker: string; event: string; title: string; category: string;
  side: "yes" | "no"; direction: 1 | -1; price: number | null; quotedAt: string | null;
  status: VoteStatus; reason: string | null; result: "yes" | "no" | null;
  settledAt: string | null; checkedAt: string | null; votes: number; profitUnits: number | null;
};
export type Metrics = {
  votes: number; scoredVotes: number; wins: number; losses: number;
  pending: number; unavailable: number; excluded: number; unverified: number;
  pricedVotes: number; missingPrices: number; accuracy: number | null;
  pricedAccuracy: number | null; expectedAccuracy: number | null; edge: number | null;
  averagePrice: number | null; roi: number | null; profitUnits: number | null;
  markets: number; events: number; rounds: number;
};
export type PersonStats = {
  id: string; name: string; up: Metrics; down: Metrics;
  categories: { category: string; up: Metrics; down: Metrics }[];
  records: VoteRecord[]; recordCount: number;
};
const time = (value: unknown) => typeof value === "string" ? Date.parse(value) : NaN;
const dollars = (value: unknown): number => typeof value === "number" ? value : typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value) ? Number(value) : NaN;
const price = (value: unknown): number | null => typeof value === "number" && Number.isFinite(value) && value > 0 && value < 1 ? value : null;

// Determined/provisional outcomes are not final. Non-binary or partial payouts
// are explicitly excluded rather than guessed into a win/loss.
export function normalizeOutcome(raw: Record<string, any>, ticker: string, checkedAt: string): Outcome {
  if (raw.ticker !== ticker) throw new Error("Settlement ticker mismatch");
  const base = {ticker, closes: Number.isFinite(time(raw.close_time)) ? raw.close_time : null,
    settledAt: Number.isFinite(time(raw.settlement_ts)) ? raw.settlement_ts : null, checkedAt};
  if (!["finalized", "settled"].includes(raw.status) || raw.is_provisional === true)
    return {...base, kind:"pending", result:null, reason:"Awaiting final settlement"};
  const payout = dollars(raw.settlement_value_dollars);
  const notional = raw.notional_value_dollars == null ? 1 : dollars(raw.notional_value_dollars);
  if (raw.market_type !== "binary" || !["yes", "no"].includes(raw.result) || notional !== 1 ||
      !Number.isFinite(payout) || payout !== (raw.result === "yes" ? 1 : 0))
    return {...base, kind:"excluded", result:null, reason:"Non-binary, partial, void, or inconsistent settlement"};
  return {...base, kind:"settled", result:raw.result, reason:null};
}
export function scoreVote(vote: StatsVote, outcome?: Outcome): VoteRecord {
  const record: VoteRecord = {round:vote.round, ticker:vote.ticker, event:vote.event, title:vote.title,
    category:vote.category, side:vote.side, direction:vote.direction, price:price(vote.price), quotedAt:vote.quotedAt,
    status:"unavailable", reason:"No verified market result available", result:outcome?.result ?? null,
    settledAt:outcome?.settledAt ?? null, checkedAt:outcome?.checkedAt ?? null, votes:1, profitUnits:null};
  if (!outcome) return record;
  if (outcome.kind !== "settled") return {...record,status:outcome.kind,reason:outcome.reason};
  const observed = time(vote.quotedAt), close = time(outcome.closes), settled = time(outcome.settledAt);
  if (!Number.isFinite(observed) || !Number.isFinite(close) || observed >= close || (Number.isFinite(settled) && observed >= settled))
    return {...record,status:"unverified",reason:"Missing quote time or quote recorded after market close"};
  const selectedWon = outcome.result === vote.side;
  const correct = vote.direction === 1 ? selectedWon : !selectedWon;
  return {...record,status:correct?"won":"lost",reason:null,
    profitUnits:vote.direction === 1 && record.price !== null ? (selectedWon ? 1 / record.price - 1 : -1) : null};
}
export function summarize(records: VoteRecord[], direction: 1 | -1): Metrics {
  const rows = records.filter(r=>r.direction===direction);
  const settled = rows.filter(r=>r.status==="won" || r.status==="lost");
  const priced = settled.filter(r=>r.price!==null);
  const count = (list:VoteRecord[])=>list.reduce((n,r)=>n+r.votes,0);
  const votes=count(rows), scoredVotes=count(settled), pricedVotes=count(priced);
  const wins=count(settled.filter(r=>r.status==="won")), pricedWins=count(priced.filter(r=>r.status==="won"));
  const priceTotal=priced.reduce((n,r)=>n+r.price!*r.votes,0);
  const expected=priced.reduce((n,r)=>n+(direction===1?r.price!:1-r.price!)*r.votes,0);
  const profit=priced.reduce((n,r)=>n+(r.profitUnits??0),0);
  return {votes,scoredVotes,wins,losses:scoredVotes-wins,
    pending:count(rows.filter(r=>r.status==="pending")),unavailable:count(rows.filter(r=>r.status==="unavailable")),
    excluded:count(rows.filter(r=>r.status==="excluded")),unverified:count(rows.filter(r=>r.status==="unverified")),
    pricedVotes,missingPrices:scoredVotes-pricedVotes,accuracy:scoredVotes?wins/scoredVotes:null,
    pricedAccuracy:pricedVotes?pricedWins/pricedVotes:null,expectedAccuracy:pricedVotes?expected/pricedVotes:null,
    edge:pricedVotes?(pricedWins-expected)/pricedVotes:null,averagePrice:pricedVotes?priceTotal/pricedVotes:null,
    roi:direction===1&&pricedVotes?profit/pricedVotes:null,profitUnits:direction===1&&pricedVotes?profit:null,
    markets:new Set(settled.map(r=>r.ticker)).size,events:new Set(settled.map(r=>r.event||r.ticker)).size,
    rounds:new Set(settled.map(r=>r.round)).size};
}
export function aggregateStatistics(votes:StatsVote[], outcomes:Map<string,Outcome>): PersonStats[] {
  const people=new Map<string,{name:string;updated:string;records:Map<string,VoteRecord>}>();
  for(const vote of votes){
    let person=people.get(vote.user);
    if(!person){person={name:vote.name,updated:vote.updated,records:new Map()};people.set(vote.user,person);}
    if(vote.updated>person.updated){person.name=vote.name;person.updated=vote.updated;}
    const record=scoreVote(vote,outcomes.get(vote.ticker));
    // Same-price votes remain weighted. Different quote times/prices stay auditable.
    const key=JSON.stringify([record.round,record.ticker,record.side,record.direction,record.price,record.quotedAt]);
    const prior=person.records.get(key);
    if(prior){prior.votes++;if(prior.profitUnits!==null)prior.profitUnits+=record.profitUnits!;}
    else person.records.set(key,record);
  }
  return [...people.values()].map((person,index)=>{
    const records=[...person.records.values()].sort((a,b)=>(b.quotedAt??"").localeCompare(a.quotedAt??"")||a.ticker.localeCompare(b.ticker));
    return {id:`person-${index}`,name:person.name,up:summarize(records,1),down:summarize(records,-1),
      categories:[...new Set(records.map(r=>r.category))].sort().map(category=>({category,
        up:summarize(records.filter(r=>r.category===category),1),down:summarize(records.filter(r=>r.category===category),-1)})),
      records:records.slice(0,200),recordCount:records.length};
  });
}
