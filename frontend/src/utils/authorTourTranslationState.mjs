export const TRANSLATION_VERSION=2;
export function sourceManualEntries(entry={}){
 const manual={...entry.manual};
 for(const [lang,value] of Object.entries(manual))if(!value.protected&&lang===entry.editedLanguage&&value.text===entry.sourceText&&value.sourceText===entry.sourceText)delete manual[lang];
 return manual;
}
export function mergeDetectedTranslation(before,row){
 const manual=sourceManualEntries(before),translations={...row.translations};
 for(const [lang,value] of Object.entries(manual))translations[lang]=value.text;
 return {...before,sourceText:row.sourceText,sourceLanguage:row.sourceLanguage,manual,translations,translationVersion:TRANSLATION_VERSION};
}
export function needsTourTranslation(entry,value){return !entry||entry.sourceText!==value||entry.translationVersion!==TRANSLATION_VERSION||!['ru','en','uz'].every(l=>typeof entry.translations?.[l]==='string');}
