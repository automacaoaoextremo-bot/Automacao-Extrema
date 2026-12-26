import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { ag60MapReportRow, ag60PrintableReport } from "../src/lib/organizacao-em-harmonia/tucxa-ag60-report.ts";
const sql=readFileSync(new URL("../supabase/migrations/20261226190000_tucxa_ag60v3_entidade_ativa_contingencia.sql",import.meta.url),"utf8");
test("AG60 V3 só recomenda regular ativa ou Passes elegível",()=>{
 assert.match(sql,/c.kind='regular'/);
 assert.match(sql,/c.kind='passes' and a.allowed and not exists\(select 1 from regular\)/);
 assert.match(sql,/p_fallback,0::bigint,0::bigint,0::bigint,null::date/);
 assert.match(sql,/e.active is true and e.appointment_enabled is true/);
 assert.match(sql,/AG60 V3: contingência sem histórico falhou/);
});
test("AG60 V3 apresenta a recomendação sem fingir que Passes tem agendamentos",()=>{
 const r=ag60MapReportRow({person_id:"p1",entity_id:"e1",full_name:"Exemplo",current_name:"Regular A",recommended_name:"Passes",recommended_id:"e2",entity_name:"Regular A",kind:"regular_unavailable",status:"Divergente",valid_count:3,recommended_count:0});
 assert.equal(r["Entidade recomendada"],"Passes");
 assert.equal(r["Agend. da recomendada"],0);
 const html=ag60PrintableReport([r]);
 assert.match(html,/Passes \(0\)/);
 assert.match(html,/contingência sem histórico próprio/);
});
