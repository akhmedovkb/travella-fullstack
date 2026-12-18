import React from 'react';
import {BedDouble,Users,Utensils,Moon} from 'lucide-react';
import {displayValue,stayNights} from '../../../shared/offerPresentation';
import {resaleCopy} from '../../../shared/refusedToursPresentation';
import './TourVisual.css';

export function TourArt({item}) {
 const warm=/шарм|sharm|египет|egypt|dubai|дубай/i.test([item.destination,item.country].join(' '));
 const solo=item.accommodation==='SGL';
 const sky=solo?'#edb8ac':warm?'#ffd9a7':'#bdeae8';
 return <svg className="tour-art" aria-hidden="true" viewBox="0 0 320 240" preserveAspectRatio="xMidYMid slice">
  <rect width="320" height="240" fill={sky}/>
  <g transform={solo?'translate(320 0) scale(-1 1)':undefined}>
  <circle cx="202" cy="86" r="39" fill="#fff9db"/>
  <path d="M0 135L58 82 94 100 148 77 203 117 247 87 306 113 320 104V165H0" fill={warm?'#e7a16c':'#83bcb6'}/>
  <path d="M0 85L43 115 110 101 176 140 235 122 295 92 320 100V159H0" fill={warm?'#bf7154':'#417f80'}/>
  <path d="M0 136H320V240H0" fill="#289caa"/>
  <path d="M0 165Q80 155 200 165T320 153V240H0" fill="#54c8bf"/>
  <path d="M0 165Q105 174 170 204T320 192V240H0" fill="#fff0ca"/>
  <path d="M183 142h32m-43 6h25m6 4h23m-57 8h32m-10 8h18m-92-17h27m110 24h28" stroke="#fff6cd" strokeWidth="2" strokeLinecap="round"/>
  <path d="M248 131v30h-21zM251 138v23h13zM226 164h41l-8 5h-26z" fill="white"/>
  <g fill="#104858"><path d="M32 216Q91 130 69 63Q105 129 49 218ZM70 65Q28 40 1 91Q29 65 70 69Q33 76 41 125Q51 85 72 70Q102 73 114 111Q115 72 78 66Q110 51 139 75Q114 36 75 62Q77 31 110 14Q71 15 69 57Q52 19 11 32Q53 40 70 65"/>
  <path d="M0 160Q32 158 41 202Q58 172 89 177L61 207Q115 184 161 240H0Z"/></g>
 </g></svg>;
}
export function HotelFacts({item,lang}){
 const nights=stayNights(item);
 const facts=[[Users,displayValue(item.accommodation,lang,'accommodation')],[BedDouble,item.room],[Utensils,displayValue(item.food,lang,'food')],[Moon,nights?nights+' '+resaleCopy(lang).nights:null]];
 return <div className="tour-facts">{facts.map(([Icon,text],i)=>text?<span key={i}><Icon size={15}/>{text}</span>:null)}</div>
}
