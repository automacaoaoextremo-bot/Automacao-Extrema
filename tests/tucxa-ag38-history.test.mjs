import test from "node:test";
import assert from "node:assert/strict";
import { historyStats, historyGroups, historyCsvCell } from "../src/lib/organizacao-em-harmonia/tucxa-ag38-history.ts";
const row = (id, date, extra={}) => ({ id, date, name:"Maria", personId:"person-"+id, entityId:"entity-a", created:"", status:"confirmado", arrival:"pending", priority:0, forwarded:false, archived:false, archiveReason:"", firstTime:false, excess:"", ...extra });
test("all records counted including cancellations; daily avg/min/max", () => {
 const rows = [row("1","2026-10-12",{arrival:"arrived",firstTime:true}),row("2","2026-10-12",{status:"cancelado",arrival:"arrived"}),row("3","2026-10-13",{archived:true,status:"cancelado",excess:"Excedente — Recepção"})];
 assert.deepEqual(historyStats(rows), {total:3,average:1.5,min:1,max:2,days:2,arrived:1,absent:0,canceled:1,archived:1,excess:1,firstTime:1});
});
test("no rows",()=>assert.deepEqual(historyStats([]),{total:0,average:0,min:0,max:0,days:0,arrived:0,absent:0,canceled:0,archived:0,excess:0,firstTime:0}));
test("homonyms and unidentified persons are not merged",()=>{
 const rows=[row("1","2026-10-12"),row("2","2026-10-12"),row("3","2026-10-12",{personId:""}),row("4","2026-10-12",{personId:""})];
 assert.equal(historyGroups(rows,"person",new Map()).length,4);
 assert.equal(historyGroups(rows,"entity",new Map()).length,1);
 assert.equal(historyGroups(rows,"month",new Map()).length,1);
});
test("CSV quoting and formula protection",()=>{
 assert.equal(historyCsvCell('a;b"c'),'"a;b""c"');
 assert.equal(historyCsvCell("=1+1"),'"\'=1+1"');
 assert.equal(historyCsvCell("normal"),'"normal"');
});

test('AG55 weekday grouping and period', async()=>{
 const {historyDetails,historyPeriod}=await import('../src/lib/organizacao-em-harmonia/tucxa-ag38-history.ts');
 const rows=[row('1','2026-10-12'),row('2','2026-10-13'),row('3','2026-10-19',{personId:'person-1'})];
 assert.equal(historyGroups(rows,'weekday',new Map()).find(g=>g.id==='1').total,2);
 assert.equal(historyDetails(rows,'weekday','2').length,1);
 assert.equal(historyDetails(rows,'person','person-1').length,2);
 assert.deepEqual(historyPeriod(rows),{first:'2026-10-12',last:'2026-10-19',people:2,entities:1});
});
