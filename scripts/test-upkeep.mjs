import assert from 'node:assert/strict';
import { hooks } from "./register-typescript.mjs";

const { reminderDue, reminderStorageKey, seasonalSuggestions } = await import("../src/domain/upkeep.ts");
const { reviewEquipment } = await import("../src/domain/property-review.ts");
hooks.deregister();
const assets = [
  {id:'a',propertyId:'p',name:'Air filter',category:'ventilation'},
  {id:'b',propertyId:'p',name:'Gutters',category:'roof'},
  {id:'c',propertyId:'p',name:'Old boiler',category:'heating',retiredOn:'2025-01-01'},
  {id:'d',propertyId:'other',name:'Other',category:'roof'},
];
const spring = seasonalSuggestions('p', assets, '2026-04-01', '');
assert.equal(spring.length, 2);
assert.match(spring.find(s => s.assetId === 'a').reason, /filter/i);
assert.match(spring.find(s => s.assetId === 'b').reason, /drainage/i);
assert.notEqual(spring[0].key, seasonalSuggestions('p', assets, '2026-10-01', '')[0].key);
assert.notEqual(seasonalSuggestions('p', assets, '2026-01-01', '')[1].reason, seasonalSuggestions('p', assets, '2026-07-01', '')[1].reason);
assert.equal(seasonalSuggestions('p', assets, '2026-04-01', '', [{propertyId:'p', assetId:'a', completedOn:'2026-03-01'}]).length, 1);
assert.equal(seasonalSuggestions('p', assets, '2026-04-01', '', [], [{propertyId:'p', assetId:'b', status:'open', dueOn:'2026-05-01'}]).length, 1);
assert.equal(seasonalSuggestions('p', [{...assets[0], condition:'poor'}], '2026-04-01', '')[0].dueOn, '2026-04-01');
assert.equal(seasonalSuggestions('p', assets, '2026-12-01', '')[0].key, seasonalSuggestions('p', assets, '2027-01-03', '')[0].key);
assert.equal(seasonalSuggestions('p', [...Array(35).fill({ propertyId:'p', name:'Unknown', category:'Other' }), ...assets], '2026-04-01', '').length, 2);
assert.equal(seasonalSuggestions('p', [{...assets[0], category:'Other', name:'Unknown', condition:'poor'}], '2026-04-01', '')[0].dueOn, '2026-04-01');
assert.equal(new Set(spring.map(s => s.key)).size, spring.length);
assert.equal(reminderDue({status:'open', dueOn:'2026-04-01'}, '2026-04-02'), true);
assert.equal(reminderDue({status:'open', dueOn:'2026-04-01', snoozedUntil:'2026-04-03'}, '2026-04-02'), false);
assert.equal(reminderDue({status:'completed', dueOn:'2026-04-01'}, '2026-04-02'), false);
assert.notEqual(reminderStorageKey('account:a', 'p', 't', '2026-04-02'), reminderStorageKey('account:b', 'p', 't', '2026-04-02'));
const fixture = {
  assets: [
    ...assets,
    {id:"e",propertyId:"p",name:"Valve",category:"water",roomId:"r",location:"Above sink",condition:"good"},
    {id:"f",propertyId:"p",name:"Pump",condition:"fair"},
    {id:"g",propertyId:"p",name:"Tile",condition:"poor"},
    {id:"h",propertyId:"p",name:"Vent",condition:"good"},
    {id:"i",propertyId:"p",name:"Detector",condition:"good"},
  ],
  rooms: [{id:"r",propertyId:"other",name:"Wrong house"}, {id:"r",propertyId:"p",name:"Utility room"}],
  tasks: [
    {propertyId:"p",assetId:"a",title:"Clean",status:"open",dueOn:"2026-03-25",snoozedUntil:"2026-04-04"},
    {propertyId:"p",assetId:"a",title:"Replace",status:"open",dueOn:"2026-04-01"},
    {propertyId:"p",assetId:"b",title:"Completed",status:"completed",dueOn:"2026-03-25"},
    {propertyId:"other",assetId:"b",title:"Other task",status:"open",dueOn:"2026-03-25"},
    {propertyId:"p",assetId:"h",title:"Vent check",status:"open",dueOn:"2026-05-02"},
    {propertyId:"p",assetId:"i",title:"Test",status:"open",dueOn:"2026-05-01"},
  ],
  alerts: [
    {propertyId:"p",assetId:"e",status:"open",title:"Unusual flow"},
    {propertyId:"other",assetId:"b",status:"open",title:"Other alert"},
    {propertyId:"p",assetId:"b",status:"dismissed",title:"Resolved"},
  ],
};
const review = reviewEquipment(fixture,"p","2026-04-01");
assert.deepEqual(Object.fromEntries(review.map(({asset,state})=>[asset.id,state])),{
  a:"attention",b:"unknown",e:"attention",f:"upcoming",g:"attention",h:"recorded",i:"upcoming",
});
assert.equal(review.length,7);
assert.equal(review[0].asset.id,"a");
assert.match(review[0].reasons.join(" "),/overdue since 2026-03-25, reminder snoozed until 2026-04-04/);
assert.match(review[0].reasons.join(" "),/1 other open task/);
assert.equal(review.find(row=>row.asset.id==="e").location,"Utility room · Above sink");
assert.doesNotMatch(JSON.stringify(review),/Wrong house|Resolved|Other task|Other alert|Old boiler/);
assert.equal(reviewEquipment(fixture,"elsewhere","2026-04-01").length,0);
console.log("Upkeep suggestions, property health, room scope and reminders passed.");
