import { type BazarEvent, type BazarItemInput } from '@/lib/bazar-sementinha';
import { allowedAmount, sectorCategoryAllowed, validateSectors, QUICK_VALUE_KEY } from '@/lib/bazar-sectors';
import { supabaseAdmin } from '@/lib/supabase-admin';
export class SectorOrderError extends Error {}
type SavedItem = {id:string;kind:string;source_id:string|null;name:string;category_path:string|null;quantity:number;unit_price:number|string;sector_key?:string|null;sector_name?:string|null;sector_unit?:string|null};
export async function validateSectorOrder(event: BazarEvent, items:BazarItemInput[], originalOrderId?:string) {
  const sectors = validateSectors(event.sector_config || []);
  const originals = new Map<string,SavedItem>();
  if (originalOrderId) {
    const r=await supabaseAdmin.from('bazar_order_items').select('*').eq('event_id',event.id).eq('order_id',originalOrderId);
    if(r.error) throw r.error;
    for(const item of r.data||[]) originals.set(item.id,item);
  }
  const seen = new Set<string>();
  let visible:string[]=[];
  const menu = new Map<string,{id:string;name:string;category:string;price:number|string}>();
  if(sectors.length){const r=await supabaseAdmin.from('bazar_category_nodes').select('path').eq('event_id',event.id).eq('is_active',true).eq('is_visible',true);if(r.error)throw r.error;visible=(r.data||[]).map(c=>c.path);
    if(items.some(i=>i.kind==='menu')) {const m=await supabaseAdmin.from('bazar_menu_items').select('id,name,category,price').eq('event_id',event.id).eq('is_active',true);if(m.error)throw m.error;for(const row of m.data||[])menu.set(row.id,row);}
  }
  for(const item of items){
    if(!Number.isSafeInteger(item.quantity)||item.quantity<1||item.quantity>100000||!Number.isFinite(item.unitPrice)||item.unitPrice<0||Math.abs(item.unitPrice*100-Math.round(item.unitPrice*100))>0.000001||item.quantity*item.unitPrice>99999999.99)throw new SectorOrderError('Quantidade ou valor inválido.');
    const previous=item.originalItemId?originals.get(item.originalItemId):undefined;
    if(item.originalItemId){if(!previous||seen.has(item.originalItemId))throw new SectorOrderError('Item original inválido. Atualize o pedido.');seen.add(item.originalItemId);}
    if(item.kind==='menu'){
      if(item.sectorKey===QUICK_VALUE_KEY)throw new SectorOrderError('Registro rápido não se aplica ao cardápio.');
      item.sectorKey=null;item.sectorName=null;item.sectorUnit=null;
      if(sectors.length){
        const unchanged=previous&&previous.kind==='menu'&&previous.source_id===item.sourceId&&Number(previous.unit_price)===item.unitPrice&&previous.name===item.name&&(previous.category_path||null)===(item.categoryPath||null)&&item.quantity<=Number(previous.quantity);
        if(!unchanged){const m=item.sourceId?menu.get(item.sourceId):undefined;if(!m||Number(m.price)!==item.unitPrice)throw new SectorOrderError('Item ou preço do cardápio inválido. Atualize o catálogo.');item.name=m.name;item.categoryPath=m.category;}
      }
      continue;
    }
    const same=previous&&previous.kind==='bazar'&&(previous.sector_key||null)===(item.sectorKey||null)&&Number(previous.unit_price)===item.unitPrice&&(previous.category_path||null)===(item.categoryPath||null)&&previous.name===item.name&&(previous.source_id||null)===(item.sourceId||null);
    // Keep the recorded price/sector when only reducing or retaining an old quantity.
    if(same&&previous&&item.quantity<=Number(previous.quantity)){item.sectorName=previous.sector_name||null;item.sectorUnit=previous.sector_unit||null;continue;}
    if(!sectors.length){if(item.sectorKey)throw new SectorOrderError('Setores não habilitados neste evento.');continue;}
    const sector=sectors.find(s=>s.key===item.sectorKey&&s.active);
    if(!sector)throw new SectorOrderError('Selecione um setor ativo. Recarregue o catálogo se necessário.');
    if(sector.key===QUICK_VALUE_KEY&&(item.categoryPath||item.sourceId))throw new SectorOrderError('Registro rápido não aceita categoria nem produto vinculado.');
    if(!allowedAmount(sector,item.unitPrice))throw new SectorOrderError(`Valor não permitido no setor ${sector.name}.`);
    if(!sectorCategoryAllowed(sector,item.categoryPath||'',visible))throw new SectorOrderError(`Confira a categoria do setor ${sector.name}.`);
    item.name=`${sector.name} · ${new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(item.unitPrice)}`;
    item.sourceId=null;item.sectorName=sector.name;item.sectorUnit=sector.unit;
  }
  if(items.reduce((sum,i)=>sum+i.quantity*i.unitPrice,0)>99999999.99)throw new SectorOrderError('Total acima do limite.');
}
