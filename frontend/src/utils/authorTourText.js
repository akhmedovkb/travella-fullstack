import uz from '../locales/authorTourUz.json';
export const authorTourText=language=>(r,e)=>language.startsWith('ru')?r:language.startsWith('uz')?(uz[e]||e):e;
