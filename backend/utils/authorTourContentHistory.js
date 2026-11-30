
const {createHash}=require('crypto');
const {validKey}=require('../ai/authorTourTranslation');
const {stable}=require('./authorTourRequestPlan');
const catalog=new Set(require('../config/authorTourInclusions.json').flatMap(g=>g.items));
const languages=['ru','en','uz'];
function captureContent(service){
 const d=service.details||{},fields={title:String(service.title||''),description:String(service.description||'')};
 for(const k of ['description','cancellationPolicy','meetingPoint','guideLanguage','directionCountry','directionFrom','directionTo'])fields['detail.'+k]=String(d[k]||'');
 const included=Array.isArray(d.included)?d.included:String(d.includedText||'').split(/\n/);fields['detail.includedOtherText']=included.filter(x=>x&&!catalog.has(x)).join('\n');
 (Array.isArray(d.programDays)?d.programDays:[]).forEach((day,i)=>{fields['program.'+i+'.location']=String(day.location||'');(Array.isArray(day.items)?day.items:[]).forEach((text,j)=>fields['program.'+i+'.item.'+j]=String(text||''));});
 const entries={};for(const [key,entry] of Object.entries(d.authorTranslations?.fields||{})){if(!validKey(key)||!entry||typeof entry!=='object')continue;const value={};for(const k of ['sourceText','sourceLanguage','editedLanguage'])if(typeof entry[k]==='string')value[k]=entry[k];
  for(const k of ['translations','originals']){value[k]={};for(const l of languages)if(typeof entry[k]?.[l]==='string')value[k][l]=entry[k][l];}
  value.manual={};for(const l of languages)if(typeof entry.manual?.[l]?.text==='string')value.manual[l]={text:entry.manual[l].text,sourceText:String(entry.manual[l].sourceText??'')};entries[key]=value;
 }
 return {fields,translations:{fields:entries}};
}
const fingerprint=content=>createHash('sha256').update(stable(content)).digest('hex');
function valueAt(content,field,kind,language){if(kind==='source')return content.fields?.[field]??'';const entry=content.translations?.fields?.[field];return entry?.manual?.[language]?.text??entry?.translations?.[language]??null;}
async function recordContent(db,project,service,actorId,{baseline=false,restore}={}){
 const content=captureContent(service),hash=fingerprint(content),last=(await db.query('SELECT id,fingerprint FROM author_tour_content_versions WHERE project_id=$1 ORDER BY id DESC LIMIT 1',[project.id])).rows[0];
 let kind=baseline?'baseline':'saved',restoredFrom=null,token=null;
 if(restore&&/^[1-9]\d{0,17}$/.test(String(restore.id))&&validKey(restore.field)&&['source','translation'].includes(restore.kind)&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(restore.token||'')){
  const version=(await db.query('SELECT id,content FROM author_tour_content_versions WHERE id=$1 AND project_id=$2',[restore.id,project.id])).rows[0];const used=(await db.query('SELECT id FROM author_tour_content_versions WHERE restore_token=$1',[restore.token])).rows[0];
  const oldValue=version&&valueAt(version.content,restore.field,restore.kind,restore.language),newValue=valueAt(content,restore.field,restore.kind,restore.language);
  if(!used&&oldValue!==null&&oldValue===newValue){kind=restore.kind==='source'?'restore_source':'restore_translation';restoredFrom=version.id;token=restore.token;}
 }
 if(last?.fingerprint===hash&&!restoredFrom)return;
 await db.query('INSERT INTO author_tour_content_versions(project_id,project_revision,actor_provider_id,kind,restored_from,restore_token,content,fingerprint) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8)',[project.id,project.revision,actorId,kind,restoredFrom,token,JSON.stringify(content),hash]);
}
module.exports={captureContent,recordContent,valueAt};
