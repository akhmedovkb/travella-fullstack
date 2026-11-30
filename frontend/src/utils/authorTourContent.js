import {authorTourLabel} from './authorTourLabel';

export function translatedTourText(meta,key,original,language){const entry=meta?.fields?.[key],lang=String(language).slice(0,2);if(entry?.manual?.[lang])return entry.manual[lang].text;return entry?.sourceText===String(original||'')?(entry.translations?.[lang]??original):original;}
export function tourTextFields(title,description,details,days){const fields={title:String(title||''),description:String(description||'')};for(const k of ['description','cancellationPolicy','meetingPoint','guideLanguage','directionCountry','directionFrom','directionTo'])fields['detail.'+k]=String(details[k]||'');(days||[]).forEach((d,i)=>{fields['program.'+i+'.location']=String(d.location||'');(d.items||[]).forEach((text,j)=>fields['program.'+i+'.item.'+j]=String(text||''));});return fields;}

export function localizedTourDetails(details={},language='ru'){
 const meta=details.authorTranslations;if(!meta)return details;const next={...details};
 for(const k of ['description','cancellationPolicy','meetingPoint','guideLanguage','directionCountry','directionFrom','directionTo'])next[k]=translatedTourText(meta,'detail.'+k,details[k],language);
 if(Array.isArray(details.programDays)){next.programDays=details.programDays.map((d,i)=>({...d,location:translatedTourText(meta,'program.'+i+'.location',d.location,language),items:(d.items||[]).map((text,j)=>translatedTourText(meta,'program.'+i+'.item.'+j,text,language))}));
  const day=language.startsWith('ru')?'День':language.startsWith('uz')?'Kun':'Day';next.program=next.programDays.map((d,i)=>day+' '+(i+1)+': '+d.location+'\n'+d.items.filter(Boolean).join('\n')).join('\n\n');next.programDaysText=next.program;
 }
 if(Array.isArray(details.included)){next.included=details.included.map(x=>authorTourLabel(x,language));const other=meta.fields?.['detail.includedOtherText'];if(other?.sourceText){const source=other.sourceText.split('\n'),translated=translatedTourText(meta,'detail.includedOtherText',other.sourceText,language);next.included=details.included.filter(x=>!source.includes(x)).map(x=>authorTourLabel(x,language)).concat(translated.split('\n'));}next.includedText=next.included.join('\n');}
 if(Array.isArray(details.notIncluded)){next.notIncluded=details.notIncluded.map(x=>authorTourLabel(x,language));next.notIncludedText=next.notIncluded.join('\n');}
 return next;
}
export function localizedTourSnapshot(snapshot,language){if(!snapshot.translations)return snapshot;const details=localizedTourDetails({authorTranslations:snapshot.translations,programDays:snapshot.programDays},language);return {...snapshot,title:translatedTourText(snapshot.translations,'title',snapshot.title,language),days:details.programDays?.length?details.programDays.map(d=>({city:d.location,daytime:d.items.filter(Boolean).join('\n'),evening:''})):snapshot.days};}
