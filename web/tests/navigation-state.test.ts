import test from 'node:test';
import assert from 'node:assert/strict';
import {restoreNavigation} from '../src/utils/navigationState.ts';
test('restores note/library area and only valid category IDs',()=>{
 assert.deepEqual(restoreNavigation('{"area":"note","category":"work","libraryCategory":"life"}',['work','life'],'all'),{area:'note',category:'work',libraryCategory:'life'});
 assert.deepEqual(restoreNavigation('{"area":"library","category":"gone","libraryCategory":"gone"}',['work'],'all'),{area:'library',category:'all',libraryCategory:'all'});
});
test('legacy or corrupt preference safely restores tasks',()=>{
 assert.deepEqual(restoreNavigation(null,['work'],'all','work'),{area:'tasks',category:'work',libraryCategory:'all'});
 assert.deepEqual(restoreNavigation('{bad',[],'all','gone'),{area:'tasks',category:'all',libraryCategory:'all'});
});
