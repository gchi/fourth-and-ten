import { lifetimeStatistics } from "@/lib/statistics-server";
export async function GET(request:Request){
  try{return Response.json(await lifetimeStatistics(new URL(request.url).searchParams.get("refresh")==="1"),{headers:{"Cache-Control":"no-store"}});}
  catch(error){const unauthenticated=(error as Error).message.startsWith("Sign in");return Response.json({error:unauthenticated?"Sign in to view the league’s lifetime stats.":"Statistics could not be loaded. Please refresh shortly."},{status:unauthenticated?401:503,headers:{"Cache-Control":"no-store"}});}
}
