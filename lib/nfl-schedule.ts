import type { FootballWeek, Game } from "./football-week";

const eastern = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
});
function gameDay(instant: string | number) {
  const date = new Date(instant);
  return Number.isFinite(date.getTime()) ? eastern.format(date) : "";
}

const scoreboard = "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard";
type Competition = {timeValid?:boolean; venue?:{indoor?:boolean}; competitors?:{homeAway:string;team?:{abbreviation?:string}}[]};
type Event = {
  date:string; season?:{year:number;type:number}; week?:{number:number};
  competitions?:Competition[]; status?:{type?:{completed?:boolean}};
  weather?:{displayValue?:string;temperature?:number};
};
type Entry = {label:string;value:string;startDate:string;endDate:string};
type Board = {season?:{year:number;type:number};week?:{number:number};events?:Event[];
  leagues?:{calendar?:{value:string;entries?:Entry[]}[]}[]};
const codes:Record<string,string> = {JAX:"JAC",WSH:"WAS"};
function teamCode(c:Competition,side:string,nfl:boolean) {
  const code=c.competitors?.find(t=>t.homeAway===side)?.team?.abbreviation;
  return code && (nfl && codes[code] || code);
}
function fixture(event:Event,nfl=true):Game|null {
  const c=event.competitions?.[0], day=gameDay(event.date);
  if(!c || !day) return null;
  const away=teamCode(c,"away",nfl), home=teamCode(c,"home",nfl);
  if(!away || !home) return null;
  const weather=event.weather;
  const conditions=[typeof weather?.temperature==="number" ? weather.temperature+"°F" : "",weather?.displayValue].filter(Boolean).join(" · ");
  return {pair:away+home,day,kickoff:c.timeValid===false?null:event.date,indoor:c.venue?.indoor===true,forecast:conditions||null};
}
async function readBoard(url:string):Promise<Board> {
  const r=await fetch(url,{headers:{Accept:"application/json"},signal:AbortSignal.timeout(8000)});
  if(!r.ok) throw new Error("The NFL schedule is unavailable. Please retry.");
  return r.json() as Promise<Board>;
}
export async function resolveWeek(read=readBoard, now=Date.now()):Promise<FootballWeek> {
  let data=await read(scoreboard);
  const season=data.season;
  if(!season || !Array.isArray(data.events)) throw new Error("The NFL schedule is unavailable. Please retry.");
  const empty={id:"off-"+season.year,label:"NFL offseason",start:"",end:"",games:[]};
  if(season.type===4) return empty;
  const calendar=(data.leagues?.[0]?.calendar??[]).flatMap(c=>(c.entries??[]).map(week=>({...week,type:Number(c.value)})));
  const index=calendar.findIndex(c=>c.type===season.type && Number(c.value)===data.week?.number);
  if(index<0) throw new Error("The NFL week could not be verified. Please retry.");
  let entry=calendar[index];
  const weekEvents=(board:Board)=>board.events?.filter(e=>e.season?.year===season.year && e.season?.type===entry.type && e.week?.number===Number(entry.value))??[];
  let events=weekEvents(data);
  if(events.length && events.every(e=>e.status?.type?.completed && gameDay(e.date)<gameDay(now))) {
    const next=calendar[index+1];
    if(!next) return empty;
    entry=next;
    data=await read(scoreboard+"?"+new URLSearchParams({dates:String(season.year),seasontype:String(entry.type),week:entry.value}));
    if(data.week?.number!==Number(entry.value) || data.season?.type!==entry.type || data.season.year!==season.year) throw new Error("The next NFL week could not be verified. Please retry.");
    events=weekEvents(data);
  }
  const stage=entry.type===1?"NFL preseason ":entry.type===3?"NFL playoffs · ":"NFL ";
  return {id:[season.year,entry.type,entry.value].join("-"),label:stage+entry.label,
    // Calendar entries encode the league's week start/end dates at Pacific midnight.
    start:entry.startDate.slice(0,10),end:new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(entry.endDate)),
    games:events.map(e=>fixture(e)).filter((game):game is Game=>!!game)};
}
let cached:{at:number;week:FootballWeek}|undefined;
export async function currentWeek() {
  if(cached && Date.now()-cached.at < 300000) return cached.week;
  try {
    const week=await resolveWeek();cached={at:Date.now(),week};return week;
  } catch { throw new Error("The NFL schedule is unavailable. Please retry."); }
}


// College boards are grouped by division. Missing metadata never prevents weekly voting.
const collegeCache=new Map<string,{at:number;games:Game[]}>();
export async function collegeFixtures(series:string) {
  const division=series.includes("FCS") ? "81" : series.includes("D3") ? "35" : "80";
  const prior=collegeCache.get(division);
  if(prior && Date.now()-prior.at<300000) return prior.games;
  try {
    const board=await readBoard("https://site.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard?groups="+division+"&limit=100");
    const games=(board.events??[]).map(e=>fixture(e,false)).filter((g):g is Game=>!!g);
    collegeCache.set(division,{at:Date.now(),games});return games;
  } catch { return []; }
}
