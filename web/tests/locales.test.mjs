import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const flatten=(object,prefix='')=>Object.entries(object).flatMap(([key,value])=>typeof value==='string'?[[prefix+key,value]]:flatten(value,prefix+key+'.'));
const locales=['en','zh','zh-Hant'].map(locale=>new Map(flatten(JSON.parse(readFileSync(new URL(`../src/locales/${locale}.json`,import.meta.url),'utf8')))));
// Compare semantic keys: languages legitimately have different plural categories.
const normalizePluralKeys=locale=>{
  const normalized=new Map();
  for(const [key,value] of locale){
    const base=key.replace(/_(zero|one|two|few|many|other)$/, '');
    if(normalized.has(base))assert.deepEqual(slots(normalized.get(base)),slots(value),key);
    normalized.set(base,value);
  }
  return normalized;
};
const slots=value=>[...value.matchAll(/{{(.*?)}}/g)].map(match=>match[1]).sort();
const semanticLocales=locales.map(normalizePluralKeys);
for(const locale of semanticLocales){assert.deepEqual([...locale.keys()].sort(),[...semanticLocales[0].keys()].sort());for(const[key,value]of semanticLocales[0])assert.deepEqual(slots(locale.get(key)),slots(value),key);}
assert.match(locales[2].get('ai_page.text_001'),/讀取/);
assert.equal(locales[2].get('preferences.title'),'設定');
for(const locale of locales){
  assert(locale.has('capture.app_conflict'));
  assert(locale.has('shortcuts.error_capture'));
}
console.log('Three-locale key and interpolation parity passed');

for(const [index,language] of ['en','zh','zh-Hant'].entries()){
 const locale=locales[index],base='collections.record_count';
 for(const category of new Intl.PluralRules(language).resolvedOptions().pluralCategories){
  assert(locale.has(`${base}_${category}`)||locale.has(base),`${language}: missing ${category} count form`);
 }
}
