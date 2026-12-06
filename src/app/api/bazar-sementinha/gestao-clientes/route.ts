import { NextResponse } from 'next/server';
import { requireBazarSession, sessionErrorStatus, normalizeClientName } from '@/lib/bazar-sementinha';
import { brazilPhone, type ContactRow, type ContactStatus } from '@/lib/bazar-contact-export';
import { supabaseAdmin } from '@/lib/supabase-admin';
export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store' };
export async function GET(request: Request) {
  try {
    await requireBazarSession(request);
    const rows: ContactRow[] = [];
    const permissions = new Map<string, {phone: string; status: ContactStatus}>();
    for (let offset=0;;offset+=500) {
      const r = await supabaseAdmin.from('bazar_client_contact_permissions').select('client_id,phone,status').order('client_id').range(offset,offset+499);
      if (r.error) throw r.error;
      for (const item of r.data || []) permissions.set(item.client_id, item);
      if ((r.data || []).length < 500) break;
    }
    for (let offset=0;;offset+=500) {
      const r = await supabaseAdmin.from('bazar_clients').select('id,event_id,name,whatsapp,created_at,updated_at').order('id').range(offset,offset+499);
      if (r.error) throw r.error;
      for (const item of r.data || []) {
        const phone = brazilPhone(item.whatsapp), permission = permissions.get(item.id);
        rows.push({...item, phone, status: phone && permission?.phone === phone ? permission.status : 'unknown'});
      }
      if ((r.data || []).length < 500) break;
    }
    const counts = new Map<string,{count:number;total:number}>();
    for(let offset=0;;offset+=500) {
      const r=await supabaseAdmin.from('bazar_orders').select('id,client_id,total_amount').neq('status','cancelado').neq('status','excluido').order('id').range(offset,offset+499);
      if(r.error)throw r.error;
      for(const item of r.data||[]){const acc=counts.get(item.client_id)||{count:0,total:0};acc.count++;acc.total+=Number(item.total_amount||0);counts.set(item.client_id,acc);}
      if((r.data||[]).length<500)break;
    }
    return NextResponse.json({clients: rows.map(r=>({...r,orderCount:counts.get(r.id)?.count||0,sold:counts.get(r.id)?.total||0}))}, {headers});
  } catch (error) { return NextResponse.json({error: 'Não foi possível carregar clientes. Verifique a sessão e a migração BS.'}, {status:sessionErrorStatus(error),headers}); }
}
export async function PATCH(request: Request) {
  try {
    await requireBazarSession(request);
    const b = await request.json();
    const id = String(b.id || ''), name = String(b.name || '').trim(), raw = String(b.whatsapp || '').trim();
    const phone = brazilPhone(raw);
    if (!name || name.length > 200 || (raw && !phone) || !['authorized','refused','unknown'].includes(b.status) || (b.status !== 'unknown' && !phone)) return NextResponse.json({error:'Confira nome, telefone brasileiro com DDD e autorização.'},{status:400,headers});
    const current = await supabaseAdmin.from('bazar_clients').select('id,event_id,name,whatsapp,updated_at').eq('id',id).single();
    if (current.error || !current.data) return NextResponse.json({error:'Cadastro não encontrado.'},{status:404,headers});
    if (current.data.updated_at !== b.updatedAt) return NextResponse.json({error:'Cadastro alterado por outra operação. Atualize a lista.'},{status:409,headers});
    const oldPermission = await supabaseAdmin.from('bazar_client_contact_permissions').select('phone,status,evidence').eq('client_id',id).maybeSingle();
    if (oldPermission.error) throw oldPermission.error;
    const previous = oldPermission.data?.phone === phone ? oldPermission.data?.status : 'unknown';
    const evidence = String(b.evidence || '').trim();
    if (b.status !== previous && (!evidence || evidence.length > 500)) return NextResponse.json({error:'Registre a origem da autorização ou recusa (até 500 caracteres).'}, {status:400,headers});
    if (b.status !== 'unknown' && previous === b.status && !oldPermission.data?.evidence && !evidence) return NextResponse.json({error:'Registre a origem da autorização ou recusa.'},{status:400,headers});
    const result = await supabaseAdmin.rpc('bazar_bs_save_contact', {p_id:id,p_updated_at:b.updatedAt,p_name:name,p_normalized:normalizeClientName(name),p_phone:phone,p_status:b.status,p_evidence:evidence || (previous === b.status ? oldPermission.data?.evidence || '' : '')});
    if (result.error) {
      if (result.error.code === '23505') return NextResponse.json({error:'Já existe cliente com esse nome no evento. Não houve fusão automática.'},{status:409,headers});
      if (result.error.code === '40001') return NextResponse.json({error:'Cadastro mudou. Atualize a lista.'},{status:409,headers});
      throw result.error;
    }
    return NextResponse.json({ok:true},{headers});
  } catch (error) { return NextResponse.json({error:'Não foi possível salvar o cliente.'},{status:sessionErrorStatus(error),headers}); }
}
