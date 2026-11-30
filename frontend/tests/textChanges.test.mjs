import test from 'node:test';
import assert from 'node:assert/strict';
import {textChanges} from '../src/utils/textChanges.mjs';
for(const [old,current] of [['Отмена за 14 дней.','Отмена за 7 дней.'],['Welcome dinner','Romantic welcome dinner'],['Toshkent → Agra','Toshkent → Delhi'],['a\nb','a\n\nb'],['a a b','a b a'],['','Yangi matn'],['Deleted',''],['No changes','No changes'],['<script>old</script>','<script>new</script>'],['старый '.repeat(1200),'новый '.repeat(1200)]])test('reconstruct both texts: '+old.slice(0,25),()=>{const diff=textChanges(old,current);assert.equal(diff.filter(x=>x.kind!=='added').map(x=>x.text).join(''),old);assert.equal(diff.filter(x=>x.kind!=='removed').map(x=>x.text).join(''),current);});
test('pinpoint modified numerals and preserve surrounding Russian words',()=>{const diff=textChanges('Отмена за 14 дней.','Отмена за 7 дней.');assert.deepEqual(diff.filter(x=>x.kind!=='same'),[{kind:'removed',text:'14'},{kind:'added',text:'7'}]);});
