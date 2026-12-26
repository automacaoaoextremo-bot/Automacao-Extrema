import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {ag60DatePtBr,ag60MapReportRow,ag60GroupReport,ag60Divergences,ag60Summary,ag60PrintableReport} from "../src/lib/organizacao-em-harmonia/tucxa-ag60-report.ts";

const source=(extra={})=>({person_id:"person-a",full_name:"Pessoa Exemplo",current_name:"Entidade A",recommended_name:"Entidade B",
  status:"Divergente",entity_id:"entity-a",entity_name:"Entidade A",kind:"regular",valid_count:2,attendance_count:1,cancelled_count:1,
  current_count:2,recommended_count:3,total_count:5,tied_count:1,last_date:"2026-12-15",
  dates:[{date:"2026-10-13",status:"Compareceu"},{date:"2026-11-10",status:"Falta"},{date:"2026-12-15",status:"Cancelado"}],...extra});
test("AG60 conserva datas, quantidades e status distintos por entidade",()=>{
  const row=ag60MapReportRow(source());
  assert.equal(row["Datas e situação"],"13/10/2026 · Compareceu; 10/11/2026 · Falta; 15/12/2026 · Cancelado");
  assert.equal(row["Agendamentos válidos"],2);
  assert.equal(row["Comparecimentos registrados"],1);
  assert.equal(row.Cancelamentos,1);
  assert.equal(ag60DatePtBr("2026-12-15"),"15/12/2026");
});
test("AG60 agrupa pelo ID, sem misturar homônimos, e resume sem repetir pessoas",()=>{
  const rows=[source(),source({entity_id:"entity-b",entity_name:"Entidade B",valid_count:3,attendance_count:2}),
    source({person_id:"person-b",status:"Correto",current_name:"Entidade B"})].map(ag60MapReportRow);
  const groups=ag60GroupReport(rows);
  assert.equal(groups.length,2);
  assert.equal(groups[0].rows.length,2);
  assert.deepEqual(ag60Summary(groups),{people:2,correct:1,divergent:1,missing:0,ineligible:0,valid:7,attended:4});
  assert.deepEqual(ag60Divergences(groups).map(g=>g.id),["person-a"]);
});
test("AG60 lista divergentes e sem padrão, não casos sem histórico elegível",()=>{
  const groups=ag60GroupReport(["Divergente","Sem padrão","Correto","Sem histórico elegível"].map((status,i)=>ag60MapReportRow(source({person_id:"p"+i,status}))));
  assert.deepEqual(ag60Divergences(groups).map(g=>g.status),["Divergente","Sem padrão"]);
});
test("AG60 rejeita duplicata entre páginas e resultados inconsistentes",()=>{
  const first=ag60MapReportRow(source());
  assert.throws(()=>ag60GroupReport([first,first]),/duplicada/);
  assert.throws(()=>ag60GroupReport([first,ag60MapReportRow(source({entity_id:"b",current_name:"Mudou"}))]),/mudou/);
});
test("AG60 PDF escapa entradas, inclui detalhes e repete só divergências no final",()=>{
  const rows=[source({full_name:"<Exemplo>"}),source({person_id:"p-c",full_name:"Pessoa Correta",status:"Correto"})].map(ag60MapReportRow);
  const html=ag60PrintableReport(rows);
  assert.match(html,/&lt;Exemplo&gt;/);
  assert.doesNotMatch(html,/<Exemplo>/);
  assert.match(html,/13\/10\/2026 · Compareceu/);
  const end=html.split('class="ag60-differences"')[1];
  assert.match(end,/&lt;Exemplo&gt;/);
  assert.doesNotMatch(end,/Pessoa Correta/);
});
test("AG60 contrato SQL: regra única, Passes somente sem regular, histórico completo e permissões",()=>{
  const sql=readFileSync(new URL("../supabase/migrations/20261226160000_tucxa_ag60_relatorio_entidade_padrao.sql",import.meta.url),"utf8");
  assert.match(sql,/c.kind='regular' or not exists\(select 1 from candidates r where r.kind='regular'\)/);
  assert.match(sql,/c.n desc,\(c.entity_id is not distinct from p_current\) desc,c.last_day desc/);
  assert.match(sql,/count\(\*\) filter\(where c.valid and c.attended\)/);
  assert.match(sql,/jsonb_agg\(jsonb_build_object\('date'/);
  assert.match(sql,/source_contact_person_id is not distinct from a.person_id/);
  assert.match(sql,/ag38Exclusion/);
  assert.match(sql,/revoke all on function.*from public,anon,authenticated/i);
  assert.match(sql,/from oh_ag60_entity_defaults\(p_org\) d/);
  assert.match(sql,/function public.oh_ag60_report_snapshot/);
  assert.match(sql,/jsonb_array_length\(result\)>50000/);
});
