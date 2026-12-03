import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {Miniflare,convertV4MiniflareOptions,Response as WorkerResponse} from 'miniflare';
import ts from 'typescript';
const root=resolve('work/statistics-runtime');
function compile(file,name){let code=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
  for(const [from,to] of [['@/app/chatgpt-auth','./auth.js'],['@/lib/statistics-server','./statistics-server.js'],['./group','./group.js'],['./domain','./domain.js'],['./statistics','./statistics.js'],['./settlements','./settlements.js']])code=code.replaceAll(`from "${from}"`,`from "${to}"`);
  return {type:'ESModule',path:resolve(root,name+'.js'),contents:code};}
test('lifetime API preserves vote-time odds, excludes open ballots, uses archived results, and caches safely',async()=>{
  let calls=0;
  const mf=new Miniflare(convertV4MiniflareOptions({modulesRoot:root,modules:[
    {type:'ESModule',path:resolve(root,'worker.js'),contents:`import {GET} from './route.js';export default{fetch(request){globalThis.fixtureUser=request.headers.get('X-Fixture-User');return GET(request);}}`},
    {type:'ESModule',path:resolve(root,'auth.js'),contents:`export async function getChatGPTUser(){return globalThis.fixtureUser?{userId:globalThis.fixtureUser,displayName:'Member'}:null;}`},
    compile('app/api/stats/route.ts','route'),...['statistics-server','statistics','settlements','group','domain'].map(name=>compile('lib/'+name+'.ts',name)),
  ],compatibilityDate:'2026-05-15',compatibilityFlags:['nodejs_compat'],d1Databases:['DB'],inspectorPort:0,
  outboundService:async request=>{
    calls++;const url=new URL(request.url);assert.equal(url.hostname,'external-api.kalshi.com');assert.equal(request.headers.has('KALSHI-ACCESS-KEY'),false);
    assert.ok(['/trade-api/v2/markets','/trade-api/v2/historical/markets'].includes(url.pathname));
    const historical=url.pathname.includes('historical');
    const tickers=url.searchParams.get('tickers').split(',');
    if(tickers.includes('FAIL'))return WorkerResponse.json({}, {status:503});
    return WorkerResponse.json({markets:tickers.filter(t=>historical?t==='OLD':t!=='OLD').map(ticker=>({ticker,market_type:'binary',status:'finalized',result:ticker==='NO'?'no':'yes',settlement_value_dollars:ticker==='NO'?'0.0000':'1.0000',notional_value_dollars:'1.0000',close_time:'2026-11-21T12:00:00Z',settlement_ts:'2026-11-21T13:00:00Z',yes_ask_dollars:'.99'}))});
  }}));
  try{
    const unauthorized=await mf.dispatchFetch('http://runtime.test/api/stats');assert.equal(unauthorized.status,401);assert.equal(calls,0);
    const db=await mf.getD1Database('DB');
    for(const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())for(const sql of readFileSync('drizzle/'+file,'utf8').split('--> statement-breakpoint').filter(s=>s.trim()))await db.prepare(sql).run();
    await db.exec("INSERT INTO groups VALUES('club','owner','Club',1000,10,'current','',0,null);");
    const vote=(ticker,price=.5,side='yes',direction=1)=>({ticker,side,direction,market:{ticker,event:'EVENT',title:ticker,category:'Moneyline',yes:price,no:.4,fetchedAt:'2026-11-20T12:00:00Z'}});
    const insert=async(user,round,votes)=>db.prepare('INSERT INTO ballots VALUES(?,?,?,?,1,?)').bind(user,round,'Alex',JSON.stringify(votes),'2026-11-20T12:00:00Z').run();
    await insert('private-id','past',[vote('OLD'),vote('OLD'),vote('NO',.8,'no'),vote('NO',.8,'yes',-1)]);
    await insert('private-id','current',[vote('LIVE')]);
    const get=async(path='/api/stats')=>mf.dispatchFetch('http://runtime.test'+path,{headers:{'X-Fixture-User':'member'}});
    const response=await get();assert.equal(response.status,200);assert.equal(response.headers.get('Cache-Control'),'no-store');
    let data=await response.json();assert.equal(data.openRoundVotes,1);assert.equal(data.people[0].up.scoredVotes,3);assert.equal(data.people[0].up.profitUnits,3.5);assert.equal(data.people[0].down.wins,1);assert.equal(calls,2);
    assert.doesNotMatch(JSON.stringify(data),/private-id/);assert.equal(data.people[0].records.find(r=>r.ticker==='OLD').price,.5);
    await get();await get('/api/stats?refresh=1');assert.equal(calls,2,'repeat visits/manual refresh respect the cache floor');
    await db.exec("UPDATE groups SET locked=1 WHERE id='club'");data=await (await get()).json();assert.equal(data.openRoundVotes,0);assert.equal(data.people[0].up.scoredVotes,4);
    await db.exec("UPDATE groups SET locked=0 WHERE id='club'");data=await (await get()).json();assert.equal(data.people[0].up.scoredVotes,3);
    await insert('another','past',[vote('FAIL')]);data=await (await get()).json();const failed=data.people.find(p=>p.up.unavailable===1);assert.ok(failed);assert.equal(failed.up.losses,0);assert.equal(data.failedMarkets,1);
    const stored=await db.prepare("SELECT votes FROM ballots WHERE user='private-id' AND round='past'").first();assert.equal(JSON.parse(stored.votes)[0].market.yes,.5,'current prices never rewrite historical entry odds');
  }finally{await mf.dispose();}
});
