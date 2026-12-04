import test from 'node:test';
import assert from 'node:assert/strict';
import {reportFilter} from '../src/refinements.js';
import {periodBounds,inPeriod,utilization} from '../src/analytics.js';
import {createRpcBackend} from '../runtime/backend.mjs';
test('competência brasileira usa o mesmo limite no filtro e no cálculo',()=>{
 const date='2026-12-01T01:30:00Z';
 assert.equal(reportFilter({from:'2026-11-30',to:'2026-11-30'}).date(date),true);
 assert.equal(inPeriod(date,periodBounds({from:'2026-11-30',to:'2026-11-30'})),true);
});
test('histórico de manutenção e prévia financeira não vazam custos',async()=>{
 const security={permissionFor:()=> 'reports:read',authorize:async({permission})=>{if(permission==='finance:read')throw Error('permission denied');return {user:{id:'u',roles:['viewer']}}}};
 const backend=createRpcBackend({presentation:{services:{security},action:async()=>true}});
 for(const type of ['maintenance-history','vehicle-profit','cash-flow'])await assert.rejects(()=>backend.action({screenId:'reports',action:'preview',input:{type},auth:{}}),/permission denied/);
});
test('ocupação separa trabalho produtivo de manutenção sem duplicar sobreposição',()=>{
 const r=utilization({vehicles:[{assetId:'V'}],from:'2026-01-01T00:00:00Z',to:'2026-01-01T10:00:00Z',jobs:[{assetId:'V',startedAt:'2026-01-01T00:00:00Z',completedAt:'2026-01-01T04:00:00Z'}],maintenance:[{assetId:'V',startedAt:'2026-01-01T03:00:00Z',completedAt:'2026-01-01T05:00:00Z'}]})[0];
 assert.equal(r.occupiedHours,5);assert.equal(r.productiveHours,4);assert.equal(r.maintenanceHours,2);assert.equal(r.utilizationPercent,40);
});
