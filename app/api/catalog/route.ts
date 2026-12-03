import { catalog } from "@/lib/kalshi";
import { currentWeek } from "@/lib/nfl-schedule";
export async function GET() {
  try {
    const [series,week]=await Promise.all([catalog(),currentWeek()]);
    return Response.json({series:series.filter(s=>s.league==="NFL"),week}, {headers:{"Cache-Control":"private, max-age=300"}});
  }
  catch(e) {return Response.json({error:(e as Error).message},{status:502});}
}
