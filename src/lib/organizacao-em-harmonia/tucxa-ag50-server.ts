import {supabaseAdmin} from "@/lib/supabase-admin";
type Recipient={person_id:string; recipient_id:string|null; phone:string; recipient_name:string; origin:string};
type Row={person_id?:string|null;whatsapp?:string|null;notification_contact_name?:string|null;notification_contact_whatsapp?:string|null};

async function resolve(org:string,ids:string[]){
  const out=new Map<string,Recipient>();
  for(let offset=0;offset<ids.length;offset+=100){
    const {data,error}=await supabaseAdmin.rpc("oh_ag50_recipients",{p_org:org,p_ids:ids.slice(offset,offset+100)});
    if(error)throw error;
    for(const row of (data||[]) as Recipient[])out.set(row.person_id,row);
  }
  return out;
}
export async function recipientFor(org:string,id:string){
  const result=(await resolve(org,[id])).get(id);
  if(!result?.phone)throw new Error("Confira o contato do consulente antes de agendar.");
  return result;
}
// Alterar somente a copia usada para envio. Um cadastro inativo nunca reutiliza um numero antigo.
export async function resolveRecipients(org:string,rows:Row[]){
  const ids=[...new Set(rows.flatMap(r=>r.person_id?[r.person_id]:[]))];
  const index=await resolve(org,ids);
  for(const r of rows){
    if(!r.person_id)continue;
    const result=index.get(r.person_id);
    r.whatsapp=r.notification_contact_whatsapp=result?.phone||"";
    r.notification_contact_name=result?.recipient_name||"";
  }
}
