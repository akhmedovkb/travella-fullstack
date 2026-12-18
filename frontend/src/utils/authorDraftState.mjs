const privateDefaults={cost:{own_cost:0,reserve_cost:0,markup_type:'percent',markup_value:10},primary:{request_id:null,net_price:'',price_basis:'',supplier_name:'',valid_until:'',terms:'',confirmed:false},sourcing:null};
const entered=v=>typeof v==='string'?v.replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/g,' ').trim().length>0:Array.isArray(v)?v.some(entered):v&&typeof v==='object'?Object.values(v).some(entered):v===true||typeof v==='number'&&v!==0;
export function hasAuthorDraftContent(value={}){
 const d=value.details||{},p=value.privateDraft||{};
 if(entered(value.title)||entered(value.description)||entered(value.images)||entered(value.price))return true;
 const keys=['directionCountry','directionFrom','directionTo','startDate','endDate','hotel','accommodationCategory','accommodation','adt','chd','inf','food','halal','transfer','visaIncluded','insuranceIncluded','earlyCheckIn','arrivalFastTrack','netPrice','grossPrice','description','proofImages','flexibleDates','duration','program','programDaysText','included','includedOtherText','notIncludedOtherText','minPax','maxPax','pax','guideLanguages','guideLanguage','meetingPoint','cancellationPolicy'];
 if(keys.some(k=>entered(d[k]))||(d.programDays||[]).some(day=>entered(day.location)||entered(day.items)))return true;
 const c=p.cost||privateDefaults.cost,q=p.primary||privateDefaults.primary;
 return c.commission_pct!=null||entered(c.own_cost)||entered(c.reserve_cost)||String(c.markup_value??10)!=='10'||(c.markup_type&&c.markup_type!=='percent')||Object.entries(q).some(([k,v])=>!['request_id','confirmed'].includes(k)&&entered(v));
}
export function authorDraftFingerprint(value){const p=value.privateDraft||{};const details={...value.details};delete details.authorProjectId;delete details.authorDraftStep;return JSON.stringify({...value,details,privateDraft:{cost:p.cost||privateDefaults.cost,primary:p.primary||privateDefaults.primary,sourcing:p.sourcing||null}});}
