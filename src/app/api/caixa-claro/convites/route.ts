import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";

function fail(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: {"Cache-Control":"no-store"} });
}

/**
 * Convites administrativos. Nunca recebe family_id, role nem auth_user_id do navegador.
 * O servidor deriva a família do login autenticado e exige papel owner/admin.
 */
export async function POST(request: NextRequest) {
  const bearer = request.headers.get("authorization") ?? "";
  if (!/^Bearer\s+\S+$/i.test(bearer)) return fail("Faça login novamente.", 401);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anon || !service) return fail("Convites não configurados neste ambiente.", 503);

  let body: {memberId?: unknown; fullName?: unknown; email?: unknown};
  try { body = await request.json(); }
  catch { return fail("Solicitação inválida.", 400); }
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const fullName = typeof body.fullName === "string" ? body.fullName.trim().replace(/\s+/g," ") : "";
  const memberId = typeof body.memberId === "string" ? body.memberId.trim() : "";
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("Informe um e-mail válido.", 400);
  if (memberId && !/^[0-9a-f-]{36}$/i.test(memberId)) return fail("Cadastro selecionado inválido.",400);
  if (!memberId && (fullName.length < 3 || fullName.length > 120)) return fail("Informe o nome completo (3 a 120 caracteres).", 400);

  const auth = createClient(url, anon, {auth:{persistSession:false,autoRefreshToken:false}});
  const admin = createClient(url, service, {auth:{persistSession:false,autoRefreshToken:false}});
  const { data: verified, error: verifyError } = await auth.auth.getUser(bearer.replace(/^Bearer\s+/i,""));
  if (verifyError || !verified.user) return fail("Sessão inválida.", 401);

  const { data: current, error: memberError } = await admin
    .from("cc_family_members").select("id,family_id,role,active")
    .eq("auth_user_id",verified.user.id).eq("active",true).maybeSingle();
  if (memberError || !current || !["owner","admin"].includes(current.role)) return fail("Você não tem permissão para convidar membros.", 403);

  const { count, error: countError } = await admin.from("cc_family_members").select("id",{count:"exact",head:true}).eq("family_id",current.family_id);
  if (countError) return fail("Não foi possível validar os cadastros.",503);
  if (!memberId && (count ?? 0)>=15) return fail("Limite de cadastros atingido. Solicite uma revisão administrativa.",409);

  const { data: existingEmail, error: emailError } = await admin.from("cc_family_members")
    .select("id").ilike("email",email).limit(1);
  if (emailError) return fail("Falha ao validar e-mail.", 503);
  if (existingEmail?.length) return fail("Este e-mail já está vinculado. Consulte o responsável.", 409);

  if (memberId) {
    const { data: target, error: targetError } = await admin.from("cc_family_members")
      .select("id,auth_user_id").eq("family_id",current.family_id).eq("id",memberId).eq("active",true).maybeSingle();
    if (targetError || !target || target.auth_user_id) return fail("O cadastro não existe ou já possui acesso.",409);
  }

  // Configure CAIXA_CLARO_SITE_URL com uma URL autorizada no Supabase Auth.
  const rawSite = process.env.CAIXA_CLARO_SITE_URL;
  if (!rawSite) return fail("Configure CAIXA_CLARO_SITE_URL antes de habilitar convites.", 503);
  let redirectTo: string;
  try {
    const parsed = new URL(rawSite);
    if (parsed.protocol !== "https:" && parsed.hostname !== "localhost") throw new Error("Origem insegura");
    redirectTo = new URL("/solucoes/caixa-claro/login?modo=convite",parsed).toString();
  } catch { return fail("Endereço de convite não configurado corretamente.",503); }

  const { data: invite, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email,{redirectTo});
  if (inviteError || !invite.user) return fail("Não foi possível enviar o convite. O e-mail pode já possuir uma conta; nesse caso, faça o vínculo por um procedimento administrativo autorizado.",409);

  const result = memberId
    ? await admin.from("cc_family_members").update({auth_user_id:invite.user.id,email}).eq("id",memberId).eq("family_id",current.family_id).is("auth_user_id",null).select("id").single()
    : await admin.from("cc_family_members").insert({family_id:current.family_id,full_name:fullName,display_name:fullName.split(" ")[0],email,auth_user_id:invite.user.id,role:"member",active:true}).select("id").single();

  if (result.error || !result.data) {
    // O convite criou um usuário novo, mas o vínculo falhou. Evita acesso órfão.
    await admin.auth.admin.deleteUser(invite.user.id);
    return fail("O vínculo familiar não foi concluído. Nenhum acesso foi liberado. Corrija e tente novamente.",500);
  }
  return NextResponse.json({message:"Convite enviado. O acesso ficará disponível após a pessoa definir sua senha."},{status:201,headers:{"Cache-Control":"no-store"}});
}
