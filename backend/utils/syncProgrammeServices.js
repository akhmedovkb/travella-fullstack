const {randomUUID}=require('crypto');
const {programmeItems}=require('./authorTourProgrammeServices');
const {tariffOffer}=require('./authorTourTariffOffers');
async function syncProgrammeServices(db,project,details,owner){
 const plan=programmeItems(project,details),keys=plan.map(x=>x.key);
 await db.query("UPDATE author_tour_requests SET selected=FALSE,cost_included=FALSE WHERE project_id=$1 AND request_context->>'programme_service'='true' AND NOT(component_key=ANY($2::text[]))",[project.id,keys]);
 for(const item of plan){
  const selection=item.programme_selection;
  let price=null,valid=null,terms='',name='',flags={};
  if(selection){
   if(item.kind==='hotel'){
    const r=await require('./authorTourHotelOffers').hotelSelection(db,item,project,details,selection,require('./hotelQuote').quoteHotelWithDb);
    price=r.total;name=r.offer.provider_name+' · '+r.offer.hotel_name;valid=r.offer.terms?.quote_valid_until||null;terms=JSON.stringify(r.offer.terms||{});flags={hotel_selection:r.selection,taxes_unconfirmed:!r.taxesConfirmed,net_unconfirmed:r.offer.terms?.is_net!==true,validity_unconfirmed:!valid};
   }else{
    const s=(await db.query("SELECT s.*,p.name,p.type,to_jsonb(p)->'location' AS location,to_jsonb(p)->'city_slugs' AS city_slugs FROM provider_services s JOIN providers p ON p.id=s.provider_id WHERE s.id=$1 AND s.is_active=TRUE",[selection.id])).rows[0];
    const aliases=require('../config/providerServiceAliases.json');
    if(!s||(aliases[s.category]||s.category)!==item.context.service_category)throw Error('Выбранный тариф услуги дня недоступен');
    const offer=tariffOffer({id:s.provider_id,name:s.name,type:s.type,location:s.location,city_slugs:s.city_slugs},s,item,project,details);
    if(!offer?.can_use)throw Error('Тариф услуги дня требует уточнения: '+(offer?.reason||'регион или даты'));
    const quantity=offer.quantity??Number(selection.quantity),fx=offer.currency===project.currency?1:Number(selection.fx);
    if(!(quantity>0)||!(fx>0))throw Error('Укажите количество и курс тарифа услуги дня');
    price=Math.round(offer.price*quantity*fx*100)/100;name=offer.provider_name+' · '+offer.title;valid=offer.valid_until;terms=`${offer.price} ${offer.currency} × ${quantity} × FX ${fx} = ${price} ${project.currency}.\n${offer.terms}`;
   }
  }
  const context={...item.context,...flags,programme_signature:JSON.stringify([item.title,item.context,selection])};
  const old=(await db.query("SELECT id,request_context,selected,confirmed FROM author_tour_requests WHERE project_id=$1 AND component_key=$2 AND request_context->>'programme_service'='true' ORDER BY selected DESC,created_at LIMIT 1",[project.id,item.key])).rows[0];
  if(old?.selected&&old.confirmed&&(old.request_context?.programme_signature===context.programme_signature||(!old.request_context?.programme_signature&&JSON.stringify(old.request_context?.programme_choice)===JSON.stringify(context.programme_choice))))continue;
  if(old)await db.query("UPDATE author_tour_requests SET title=$2,day_number=$3,period=$4,net_price=$5,price_basis='group',terms=$6,valid_until=$7,external_supplier_name=$8,request_context=$9::jsonb,selected=$10,confirmed=$10,cost_included=TRUE,status=$11 WHERE id=$1",[old.id,item.title,item.day_number,item.period,price,terms,valid,name,JSON.stringify(context),price!==null,price!==null?'quoted':'requested']);
  else await db.query("INSERT INTO author_tour_requests(id,project_id,supplier_provider_id,component_key,title,brief,day_number,period,status,net_price,price_basis,terms,valid_until,external_supplier_name,request_context,selected,confirmed,cost_included,entered_by_owner) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'group',$11,$12,$13,$14::jsonb,$15,$15,TRUE,TRUE)",[randomUUID(),project.id,owner,item.key,item.title,item.brief,item.day_number,item.period,price!==null?'quoted':'requested',price,terms,valid,name,JSON.stringify(context),price!==null]);
 }
 // The structured day replaces its generated placeholders, retaining their quotations as history.
 if(plan.length){const currentKeys=require('./authorTourRequestPlan').buildRequestPlan({...project,sourcing_context:details},details).map(x=>x.key);await db.query("UPDATE author_tour_requests SET selected=FALSE,cost_included=FALSE WHERE project_id=$1 AND request_context->>'source'='tour_elements' AND NOT(component_key=ANY($2::text[]))",[project.id,currentKeys]);}
}
module.exports={syncProgrammeServices};
