import { organization, published } from "@/lib/organizacao-em-harmonia/av27-server";

export const dynamic="force-dynamic";
export async function GET(){
  let visible=false;
  try { visible=await published(await organization()); }
  catch { visible=false; }
  return Response.json({visible},{headers:{"Cache-Control":"no-store"}});
}
