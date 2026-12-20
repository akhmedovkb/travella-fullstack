const test = require('node:test');
const assert = require('node:assert/strict');
const { PGlite } = require('@electric-sql/pglite');
const { inspectRequest, parse } = require('../ai/groupTourText');
const { createPrivateGroupAssistant } = require('../telegram/handlers/groupAssistantPrivate');
const { createAutoReplyLog } = require('../services/telegramAutoReplyLog');

const today = '2026-12-20';
const cases = [
  ['Египетка 4 одамга отказной тур борми', 'uzc', /Қайси санада/],
  ['В Египет есть отказные на 28 декабря?', 'ru', /Сколько взрослых/],
  ['Misrga 2 kishiga 28 dekabr bormi?', 'uz', /Nechta katta/],
  ['Египет на двоих 28 декабря?', 'ru', /2 чел\.[\s\S]*Сколько взрослых/],
  ['Египет 28.12 2+2?', 'ru', /2 взр\. \+ 2 дет\./],
  ['Дай туры в Вьетнам', 'ru', /Вьетнам[\s\S]*Когда хотите вылететь/],
];

test('short trip requests with mixed scripts, inflections and no question mark', () => {
  for (const [text, lang] of [
    ['Египет 28.12 2+2', 'ru'], ['Вьетнам на 2-х завтра?', 'ru'],
    ['Скиньте туры в Дубай', 'ru'], ['Дайте варианты в Египет', 'ru'],
    ['Дубай есть?', 'ru'], ['Вьетнам на двоих', 'ru'], ['Мисрга 2 кишига', 'uzc'],
    ['Misrga bor mi?', 'uz'], ['Египет 28.12.2026 2+2?', 'ru'],
    ['Мисрга 28.12 2+2?', 'uzc'], ['Мисрга икки кишига эртага?', 'uzc'],
    ['Dubayga 2+1 28.12?', 'uz'], ['Misrga ikki kishiga 28 dekabr?', 'uz'],
    ['Misrga tur topib bering', 'uz'], ['Шармга тур кк', 'uzc'],
  ]) assert.equal(parse(text,today)?.lang,lang,text);
  assert.deepEqual(parse('Египет 28.12 2+2?',today).party, {adults:2, children:2, infants:0});
  assert.deepEqual(parse('Египет на двоих 28 декабря?',today).party, {total:2});
  assert.deepEqual(parse('Мисрга икки кишига эртага?',today).party, {total:2});
});

test('ads, non-travel chatter, contacts and links are not journaled as questions', () => {
  for (const s of ['Кому нужен тур в Египет на 28.12?', 'Продаю тур в Египет 28.12 2+2',
    'Misrga 2+2 28.12 sotiladi','Мисрга тур кимга керак?', 'Какая погода в Египте 28.12?',
    'Спасибо!', 'У кого есть зарядка?', 'Египет 28.12 2+2 2400 USD', 'Египет 28.12 2+2 2400$',
    'Есть тур в Египет? https://example.com', 'Дай туры в Шарм +998 99 999 99 99',
    'Я купил тур в Египет на двоих', 'В Египте кто был 28.12?',
  ]) assert.equal(inspectRequest(s,today),undefined,s);
});

test('unmentioned group messages, journal separation, anti-spam and Telegram redelivery',async t=>{
  const db = new PGlite();
  t.after(()=>db.close());
  const pool = {
    query:(sql,args)=>sql.includes('CREATE TABLE') ? db.exec(sql) : db.query(sql,args),
    connect:async()=>({ query:(sql,args)=>db.query(sql,args), release(){} }),
  };
  const log=createAutoReplyLog(pool);
  let active=true, reserve=true, searches=0;
  const bot=createPrivateGroupAssistant({
    pool,autoTours:true,now:()=>Date.parse(today+'T09:00:00Z'),
    store:{initialize:async()=>{},autoEnabled:async()=>active,enabled:async()=>true,reserve:async()=>reserve},
    handoffs:{initialize:async()=>{}},
    model:{ready:()=>true,interpret:async()=>assert.fail('external model')},
    search:async f=>{
      if (f.destination[0] === '__travella_group_assistant_probe__') return [];
      searches++;
      assert.equal(f.start,'2026-12-28');
      assert.equal(f.end,f.start);
      assert.ok(f.destination.includes('Египет'));
      return [{id:99,start:f.start,adults:2,children:2,infants:0,price:2000,currency:'USD',priceBasis:'total'},
        {id:100,start:f.start,adults:2,children:0}];
    },
  });
  await bot.initialize();
  async function send(text,id,group=-10077,owner=7,extra={}) {
    const out=[];
    await bot({message:{text,message_id:id,...extra},from:{id:owner},chat:{id:group,type:'supergroup'},
      botInfo:{id:999,username:'test_bot'},reply:async(text,opts)=>{
        assert.equal(opts.reply_parameters.message_id,id);
        out.push(text);return {message_id:id+1000};
      }},()=>{});
    return out;
  }
  async function read(status='',language=''){
    let data;
    await log.report({query:{status,language}},{json:r=>{data=r;}});
    return data.items;
  }
  for(const [idx,[text,lang,pattern]] of cases.entries()){
    const out=await send(text,idx+1,-10001-idx);
    assert.equal(out.length,1,text);
    assert.match(out[0],pattern);
    const [row]=await read();
    assert.equal(row.language,lang);
    assert.equal(row.question,text);
    assert.equal(row.answer,out[0]);
    assert.equal(row.status,'confirmed');
    if(idx===4)assert.deepEqual(row.offers.map(x=>x.id),[99]);
  }
  assert.equal(searches,1);
  assert.equal((await read('skipped')).length,0);
  active=false;
  await send('Египет?',20);
  active=true;
  await send('Египет?',21);
  await send('Египет?',21);
  await send('Misrga chipta bormi?',22);
  await send('Тур в Египет норм?',23);
  await send(cases[0][0],24,-10077,7,{forward_origin:{}});
  await send(cases[0][0],25);
  await send(cases[0][0],25);
  await send(cases[0][0],26);
  await send(cases[1][0],27);
  await send(cases[5][0],28);
  await send(cases[5][0],29,-10077,8);
  await send(cases[5][0],30,-10077,9);
  reserve=false;
  await send(cases[4][0],31,-10099);
  const missed=await read('skipped');
  assert.deepEqual(missed.map(r=>r.skip_reason),['daily_limit','group_rate','user_rate','repeat',
    'forwarded','unclear_intent','other_service','insufficient_context']);
  assert.equal((await read('skipped','uz')).length,1);
  assert.ok(missed.every(r=>!r.reply_id && !r.answer && !r.error_code && !r.confirmed_at));
  assert.equal((await read()).length,9);
  assert.equal((await read('confirmed')).length,9);
});
