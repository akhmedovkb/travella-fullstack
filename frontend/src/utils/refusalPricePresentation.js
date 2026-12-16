import {calculate,validateFee,amount,nights} from './refusalPricing.js';
import {editorText,editorMessage} from './refusalEditorCopy.js';
export function refusalPricePresentation(details,category,currency='USD',language='ru'){
 const c=editorText(language),d={...details,category,price:details.netPrice??details.net_price};const quote=calculate(d);
 const fmt=value=>Number(value).toLocaleString(language==='uz'?'uz-UZ':language==='en'?'en-US':'ru-RU',{maximumFractionDigits:2});
 const fees=[],optional=[];if(d.surchargesStatus==='known')for(const raw of Array.isArray(d.surcharges)?d.surcharges:[]){try{const f=validateFee(raw,d),line=f.name+': '+fmt(f.amount)+' '+f.currency+' · '+c.units[f.basis]+' · '+(f.period==='night'?c.night:c.once)+' · '+(f.required?c.required:c.optionalShort);(f.required?fees:optional).push(line);}catch{fees.push(c.feeTerms);}}
 let base='';if(currency==='USD')try{const value=amount(d.grossPrice),factor=d.pricePeriod==='night'?nights(d):1;if(factor)base=c.base+': '+fmt(value)+' USD'+(d.pricePeriod==='night'?' × '+factor:'')+' = '+fmt(Math.round(value*100)*factor/100)+' USD';}catch{}
 if(d.galaDinner?.status==='mandatory')fees.push(c.gala+': '+(d.galaDinner.adultPrice??'—')+' '+(d.galaDinner.currency||'USD')+' · '+c.galaMandatory);
 return {total:currency==='USD'?quote.total:null,totalText:quote.total!==null?fmt(quote.total)+' USD':'',basis:c.units[quote.basis]||'',reasons:quote.reasons.map(r=>editorMessage(r,language)),base,fees,optional};
}
