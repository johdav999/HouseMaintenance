import assert from 'node:assert/strict';
import { reminderDue, reminderStorageKey, seasonalSuggestions } from '../src/domain/upkeep.ts';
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
console.log('Upkeep suggestion and reminder checks passed.');
