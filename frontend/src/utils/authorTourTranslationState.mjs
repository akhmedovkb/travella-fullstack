export const TRANSLATION_VERSION=2;
export function sourceManualEntries(entry={}){
 return Object.fromEntries(Object.entries(entry.manual||{}).map(([lang,value])=>[lang,{...value,protected:true}]));
}
export function mergeDetectedTranslation(before,row){
 const manual=sourceManualEntries(before),translations={...row.translations};
 for(const [lang,value] of Object.entries(manual))translations[lang]=value.text;
 return {...before,sourceText:row.sourceText,sourceLanguage:row.sourceLanguage,manual,translations,automaticTranslations:{...row.translations},translationVersion:TRANSLATION_VERSION};
}
export function needsTourTranslation(entry,value){return !entry||entry.sourceText!==value||entry.translationVersion!==TRANSLATION_VERSION||!['ru','en','uz'].every(l=>typeof entry.translations?.[l]==='string');}
