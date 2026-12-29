import { supabaseAdmin as db } from "@/lib/supabase-admin";
import { organization, roster, config, agenda, ready, jobs, send } from "@/lib/organizacao-em-harmonia/av27-server";
export const dynamic="force-dynamic";
export const maxDuration=60;
export async function GET(req:Request){
  const secret=process.env.AV27_CRON_SECRET;
  if(!secret||req.headers.get("authorization")!=="Bearer "+secret)return new Response(null,{status:401});
  try{
    const now=Date.now(),org=await organization();
    const [rows,cfg,slots]=await Promise.all([roster(org),config(org),agenda(org,now)]);
    const due=jobs(rows,cfg,slots,now);
    const dry=!ready()||!cfg.enabled||new URL(req.url).searchParams.get("dry_run")!=="0";
    if(dry)return Response.json({dry:true,slots:slots.length,due:due.length});
    const {data:log,error}=await db.from("av27_log").select("person,day,lead").eq("org",org)
      .gte("created",new Date(now-3600000).toISOString());
    if(error)throw error;
    const queue=due.filter(j=>!log.some(r=>r.person===j.m.person&&r.day===j.s.day&&r.lead===j.lead));
    let tried=0,accepted=0;
    async function worker(){
      while(Date.now()-now<30000){
        const item=queue.shift();
        if(!item)break;
        const {m,s,lead}=item;
        const key={org,person:m.person,day:s.day,lead};
        const claim=await db.from("av27_log").insert(key);
        if(claim.error?.code==="23505")continue;
        if(claim.error)throw claim.error;
        tried++;
        const state=await send(m,s,async()=>{
          const [current,people,events]=await Promise.all([config(org),roster(org),agenda(org,Date.now())]);
          return current.enabled && jobs(people,current,events,Date.now()).some(j=>j.m.person===m.person &&
            j.m.key===m.key && j.m.grp===m.grp && j.s.start===s.start && j.s.mask===s.mask && j.lead===lead);
        }).catch(()=>"unknown");
        if(state==="accepted")accepted++;
        const result=await db.from("av27_log").update({state}).match(key);
        if(result.error)throw result.error;
      }
    }
    await Promise.all([worker(),worker(),worker()]);
    return Response.json({dry:false,tried,accepted,pending:queue.length});
  }catch{return Response.json({error:"av27_failed"},{status:500})}
}
