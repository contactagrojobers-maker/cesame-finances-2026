const C = require(require("path").join(__dirname, "..", "changes.js"));
const assert = require('assert');
const clone = o => JSON.parse(JSON.stringify(o));
let server = { incomes:[{id:'E1',amount:10}], expenses:[{id:'S1',amount:5,status:'à valider'},{id:'S2',amount:7}], planned:[], teachers:[], requests:[], audit:[{text:'a'}], schooling:{specialties:[],learners:[{id:'L1',name:'Ana'}],payments:[]}, trainingModules:[], permanentStaff:[{id:'P1'}], forecasts:[] };
// Deux navigateurs partent de la même version
const baseA = C.pick(clone(server)), baseB = C.pick(clone(server));
const A = clone(baseA), B = clone(baseB);
A.incomes.unshift({id:'E2',amount:20}); A.audit.unshift({text:'A ajoute E2'}); A.expenses[0].status='payée';
B.expenses = B.expenses.filter(x=>x.id!=='S2'); B.schooling.learners.push({id:'L2',name:'Bob'}); B.audit.unshift({text:'B supprime S2'});
const cA = C.diff(baseA, A), cB = C.diff(baseB, B);
assert.equal(C.validate(cA), null); assert.equal(C.validate(cB), null);
C.apply(server, cA); C.apply(server, cB);
assert.deepEqual(server.incomes.map(x=>x.id), ['E2','E1']);
assert.deepEqual(server.expenses, [{id:'S1',amount:5,status:'payée'}]);
assert.deepEqual(server.schooling.learners.map(x=>x.id), ['L1','L2']);
assert.deepEqual(server.audit.map(x=>x.text), ['B supprime S2','A ajoute E2','a']);
assert.deepEqual(server.permanentStaff, [{id:'P1'}]); // jamais touché
assert.ok(C.isEmpty(C.diff(C.pick(server), C.pick(clone(server)))));
assert.ok(C.validate({upsert:{'permanentStaff':[{id:'x'}]}})); // rubrique interdite refusée
assert.ok(C.validate({upsert:{'incomes':[{amount:1}]}}));      // élément sans id refusé
console.log('OK : les deux collaboratrices conservent leur travail');
