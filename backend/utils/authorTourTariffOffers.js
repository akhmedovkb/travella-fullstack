const {supplierMatches,requirementFor}=require('./authorTourSupplierMatching');
const {selectRateVariant}=require('./providerServicePricing');
const round=n=>Math.round(n*100)/100;
function tariffOffer(provider,service,item,project,details={},today=new Date().toISOString().slice(0,10)){
 const d=typeof service.details==='string'?JSON.parse(service.details):service.details||{};
 if(service.is_active===false||!supplierMatches({...provider,offerings:[service]},requirementFor(item,project,details)))return null;
 const date=item.context?.start_date||item.date,end=item.context?.end_date||date,pax=Number(project.pax);
 const capacity=Number(d.seats||d.max_guests);
 if(d.price_unit!=='room_night'&&capacity>0&&capacity<pax)return null;
 const variant=selectRateVariant(d,date,pax,'nrs');
 const unit=d.price_unit||'',expiry=d.quote_valid_until||'',mode=d.pricing_mode||'fixed';
 let reason=d.price_on_request?'price_on_request':!date?'date_required':!unit?'unit_required':!d.is_net?'net_unconfirmed':!d.taxes_included?'taxes_unconfirmed':!expiry?'validity_required':expiry<today?'expired':!d.rate_terms?'terms_required':null;
 if(d.rate_variants?.length&&(!variant||(variant.valid_to&&end>variant.valid_to)||(variant.valid_from&&date<variant.valid_from)))reason='rate_not_applicable';
 if(mode!=='fixed')reason='duration_required';
 if(d.surcharges?.night_percent>0||d.surcharges?.holiday_percent>0||Number(d.vat_percent)>0)reason='surcharges_require_confirmation';
 const price=Number(variant?.price??service.price),days=Math.max(1,(Date.parse(end)-Date.parse(date))/86400000+(item.kind==='hotel'?0:1));
 if(!Number.isFinite(price)||price<=0)reason=reason||'price_on_request';
 const quantity=unit==='person'?pax:unit==='person_day'?pax*days:unit==='day'||unit==='vehicle_day'?days:unit==='group'?1:null;
 // Room allocation, hours and item counts cannot be inferred from group size.
 return {id:service.id,provider_id:provider.id,provider_name:provider.name,title:d.service_name||service.title||service.category,category:service.category,currency:service.currency,unit,service_options:d.service_options||null,price:Number.isFinite(price)?price:null,quantity,total:quantity&&price>0?round(quantity*price):null,valid_until:expiry,terms:d.rate_terms||'',reason,can_use:!reason,variant_id:variant?.id||null,start_date:date,end_date:end};
}
module.exports={tariffOffer};
