import {test} from "node:test";
import assert from "node:assert/strict";
import {conflict,initial,totalCapacity,validSize} from "../src/lib/organizacao-em-harmonia/tucxa-ag49.ts";
const a={id:"1",name:"A",allows:false}, b={id:"2",name:"B",allows:true};
const check=(rows,entity)=>conflict("Ana","2027-02-01",rows,entity.id,entity.allows);
test("AG49 uma combinação autorizada em qualquer direção",()=>{
 assert.equal(check([a],b),"");
 assert.equal(check([b],a),"");
 assert.equal(check([],a),"");
});
test("AG49 restrição entre duas entidades explica origem, pessoa e data",()=>{
 const result=check([a],{...b,allows:false});
 for(const part of ["Ana","01/02/2027","com A","Nenhuma"])assert.ok(result.includes(part));
});
test("AG49 repetição e terceiro atendimento",()=>{
 assert.match(check([b],b),/mesma entidade/);
 assert.match(check([a,b],{...a,id:"3"}),/limite/);
});
test("AG49 total considera capacidade de lotadas e ignora suspensas",()=>{
 assert.equal(totalCapacity([{isAvailable:true,capacity:4,available:0},{isAvailable:true,capacity:6},{isAvailable:false,capacity:10}]),10);
 assert.equal(totalCapacity([]),0);
});
test("AG49 iniciais e limite de paginação",()=>{
 assert.equal(initial(" Áurea"),"A");
 assert.equal(initial("ç"),"C");
 assert.deepEqual([0,1,10,15,100,101,1.5].map(validSize),[false,true,true,true,true,false,false]);
});
