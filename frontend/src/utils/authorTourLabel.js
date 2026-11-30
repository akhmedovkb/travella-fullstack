import labels from '../../../backend/config/authorTourInclusionsI18n.json';
export const authorTourLabel=(text,language)=>language.startsWith('ru')?text:labels[text]?.[language.startsWith('uz')?'uz':'en']||text;
