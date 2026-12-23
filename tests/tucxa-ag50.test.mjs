import {test} from "node:test";
import assert from "node:assert/strict";
import {firstTimeLabel} from "../src/lib/organizacao-em-harmonia/tucxa-ag50.ts";

test("AG50 sinaliza a permissão de cada entidade",()=>{
  assert.equal(firstTimeLabel("Flor de Lótus",true),"Primeira vez: Sim");
  assert.equal(firstTimeLabel("Outra entidade",false),"Primeira vez: Não");
});
test("AG50 omite a indicação nas filas especiais",()=>{
  for(const name of ["Passes"," PASSes (Equipe) "," PRIMEIRA   VEZ ","Primeira Vez - A"])
    assert.equal(firstTimeLabel(name,true),"");
});
