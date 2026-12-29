import { supabaseAdmin as db } from "@/lib/supabase-admin";
import { coordination, groupOf, hours } from "@/lib/organizacao-em-harmonia/av27";
import { organization, roster, config, agenda, ready, published } from "@/lib/organizacao-em-harmonia/av27-server";

export const dynamic="force-dynamic";
function reply(value:object,status=200){
  return Response.json(value,{status,headers:{"Cache-Control":"private, no-store"}});
}
async function handle(req:Request){
  const forbidden=()=>reply({error:"Acesso restrito à Coordenação."},403);
  const invalid=()=>reply({error:"Confira a seleção e atualize a página."},400);
  try {
    const token=req.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
    if(!token)return reply({error:"Entre para continuar."},401);
    const {data:{user},error}=await db.auth.getUser(token);
    if(error||!user)return reply({error:"Entre novamente."},401);
    const org=await organization();
    const [rows,cfg]=await Promise.all([roster(org),config(org)]);
    const matches=rows.filter(m=>m.uid===user.id);
    if(matches.length!==1)return reply({error:"É necessário um cadastro ativo de Filho da Corrente vinculado ao seu acesso."},403);
    const eligible=(m:typeof rows[number], c:typeof cfg)=>m.consent?c.options.filter(h=>m.leads?.includes(h)):[];
    const me=matches[0],admin=coordination(me.profile||{}),actor=me.person;
    const writable=process.env.VERCEL_ENV==="production" || process.env.AV27_ISOLATED_TEST_DB==="true";
    if(req.method==="GET"){
      const output={visible:await published(org),options:cfg.options,admin,writable,enabled:cfg.enabled,live:ready()&&cfg.enabled,
        me:{grp:me.grp,last:me.key.slice(-4),valid:me.valid,accepted:me.accepted,leads:eligible(me,cfg)}};
      if(!admin)return reply(output);
      const {data:log,error:err}=await db.from("av27_log").select("day,lead,state,created").eq("org",org).order("created",{ascending:false}).limit(20);
      if(err)throw Error();
      const slots=await agenda(org,Date.now());
      const people=rows.map(m=>({id:m.person,name:m.full_name,last:m.key.slice(-4),grp:m.grp,
        suggestion:groupOf(m.profile?.thursdayGroup||""),valid:m.valid,
        status:eligible(m,cfg).length?"Ativo":m.accepted?"Revisar":"Sem aceite"}))
        .sort((a,b)=>a.name.localeCompare(b.name,"pt-BR"));
      const pilot=process.env.AV27_PILOT_PERSON_ID?.trim();
      return reply({...output,people,log,pilot:!!pilot,slots:slots.map(s=>({...s,counts:cfg.options.map(h=>
        rows.filter(m=>(!pilot||pilot===m.person) && (m.grp&s.mask)!==0 && eligible(m,cfg).includes(h) && s.start-h*3600000>Date.now()).length)}))});
    }
    if(!writable)return reply({error:"Ambiente de consulta. Use uma base isolada para testar alterações."},403);
    const body=await req.json();
    if(body.action==="preferences"){
      const yes=body.accept===true;
      if(yes && !await published(org))return reply({error:"Adesões ainda não liberadas pela Coordenação."},403);
      const leads=yes?hours(body.leads,cfg.options):[];
      if(typeof body.accept!=="boolean" || (yes && (!me.valid||!me.grp||me.grp!==body.grp||!leads.length)))return invalid();
      const {data,error}=await db.from("av27_members").update({actor,accepted:yes,leads,contact:yes?me.key:null})
        .eq("org",org).eq("person",actor).eq("grp",me.grp).select("person").single();
      if(error||!data)return invalid();
    }else{
      if(!admin)return forbidden();
      if(body.action==="visibility"){
        if(typeof body.visible!=="boolean")return invalid();
        const {error}=await db.from("av28_visibility").upsert({org,actor,visible:body.visible});
        if(error)return reply({error:"Confira a migração AV28 e tente novamente."},500);
      }else if(body.action==="config"){
        const options=hours(body.options);
        if(!options.length||typeof body.enabled!=="boolean")return invalid();
        const {error}=await db.from("av27_config").upsert({org,actor,enabled:body.enabled,options});
        if(error)throw error;
      }else if(body.action==="group"){
        const target=rows.find(m=>m.person===body.id);
        if(!target||![0,1,2].includes(body.grp))return invalid();
        if(target.grp!==body.grp){
          const {error}=await db.from("av27_members").upsert({org,person:target.person,actor,grp:body.grp,accepted:false,leads:[],contact:null});
          if(error)throw error;
        }
      }else return invalid();
    }
    return reply({ok:true});
  }catch{return reply({error:"Não foi possível concluir. Confira a migração AV27 e a conexão."},500)}
}
export const GET=handle;
export const POST=handle;
