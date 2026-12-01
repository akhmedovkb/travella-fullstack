function detectTourSourceLanguage(text,hint='en'){
 const s=String(text||''),words=s.toLowerCase().match(/[a-zʻʼ’']+/g)||[],latin=(s.match(/[a-z]/gi)||[]).length,cyrillic=(s.match(/[а-яёқғҳў]/gi)||[]).length;
 if(/[қғҳў]/i.test(s))return 'uz';
 if(cyrillic>2&&cyrillic>latin*.4)return 'ru';
 const uz=new Set(['va','uchun','bilan','sayohat','kuni','kun','siz','biz','mehmonxona','kechki','ovqat','toshkent','tashrif','qiling','dastur','boʻylab','bepul']);
 const en=new Set(['the','and','with','for','your','this','day','daytime','evening','visit','dinner','at','in','airport','international','welcome','hotel','to','of']);
 const uzScore=words.filter(w=>uz.has(w)).length,enScore=words.filter(w=>en.has(w)).length;
 if((uzScore>=2&&uzScore>enScore)||/[og][ʻʼ’']/i.test(s)&&uzScore>0)return 'uz';
 if(latin>0)return 'en';
 return ['ru','en','uz'].includes(hint)?hint:'en';
}
module.exports={detectTourSourceLanguage};
