"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { BarChart3, ChevronDown, LayoutGrid, Loader2, RefreshCw, Ticket, Trophy, Vote } from "lucide-react";
import { explainPrice, formatCents } from "@/lib/odds";
import type { Metrics, PersonStats, VoteRecord } from "@/lib/statistics";
import type { StatisticsResponse } from "@/lib/statistics-server";

const pct=(n:number|null,signed=false)=>n===null?"—":`${signed&&n>0?"+":""}${(n*100).toFixed(1)}%`;
const edge=(n:number|null)=>n===null?"—":`${n>0?"+":""}${(n*100).toFixed(1)} pp`;
const units=(n:number|null)=>n===null?"—":`${n>0?"+":""}${n.toFixed(2)}u`;
function entryOdds(price:number|null) {
  const quote=explainPrice(price);
  return quote ? formatCents(price)+" / "+quote.americanText : "Unknown";
}
const date=(value:string|null)=>value&&Number.isFinite(Date.parse(value))?new Date(value).toLocaleString():"Unknown";
type Sort="edge"|"accuracy"|"roi"|"profitUnits"|"down"|"scoredVotes";

export function StatsDashboard(){
  const [data,setData]=useState<StatisticsResponse|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState(""),[needsLogin,setNeedsLogin]=useState(false);
  const [sort,setSort]=useState<Sort>("edge"),[minimum,setMinimum]=useState(0);
  const abort=useRef<AbortController|null>(null),generation=useRef(0);
  const load=useCallback(async(force=false)=>{
    abort.current?.abort();const controller=new AbortController();abort.current=controller;const attempt=++generation.current;
    setBusy(true);setError("");
    try{
      const response=await fetch(`/api/stats${force?"?refresh=1":""}`,{cache:"no-store",signal:controller.signal});
      const body=await response.json();if(attempt!==generation.current)return;
      setNeedsLogin(response.status===401);
      if(!response.ok){if(response.status===401)setData(null);throw new Error((body as {error?:string})?.error||"Could not load statistics.");}
      setData(body as StatisticsResponse);
    }catch(cause){if(!controller.signal.aborted&&attempt===generation.current)setError((cause as Error).message);}
    finally{if(!controller.signal.aborted&&attempt===generation.current)setBusy(false);}
  },[]);
  useEffect(()=>{load();return()=>{abort.current?.abort();++generation.current;};},[load]);
  useEffect(()=>{if(!data?.refreshRemaining||busy||error)return;const timer=setTimeout(()=>load(),1500);return()=>clearTimeout(timer);},[data,busy,error,load]);
  const value=(p:PersonStats)=>sort==="down"?p.down.accuracy:p.up[sort];
  const people=(data?.people??[]).filter(p=>(sort==="down"?p.down.markets:p.up.markets)>=minimum).slice().sort((a,b)=>{
    const av=value(a),bv=value(b);return av===null?(bv===null?a.name.localeCompare(b.name):1):bv===null?-1:bv-av||b.up.markets-a.up.markets||a.name.localeCompare(b.name);
  });
  return <main className="stats-page">
    <header className="stats-topbar">
      <a href="/" className="stats-brand">FOURTH & TEN</a>
      <nav className="stats-nav" aria-label="Clubhouse navigation">
        <a href="/" className="button white"><LayoutGrid size={16}/>Market board</a>
        <a href="/?tab=votes" className="button white"><Vote size={16}/>My votes</a>
        <a href="/?tab=results" className="button white"><Trophy size={16}/>Group picks</a>
        <a href="/#group-parlay" className="button white"><Ticket size={16}/>Parlay</a>
      </nav>
    </header>
    <section className="stats-heading"><div><h1>Lifetime stats.</h1></div><button className="button primary" disabled={busy} onClick={()=>load(true)}>{busy?<Loader2 className="spinning" size={17}/>:<RefreshCw size={17}/>}Refresh results</button></section>
    <p className="stats-intro">Final ballots, weighted by vote points. All picks count, including those that missed the group parlay.</p>
    {error&&<div className="stats-notice" role="alert"><p>{error}</p>{needsLogin?<a className="button primary" href="/signin-with-chatgpt?return_to=%2Fstats">Sign in to view stats</a>:<button className="button white" disabled={busy} onClick={()=>load()}>Try again</button>}</div>}
    {!data&&busy&&<p className="stats-loading" role="status">Loading ballots and checking official results…</p>}
    {data&&<>
      <div className="stats-overview"><Stat label="Final rounds" value={String(data.summary.rounds)}/><Stat label="Final vote points" value={String(data.summary.votePoints)}/><Stat label="Settled markets" value={String(data.summary.settledMarkets)}/></div>
      {data.openRoundVotes>0&&<p className="stats-notice">The current round is still open. Its {data.openRoundVotes} vote points join these stats when the organizer locks voting.</p>}
      {data.failedMarkets>0&&<p className="stats-notice" role="status">Results for {data.failedMarkets} markets could not be refreshed. Last verified results remain; missing results are unscored. Refresh can retry after one minute.</p>}
      {!!(data.invalidBallots||data.invalidVotes)&&<p className="stats-notice">{data.invalidBallots} unreadable ballots and {data.invalidVotes} invalid vote entries were excluded. They are not counted as losses.</p>}
      {!!data.refreshRemaining&&<p role="status">Checking {data.refreshRemaining} more markets…</p>}
      <div className="stats-toolbar"><h2><BarChart3 size={20}/>The lifetime leaderboard</h2><div><label>Rank by<select value={sort} onChange={e=>setSort(e.target.value as Sort)}><option value="edge">Accuracy vs odds</option><option value="accuracy">Weighted accuracy</option><option value="roi">Hypothetical ROI</option><option value="profitUnits">Net units</option><option value="down">Downvote accuracy</option><option value="scoredVotes">Settled vote points</option></select></label><label>Settled markets<select value={minimum} onChange={e=>setMinimum(Number(e.target.value))}><option value={0}>Everyone</option><option value={5}>At least 5</option><option value={20}>At least 20</option><option value={50}>At least 50</option></select></label></div></div>
      <p className="stats-ranking-note">Check the sample size. Ten votes on one game still represent one result.</p>
      {people.length?people.map((person,index)=><Person key={person.id} person={person} rank={value(person)===null?null:index+1}/>):<section className="stats-empty"><BarChart3 size={32}/><h2>{data.people.length?"No one meets that filter yet.":"The receipts are still coming in."}</h2><p>{data.people.length?"Lower the settled-market minimum to see everyone.":"Lock a round to add its final ballots. Results appear once Kalshi settles the markets."}</p><a href="/" className="button white">Back to the board</a></section>}
      <p className="stats-updated">Page updated {date(data.generatedAt)} · Result checks are shown in each vote’s history.</p>
    </>}
    <details className="stats-methods"><summary>What the numbers mean <ChevronDown size={16}/></summary><div>
      <h3>Conviction counts</h3><p>Each retained upvote is one point. Ten votes on a pick count ten times. Each point uses its own saved ask-price snapshot, so later votes at different prices keep their own odds. We never replace entry prices with today’s price or average American odds.</p>
      <h3>Accuracy and the odds</h3><p>Weighted accuracy is correct upvotes ÷ settled upvotes. On votes with a known price, expected accuracy is the average ask price and accuracy vs odds is actual accuracy minus that baseline, in percentage points. A positive number means more wins than the prices implied. Ask prices include the spread and are a market benchmark, not true probabilities or a personal probability forecast.</p>
      <h3>Hypothetical returns</h3><p>Each upvote stakes one imaginary unit at its saved price p. A win earns 1/p − 1 units and a loss costs one unit. Net units add those outcomes. ROI divides by priced, settled vote points. Ten votes at −200 would stake 10 units and earn 5 units if the pick wins. These are separate hypothetical picks, with fractional contracts, before fees, spreads beyond the saved ask, slippage or execution limits—not actual profit or a parlay return.</p>
      <h3>Downvotes get their own record</h3><p>A downvote is correct when the chosen Yes/No outcome loses. Its benchmark is 1 minus that outcome’s saved ask price. Rejecting a pick is not treated as purchasing the opposite side, so downvotes have no hypothetical profit or ROI.</p>
      <h3>What enters the record</h3><p>We use saved ballots from archived rounds and the current round when it is locked. Opening the current round again removes it from these totals until it is relocked. Removed votes are not retained as historical clicks. Older saved ballots are included, but past edits cannot be reconstructed. Every pick counts, whether or not the group selected it for the parlay.</p>
      <h3>Unknown means unknown</h3><p>Only final binary $1 settlements count as wins or losses. Pending, provisional, unavailable, void, partial and inconsistent results are not scored. Votes without a verifiable pre-close quote timestamp are also unscored. Missing prices can still count toward accuracy, but not odds comparisons or returns. The odds metrics use the same priced subset for both actual and expected accuracy.</p>
      <h3>Sample size matters</h3><p>Votes measure conviction, not independent trials. We show distinct settled markets, events and rounds. Even different markets can be correlated; no confidence or significance claim is made. The small-sample label below 20 markets is a reminder, not a statistical cutoff.</p>
      <p>Results come from Kalshi’s <a href="https://docs.kalshi.com/api-reference/market/get-market" target="_blank" rel="noreferrer">market data</a> and <a href="https://docs.kalshi.com/getting_started/historical_data" target="_blank" rel="noreferrer">historical archive</a>. Prices are indicative API snapshots and may lag the exchange by seconds. Visiting this page refreshes pending results about every 10 minutes and settled results daily; manual refresh can recheck after one minute.</p>
    </div></details>
  </main>;
}
function Stat({label,value,hint}:{label:string;value:string;hint?:string}){return <div className="stats-stat"><span>{label}</span><strong>{value}</strong>{hint&&<small>{hint}</small>}</div>;}
function Person({person:p,rank}:{person:PersonStats;rank:number|null}){
  const [limit,setLimit]=useState(20),u=p.up,d=p.down;
  return <section className="stats-person"><header><div><span className="stats-rank">{rank??"—"}</span><h3>{p.name}</h3></div><span className="stats-sample">{u.markets<20?"Small sample · ":""}{u.markets} settled markets · {u.events} events</span></header>
    <div className="stats-metrics"><Stat label="Weighted accuracy" value={pct(u.accuracy)} hint={`${u.wins} correct / ${u.scoredVotes} settled upvotes`}/><Stat label="Accuracy vs odds" value={edge(u.edge)} hint={`${u.pricedVotes} priced, settled points`}/><Stat label="Hypothetical ROI" value={pct(u.roi,true)} hint="1 unit per upvote · before fees"/><Stat label="Net units" value={units(u.profitUnits)} hint="Hypothetical profit"/><Stat label="Final upvotes" value={String(u.votes)} hint={`${u.rounds} scored rounds`}/><Stat label="Downvote accuracy" value={pct(d.accuracy)} hint={`${d.wins} correct rejections / ${d.scoredVotes}`}/></div>
    <details className="stats-person-details"><summary>Odds, coverage & vote history <ChevronDown size={16}/></summary>
      <div className="stats-metrics stats-secondary"><Stat label="Expected upvote accuracy" value={pct(u.expectedAccuracy)} hint="Average saved ask price"/><Stat label="Actual on priced votes" value={pct(u.pricedAccuracy)}/><Stat label="Average entry odds" value={entryOdds(u.averagePrice)} hint="Converted from average price"/><Stat label="Downvotes vs odds" value={edge(d.edge)} hint={`Expected rejection accuracy ${pct(d.expectedAccuracy)}`}/></div>
      <Coverage label="Upvotes" metrics={u}/><Coverage label="Downvotes" metrics={d}/>
      <h4>By market type</h4><div className="stats-table-scroll"><table className="stats-table"><thead><tr><th>Type</th><th>Settled upvotes</th><th>Accuracy</th><th>Vs odds</th><th>ROI</th><th>Downvote accuracy</th></tr></thead><tbody>{p.categories.map(c=><tr key={c.category}><th>{c.category}</th><td>{c.up.scoredVotes}</td><td>{pct(c.up.accuracy)}</td><td>{edge(c.up.edge)}</td><td>{pct(c.up.roi,true)}</td><td>{pct(c.down.accuracy)}</td></tr>)}</tbody></table></div>
      <h4>Vote history</h4><p className="stats-ranking-note">Each entry is a saved quote. Same-price votes at different times remain separate. Lifetime totals include all {p.recordCount} entries.</p>
      <ol className="stats-records">{p.records.slice(0,limit).map((r,i)=><Record key={i} record={r}/>)}</ol>
      {limit<p.records.length&&<button className="button white" onClick={()=>setLimit(n=>n+20)}>Show more history</button>}
      {p.recordCount>p.records.length&&<p className="stats-ranking-note">Showing the latest {p.records.length} entries. Older entries remain included in lifetime totals.</p>}
    </details>
  </section>;
}
function Coverage({label,metrics:m}:{label:string;metrics:Metrics}){return <p className="stats-coverage"><strong>{label}:</strong> {m.wins} correct · {m.losses} incorrect · {m.pending} pending · {m.unavailable} unavailable · {m.excluded} non-binary/void · {m.unverified} unverified timing. {m.missingPrices} scored points have no entry price.</p>;}
function Record({record:r}:{record:VoteRecord}){
  const status=r.status==="won"?(r.direction===1?"Correct pick":"Correct rejection"):r.status==="lost"?(r.direction===1?"Incorrect pick":"Incorrect rejection"):r.status;
  return <li><div className="stats-record-heading"><strong>{r.title}</strong><span className={`stats-result ${r.status}`}>{status}</span></div><p>{r.side.toUpperCase()} · {r.votes} {r.direction===1?"upvote":"downvote"}{r.votes===1?"":"s"} · Entry {entryOdds(r.price)}{r.profitUnits!==null&&` · ${units(r.profitUnits)}`}</p><small>Quote observed {date(r.quotedAt)}{r.result&&` · Settled ${r.result.toUpperCase()} ${date(r.settledAt)}`}</small>{r.reason&&<small>{r.reason}</small>}<small>Last result check {date(r.checkedAt)} · Round {r.round.slice(0,8)}</small><code>{r.ticker}</code></li>;
}
