function bundleCoverage(rows, project) {
 const byKey=new Map(rows.map(row=>[row.key,row]));
 const bundles=(project.component_items||[]).filter(item=>item.coverage_keys?.length);
 const owners=new Map();
 for(const bundle of bundles){
  const row=byKey.get(bundle.key);if(!row)continue;
  const covered=[...new Set([bundle.key,...bundle.coverage_keys])];
  for(const key of covered){if(!byKey.has(key))throw Object.assign(Error('A bundled service no longer exists in the programme'),{status:409});if(owners.has(key)&&owners.get(key)!==bundle.key)throw Object.assign(Error('A service cannot belong to two packages'),{status:409});owners.set(key,bundle.key);}
  const days=[...new Set(covered.flatMap(key=>byKey.get(key).context.day_numbers))].sort((a,b)=>a-b);
  const first=byKey.get(covered.find(key=>byKey.get(key).day_number===days[0]))||row;
  const last=byKey.get(covered.find(key=>byKey.get(key).context.day_numbers.includes(days.at(-1))))||row;
  row.context={...row.context,coverage_keys:covered,day_numbers:days,start_date:first.context.start_date,end_date:last.context.end_date};
  row.title=`${bundle.label} · дни ${days.join('–')}`.slice(0,180);
  row.brief+='\n\nЕдиный пакет: '+covered.map(key=>byKey.get(key).title).join('; ')+'. Цена за весь пакет начисляется один раз. Отдельно покрытые услуги не суммировать.';
 }
 return rows.map(row=>owners.has(row.key)&&owners.get(row.key)!==row.key?{...row,selected:false,applicability:'covered',context:{...row.context,covered_by:owners.get(row.key),applicability:'covered'}}:row);
}
module.exports={bundleCoverage};
