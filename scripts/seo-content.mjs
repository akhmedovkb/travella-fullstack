import fs from 'node:fs';
const base=new URL('../',import.meta.url), result={};
const text=value=>typeof value==='string'?value.replace(/<[^>]*>/g,'').trim():'';
function section(value,fallback=''){
 if(!value||typeof value!=='object')return null;
 const values=Array.isArray(value)?value:(value.items||Object.values(value).filter(v=>v&&typeof v==='object'));
 const items=values.slice(0,16).map(v=>({title:text(v.title||v.q||v.name),text:[v.text||v.desc||v.a,v.duration,v.forWhom].map(text).filter(Boolean).join(' · ')})).filter(v=>v.title||v.text);
 return items.length?{title:text(value.title)||fallback,intro:text(value.sub),items}:null;
}
for(const lang of ['ru','uz','en']){
 const landing=JSON.parse(fs.readFileSync(new URL('frontend/src/locales/'+lang+'.json',base),'utf8')).landing;
 result[lang]={};
 for(const name of ['ayurveda','checkup','treatment','clinics','b2b','inside']){
  const data=landing[name]||{},sections=[];
  for(const key of ['benefits','formats','programs','steps','faq']){const s=section(data[key],key==='steps'?text(data.steps_title):'');if(s)sections.push(s);}
  if(name==='clinics'){const s=section(data.items,text(data.list_title));if(s)sections.push(s);}
  if(name==='inside'){const s=section(data.chapters,text(data.chapters_title));if(s)sections.unshift(s);}
  result[lang]['/india/'+name]={title:text(data.h1||data.title),intro:text(data.sub),sections};
 }
 const home=landing.home||{};result[lang]['/landing']={title:text(home.h1),intro:text(home.sub),sections:[]};
}
fs.writeFileSync(new URL('shared/publicPageContent.json',base),JSON.stringify(result,null,2)+'\n');
