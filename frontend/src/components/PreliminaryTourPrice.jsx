import React from 'react';
import {useTranslation} from 'react-i18next';
export default function PreliminaryTourPrice({details={},category}) {
 const {i18n}=useTranslation();
 if(category!=='author_tour'||details.authorPriceStatus==='complete')return null;
 const lang=i18n.language?.slice(0,2);
 const text=lang==='ru'?'Предварительная цена · часть услуг ещё не рассчитана':lang==='uz'?'Dastlabki narx · ayrim xizmatlar hali hisoblanmagan':'Preliminary price · some services are not yet priced';
 return <p className="mt-2 rounded-lg bg-[#FFEAD2] px-3 py-2 text-xs font-semibold text-[#7A2B10]" role="status">{text}</p>;
}
