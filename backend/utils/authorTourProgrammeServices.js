const {AUTHOR_SUPPLIER_SERVICES,PROVIDER_SERVICE_CATEGORIES,TRANSPORT_SERVICE_CATEGORIES}=require('./providerServiceCatalog');
const aliases=require('../config/providerServiceAliases.json');
const catalog=new Map(AUTHOR_SUPPLIER_SERVICES.map(s=>[aliases[s.id]||s.id,s]));
function serviceDefinition(category){
 const id=aliases[category]||category,entry=catalog.get(id);
 if(entry)return {...entry,id};
 if(!PROVIDER_SERVICE_CATEGORIES.includes(id))return null;
 return {id,label:id,kind:id==='hall_rent'?'extras':id==='hotel_room'?'hotel':TRANSPORT_SERVICE_CATEGORIES.includes(id)?'transport':'guide'};
}
function programmeItems(project,details={}){
 const result=[],seen=new Set();
 if(details.programDays!==undefined&&(!Array.isArray(details.programDays)||details.programDays.length>60))throw Object.assign(Error('Invalid programme days'),{status:400});
 for(const [index,day] of (details.programDays||[]).entries()){
  if(!Array.isArray(day.services)||day.services.length>50)continue;
  for(const row of day.services){
   const def=serviceDefinition(row.category);
   if(!def||!/^[-a-f0-9]{36}$/.test(row.id||'')||seen.has(row.id)||!project.days[index])continue;
   if(result.length>=500)throw Object.assign(Error('Maximum 500 programme services'),{status:400});
   seen.add(row.id);
   const date=details.startDate&&/^\d{4}-\d{2}-\d{2}$/.test(details.startDate)?new Date(Date.parse(details.startDate)+index*86400000).toISOString().slice(0,10):null;
   const end=def.kind==='hotel'&&date?new Date(Date.parse(date)+86400000).toISOString().slice(0,10):date;
   const city=project.days[index].city,label=String(row.label||def.label).slice(0,180),key='tour:item:'+row.id;
   result.push({key,kind:def.kind,title:`${label} · день ${index+1} · ${city}`,day_number:index+1,period:row.period==='evening'?'evening':'day',city,date,selected:true,needs_program:!city||!date,applicability:'required',brief:`${label}. ${date||''}. ${city}. ${project.pax} guests.`,context:{source:'tour_elements',programme_service:true,programme_choice:row.selection||null,service_category:def.id,kind:def.kind,selected_values:[def.label],day_numbers:[index+1],city,start_date:date,end_date:end,pax:project.pax,currency:project.currency},programme_selection:row.selection||null});
  }
 }
 return result;
}
function mergeProgrammeItems(plan,project,details){
 const explicit=programmeItems(project,details);
 if(!explicit.length)return plan;
 const preserved=new Set(details.legacy_quote_keys||project.sourcing_context?.legacy_quote_keys||[]);
 return [...plan.filter(p=>preserved.has(p.key)||!explicit.some(e=>e.day_number===p.day_number&&e.kind===p.kind&&p.context?.day_numbers?.length===1&&(p.context.selected_values||[]).some(value=>require('./authorTourSupplierMatching').serviceSupports({category:e.context.service_category},value,e.kind)))),...explicit];
}
module.exports={programmeItems,mergeProgrammeItems,serviceDefinition};
