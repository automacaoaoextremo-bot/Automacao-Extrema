import test from "node:test";
import assert from "node:assert/strict";
import {agenda,confirmation,canManage,receptionLink} from "../src/lib/organizacao-em-harmonia/tucxa-doc56.ts";
const full={date:"2027-02-01",standard:{booked:5,capacity:5,available:0},entities:[{id:"p",isPass:true,isDefault:false}]};
const free={date:"2027-02-08",standard:{booked:4,capacity:5,available:1},entities:[{id:"a",isDefault:true}]};
test("Lotação preserva a primeira data, Passe e próxima vaga",()=>{
 const r=agenda([free,full]);assert.equal(r.first,full);assert.equal(r.next,free);assert.equal(r.pass.id,"p");assert.ok(r.full);
});
test("Disponibilidade permite reservar na primeira data",()=>assert.equal(agenda([free]).next,free));
test("Sem vaga elegível não se sugere reserva",()=>assert.equal(agenda([{...free,entities:[]}]).next,undefined));
test("Agenda vazia sem vaga falsa",()=>assert.equal(agenda([]).first,undefined));
test("Vínculo restrito não permite gerenciar reserva de terceiro",()=>{
 assert.equal(canManage(false,false,false),false);
 assert.equal(canManage(false,false,true),true);
 assert.equal(canManage(true,false,false),true);
 assert.equal(canManage(false,true,false),true);
});
test("Status da reserva não é confirmação de presença",()=>assert.notEqual(confirmation("pending"),confirmation("confirmed")));
test("Pedido de excedente contém data e Entidade",()=>{
 const u=new URL(receptionLink("5519989045150","A & B","08/02/2027"));
 assert.equal(u.hostname,"wa.me");assert.match(u.searchParams.get("text"),/A & B em 08\/02\/2027/);
});
