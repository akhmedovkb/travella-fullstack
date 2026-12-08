// Programme cards reference the saved calculation rows. Never clone NET into a
// day service: a multi-day package must still have just one accounting identity.
export function authorDayQuoteReferences(project,dayIndex){
 const groups=new Map();
 for(const quote of project?.requests||[]){
  if(!quote.entered_by_owner||quote.net_price==null||quote.request_context?.obsolete)continue;
  const days=[...new Set((quote.request_context?.day_numbers?.length?quote.request_context.day_numbers:[quote.day_number]).map(Number))];
  if(!days.includes(dayIndex+1))continue;
  const key=quote.component_key;
  if(!groups.has(key))groups.set(key,{key,days,title:quote.title,kind:quote.request_context?.kind||'extras',quotes:[]});
  groups.get(key).quotes.push(quote);
 }
 return [...groups.values()].map(group=>({...group,quotes:group.quotes.sort((a,b)=>Number(!!b.selected&&b.cost_included!==false)-Number(!!a.selected&&a.cost_included!==false))}));
}
