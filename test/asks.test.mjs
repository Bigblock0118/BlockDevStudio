import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isSession,parseAsk} from '../asks.mjs';
const block=v=>'```ask\n'+(typeof v==='string'?v:JSON.stringify(v))+'\n```';
test('a question is read only from one valid block that ends the reply',()=>{
  assert.deepEqual(parseAsk('Found it.\n'+block({question:' Which\n one? ',options:['A',{label:'B',detail:'x'},{},7,'C','D','E']})+'\n'),{question:'Which one?',options:[{label:'A',detail:''},{label:'B',detail:'x'},{label:'C',detail:''},{label:'D',detail:''}],context:'Found it.'});
  assert.deepEqual(parseAsk(block({question:'Why?'})).options,[]);
  assert.equal(parseAsk(block({question:'First?'})+'\nmore\n'+block({question:'Last?'})).question,'Last?');
  for(const bad of ['','No question.',block('not json'),block({question:''}),block({question:'x'})+'\nThen more text.',block('null')])assert.equal(parseAsk(bad),null);
});
test('only a plain conversation id is accepted',()=>{assert.ok(isSession('0a1b2c3d-1111-4222-8333-444455556666'));for(const bad of [null,'--last','0a1b2c3d-1111-4222-8333-444455556666 --x'])assert.equal(isSession(bad),false);});
