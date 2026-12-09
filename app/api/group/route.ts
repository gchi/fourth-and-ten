import { context, failure, sameOrigin, state } from "@/lib/group";
import { DEFAULT_PARLAY_LEGS } from "@/lib/domain";
import { currentWeek } from "@/lib/nfl-schedule";
export async function GET(){try{return Response.json(await state(),{headers:{"Cache-Control":"no-store"}});}catch(e){return failure(e);}}
export async function PATCH(request:Request){
  try {
    sameOrigin(request);
    const {db,group}=await context();
    const body=await request.json() as Record<string, any>;
    if(body.action==="new-round") {
      if(body.round!==undefined && body.round!==group.round) return Response.json({error:"The round changed. Refresh before starting a new round."},{status:409});
      if(!group.locked) throw new Error("Lock the current round before starting a new one.");
      const result=await db.prepare("UPDATE groups SET round=?,top_n=?,locked=0,locked_week=NULL WHERE id='club' AND round=? AND locked=1").bind(crypto.randomUUID(),DEFAULT_PARLAY_LEGS,group.round).run();
      if(result.meta.changes!==1) return Response.json({error:"The round or its voting status changed. Refresh the group."},{status:409});
    } else if(body.action==="change-legs") {
      if(!Number.isInteger(body.topN) || body.topN<2 || body.topN>20) throw new Error("Choose between 2 and 20 winning picks.");
      if(body.round!==group.round || body.previous!==group.topN) return Response.json({error:"The ticket changed. Refresh and choose the leg count again."},{status:409});
      const result=await db.prepare("UPDATE groups SET top_n=? WHERE id='club' AND round=? AND top_n=?")
        .bind(body.topN,body.round,body.previous).run();
      if(result.meta.changes!==1) return Response.json({error:"The ticket changed. Refresh and choose the leg count again."},{status:409});
    } else if(body.action==="reopen") {
      if(body.round!==group.round) return Response.json({error:"The round changed. Refresh before reopening voting."},{status:409});
      const result=await db.prepare("UPDATE groups SET locked=0,locked_week=NULL WHERE id='club' AND round=? AND locked=1").bind(group.round).run();
      if(result.meta.changes!==1) return Response.json({error:"Voting is already open or the round changed. Refresh the group."},{status:409});
    } else if(body.action==="lock") {
      if(body.round!==undefined && body.round!==group.round) return Response.json({error:"The round changed. Refresh before locking voting."},{status:409});
      if(!group.locked) {
        const week=await currentWeek();
        const changed=await db.prepare("UPDATE groups SET locked=1,locked_week=? WHERE id='club' AND round=? AND locked=0").bind(JSON.stringify(week),group.round).run();
        if(changed.meta.changes!==1) return Response.json({error:"The round changed. Refresh the ticket."},{status:409});
      }
    } else {
      if(group.locked) throw new Error("This round is locked. Start a new round to change its settings.");
      const {name,budget,topN}=body;
      if(typeof name!=="string"||name.trim().length<1||name.trim().length>60) throw new Error("Use a group name between 1 and 60 characters.");
      if(!Number.isInteger(budget)||budget<100||budget>100000) throw new Error("Choose a total stake between $1 and $1,000.");
      if(!Number.isInteger(topN)||topN<2||topN>20) throw new Error("Choose between 2 and 20 winning picks.");
      if(body.round!==undefined && body.round!==group.round) return Response.json({error:"The round changed. Reopen settings."},{status:409});
      const update=await db.prepare("UPDATE groups SET name=?,budget=?,top_n=? WHERE id='club' AND round=? AND locked=0 AND top_n=? AND name=? AND budget=?")
        .bind(name.trim(),budget,topN,group.round,body.previous??group.topN,body.previousName??group.name,body.previousBudget??group.budget).run();
      if(update.meta.changes!==1) return Response.json({error:"The ticket changed. Reopen settings."},{status:409});
    }
    return Response.json(await state());
  }catch(e){return failure(e);}
}
