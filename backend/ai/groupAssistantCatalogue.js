const PAGE_SIZE=5;
function chronologicalOffers(offers){
  const key=o=>/^\d{4}-\d{2}-\d{2}/.test(o.start||'')?o.start.slice(0,10):'9999-99-99';
  return [...new Map(offers.map(o=>[o.id,o])).values()].sort((a,b)=>key(a).localeCompare(key(b))||a.id-b.id);
}
const labels={
 ru:{found:'Найдено вариантов',page:'Страница',order:'📅 По дате вылета: от ближайшей к последней',open:'Открыть карточку',private:'✏️ Изменить условия в личке',empty:'🔎 Подходящих вариантов сейчас нет.\n\nИзмените даты или направление в личном чате.',unknown:'Предложения без даты — в конце списка.'},
 uz:{found:'Topildi',page:'Sahifa',order:'📅 Uchish sanasi bo‘yicha: eng yaqinidan oxirgisigacha',open:'Taklifni ochish',private:'✏️ Shaxsiy chatda o‘zgartirish',empty:'🔎 Mos variantlar topilmadi. Shaxsiy chatda shartlarni o‘zgartiring.',unknown:'Sanasi ko‘rsatilmagan takliflar ro‘yxat oxirida.'},
 en:{found:'Found',page:'Page',order:'📅 Departure dates: earliest to latest',open:'Open offer',private:'✏️ Change search in private',empty:'🔎 No matching offers. Change your search in private.',unknown:'Offers without a date are listed last.'}
};
function groupCatalogueView(offers,{language='ru',page=0,token,url,formatOffers}){
 const w=labels[language]||labels.ru,sorted=chronologicalOffers(offers),pages=Math.max(1,Math.ceil(sorted.length/PAGE_SIZE)),current=Math.max(0,Math.min(page,pages-1)),offset=current*PAGE_SIZE,visible=sorted.slice(offset,offset+PAGE_SIZE);
 const blocks=visible.map((o,i)=>formatOffers([o],language).split('\n\n').slice(1).join('\n\n').replace(/^1\. /,(offset+i+1)+'. '));
 const text=sorted.length?`🔎 ${w.found}: ${sorted.length} · ${w.page} ${current+1}/${pages}\n${w.order}${sorted.some(o=>!o.start)?'\n'+w.unknown:''}\n\n`+blocks.join('\n\n'):w.empty;
 const rows=visible.map((o,i)=>[{text:`🌐 ${offset+i+1}. ${w.open}`,url:`https://travella.uz/marketplace?opened=${Number(o.id)}`}]);
 const cb=p=>'grp_list:'+p+':'+token;
 if(pages>1)rows.push([...(current>0?[{text:'◀️',callback_data:cb(current-1)}]:[]),{text:`${current+1} / ${pages}`,callback_data:cb(current)},...(current<pages-1?[{text:'▶️',callback_data:cb(current+1)}]:[])]);
 rows.push([{text:w.private,url}]);
 return {page:current,text,extra:{disable_web_page_preview:true,reply_markup:{inline_keyboard:rows}}};
}
module.exports={PAGE_SIZE,chronologicalOffers,groupCatalogueView};
