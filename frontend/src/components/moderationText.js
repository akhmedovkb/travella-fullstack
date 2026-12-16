import {getI18n} from 'react-i18next';
import {moderationText,moderationChangeValue} from '../utils/moderationCopy';
export const mc=(text,values)=>moderationText(text,getI18n()?.resolvedLanguage||getI18n()?.language||'ru',values);

export const mcv=(label,value)=>moderationChangeValue(label,value,getI18n()?.resolvedLanguage||getI18n()?.language||"ru");
