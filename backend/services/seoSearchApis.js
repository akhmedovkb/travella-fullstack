const crypto=require('node:crypto');
const SITE='https://travella.uz/';
const number=v=>v===null||v===undefined||!Number.isFinite(Number(v))?null:Number(v);
class SearchApiError extends Error{
 constructor(code,status=502){super(code);this.code=code;this.status=status;}
}
function errorCode(response,body){
 if(response.status===429)return 'quota_exceeded';
 if(response.status===401||body?.error==='invalid_grant'||body?.error_code==='INVALID_OAUTH_TOKEN')return 'authorization_required';
 if(response.status===403){const text=JSON.stringify(body);return /SERVICE_DISABLED|accessNotConfigured|has not been used|disabled/i.test(text)?'api_not_enabled':'access_denied';}
 if(response.status===404)return ['HOST_NOT_LOADED','HOST_NOT_INDEXED'].includes(body?.error_code)?'data_not_ready':'site_not_available';
 return 'provider_unavailable';
}
function googleObservation(result){
 const r=result?.inspectionResult?.indexStatusResult;
 if(!r)return {status:'unknown',reason:'NO_INDEX_STATUS',details:{}};
 const blocked=/BLOCKED/.test(r.indexingState||'')||/BLOCKED/.test(r.robotsTxtState||'');
 const status=r.verdict==='PASS'?'indexed':blocked?'blocked':['FAIL','NEUTRAL'].includes(r.verdict)?'not_indexed':'unknown';
 return {status,reason:r.coverageState||r.indexingState||r.verdict||'UNKNOWN',details:{verdict:r.verdict||null,indexingState:r.indexingState||null,pageFetchState:r.pageFetchState||null,lastCrawlTime:r.lastCrawlTime||null,googleCanonical:r.googleCanonical||null,userCanonical:r.userCanonical||null}};
}
function createSearchApis({env=process.env,request=fetch,clock=()=>Date.now(),oauth}={}){
 let cachedGoogleToken=null;
 function configured(engine){return engine==='google'?!!(env.GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_JSON||(env.GOOGLE_SEARCH_CONSOLE_CLIENT_ID&&env.GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET&&(env.GOOGLE_SEARCH_CONSOLE_REFRESH_TOKEN||oauth?.configured()))):!!env.YANDEX_WEBMASTER_TOKEN;}
 async function json(url,options={}){
  const parsed=new URL(url);
  if(!['oauth2.googleapis.com','www.googleapis.com','searchconsole.googleapis.com','api.webmaster.yandex.net'].includes(parsed.hostname)||parsed.protocol!=='https:')throw new SearchApiError('invalid_configuration');
  if(parsed.hostname==='api.webmaster.yandex.net'&&options.method&&options.method!=='GET')throw new SearchApiError('invalid_configuration');
  let r;try{r=await request(url,{...options,redirect:'error',signal:AbortSignal.timeout(20000)});}catch{throw new SearchApiError('provider_unavailable');}
  let body;try{body=await r.json();}catch{throw new SearchApiError('invalid_response');}
  if(!r.ok)throw new SearchApiError(errorCode(r,body),r.status===429?429:502);
  return body;
 }
 async function googleToken(){
  if(cachedGoogleToken&&cachedGoogleToken.expires>clock()+60000)return cachedGoogleToken.token;
  const form=new URLSearchParams();
  const refreshToken=env.GOOGLE_SEARCH_CONSOLE_REFRESH_TOKEN||await oauth?.refreshToken();
  if(env.GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_JSON&&!refreshToken){
   let key;try{key=JSON.parse(env.GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_JSON);if(key.type!=='service_account'||!key.client_email||!key.private_key)throw Error();}catch{throw new SearchApiError('invalid_configuration');}
   const now=Math.floor(clock()/1000),header=Buffer.from(JSON.stringify({alg:'RS256',typ:'JWT'})).toString('base64url');
   const payload=Buffer.from(JSON.stringify({iss:key.client_email,scope:'https://www.googleapis.com/auth/webmasters.readonly',aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3600})).toString('base64url');
   let signature;try{signature=crypto.sign('RSA-SHA256',Buffer.from(header+'.'+payload),key.private_key).toString('base64url');}catch{throw new SearchApiError('invalid_configuration');}
   form.set('grant_type','urn:ietf:params:oauth:grant-type:jwt-bearer');form.set('assertion',header+'.'+payload+'.'+signature);
  }else{
   if(!env.GOOGLE_SEARCH_CONSOLE_CLIENT_ID||!env.GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET||!refreshToken)throw new SearchApiError('authorization_required',400);
   form.set('grant_type','refresh_token');form.set('client_id',env.GOOGLE_SEARCH_CONSOLE_CLIENT_ID);form.set('client_secret',env.GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET);form.set('refresh_token',refreshToken);
  }
  const token=await json('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:form.toString()});
  if(!token.access_token)throw new SearchApiError('invalid_response');
  cachedGoogleToken={token:token.access_token,expires:clock()+Math.min(Number(token.expires_in)||3600,3600)*1000};return token.access_token;
 }
 async function googleSummary(){
  const token=await googleToken(),headers={Authorization:'Bearer '+token,'content-type':'application/json'},site=env.GOOGLE_SEARCH_CONSOLE_SITE_URL||SITE;
  if(![SITE,'sc-domain:travella.uz'].includes(site))throw new SearchApiError('invalid_configuration');
  await json('https://www.googleapis.com/webmasters/v3/sites/'+encodeURIComponent(site),{headers});
  const end=new Date(clock()-86400000).toISOString().slice(0,10),start=new Date(clock()-28*86400000).toISOString().slice(0,10);
  const base='https://www.googleapis.com/webmasters/v3/sites/'+encodeURIComponent(site);
  const [performance,sitemaps]=await Promise.all([
   json(base+'/searchAnalytics/query',{method:'POST',headers,body:JSON.stringify({startDate:start,endDate:end,type:'web',dataState:'final',aggregationType:'byProperty'})}),
   json(base+'/sitemaps',{headers})
  ]);
  const week=new Date(clock()-7*86400000).toISOString().slice(0,10);
  const queries=await json(base+'/searchAnalytics/query',{method:'POST',headers,body:JSON.stringify({startDate:week,endDate:end,type:'web',dataState:'final',dimensions:['query'],rowLimit:100})})
   .then(r=>(r.rows||[]).filter(x=>x.keys?.[0]).map(x=>({term:x.keys[0],clicks:number(x.clicks),impressions:number(x.impressions),position:number(x.position)}))).catch(()=>null);
  const row=performance.rows?.[0];
  return {site,queries,source:'Google Search Console API',scope:'site_performance_and_tracked_urls',period:{start,end},
   performance:row?{clicks:number(row.clicks),impressions:number(row.impressions),ctr:number(row.ctr),position:number(row.position)}:null,
   sitemaps:(sitemaps.sitemap||[]).map(r=>({path:r.path,lastDownloaded:r.lastDownloaded||null,isPending:r.isPending||false,warnings:number(r.warnings),errors:number(r.errors)}))};
 }
 async function googleInspect(url){
  const token=await googleToken();return googleObservation(await json('https://searchconsole.googleapis.com/v1/urlInspection/index:inspect',{
   method:'POST',headers:{Authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({inspectionUrl:url,siteUrl:env.GOOGLE_SEARCH_CONSOLE_SITE_URL||SITE,languageCode:'ru-RU'})}));
 }
 async function yandexSummary(){
  if(!configured('yandex'))throw new SearchApiError('missing_credentials',400);
  const headers={Authorization:'OAuth '+env.YANDEX_WEBMASTER_TOKEN};
  const user=await json('https://api.webmaster.yandex.net/v4/user/',{headers});
  if(!/^\d+$/.test(String(user.user_id)))throw new SearchApiError('invalid_response');
  const hosts=await json(`https://api.webmaster.yandex.net/v4/user/${user.user_id}/hosts/`,{headers});
  const host=(hosts.hosts||[]).find(h=>String(h.ascii_host_url||h.unicode_host_url||h.host_url||'').replace(/\/$/,'')===SITE.replace(/\/$/,''));
  if(!host?.host_id)throw new SearchApiError('site_not_available');
  const base=`https://api.webmaster.yandex.net/v4/user/${user.user_id}/hosts/${encodeURIComponent(host.host_id)}`;
  const summary=await json(base+'/summary/',{headers});
  const end=new Date(clock()-86400000).toISOString().slice(0,10),start=new Date(clock()-28*86400000).toISOString().slice(0,10);
  const history=await json(base+'/search-queries/all/history/?query_indicator=TOTAL_SHOWS&query_indicator=TOTAL_CLICKS&query_indicator=AVG_SHOW_POSITION&date_from='+start+'&date_to='+end,{headers}).catch(e=>{if(e.code==='data_not_ready')return null;throw e;});
  const indicators=history?.indicators||{},sum=key=>{const values=(indicators[key]||[]).map(r=>number(r.value)).filter(v=>v!==null);return values.length?values.reduce((a,b)=>a+b,0):null;};
  const clicks=sum('TOTAL_CLICKS'),impressions=sum('TOTAL_SHOWS');
  let weight=0,weightedPosition=0;for(const row of indicators.AVG_SHOW_POSITION||[]){const n=number(row.value),shows=number((indicators.TOTAL_SHOWS||[]).find(r=>r.date===row.date)?.value);if(n!==null&&shows>0){weight+=shows;weightedPosition+=n*shows;}}
  const dates=Object.values(indicators).flat().map(r=>String(r.date||'').slice(0,10)).filter(v=>/^\d{4}-\d{2}-\d{2}$/.test(v)).sort();
  const performance=clicks===null&&impressions===null?null:{clicks,impressions,ctr:impressions>0&&clicks!==null?clicks/impressions:null,position:weight?weightedPosition/weight:null};
  async function samples(path){let out=[],total=null;for(let offset=0;offset<1000;offset+=100){const page=await json(base+path+`?offset=${offset}&limit=100`,{headers});
    const items=page.samples||[];out.push(...items);total=number(page.count);if(items.length<100||total!==null&&out.length>=total)break;
   }return {items:out,total,truncated:total===null||out.length<total};}
  const [inSearch,events]=await Promise.all([samples('/search-urls/in-search/samples/'),samples('/search-urls/events/samples/')]);
  const queries=await json(base+'/search-queries/popular/?order_by=TOTAL_SHOWS&query_indicator=TOTAL_SHOWS&query_indicator=TOTAL_CLICKS&query_indicator=AVG_SHOW_POSITION&limit=100',{headers})
    .then(r=>(r.queries||[]).filter(x=>x.query_text).map(x=>({term:x.query_text,clicks:number(x.indicators?.TOTAL_CLICKS),impressions:number(x.indicators?.TOTAL_SHOWS),position:number(x.indicators?.AVG_SHOW_POSITION)}))).catch(()=>null);
  return {queries,source:'Яндекс Вебмастер API',scope:'site_summary_and_api_samples',performance,period:dates.length?{start:dates[0],end:dates.at(-1)}:null,summary:{indexed:number(summary.searchable_pages_count),excluded:number(summary.excluded_pages_count),sqi:number(summary.sqi),problems:summary.site_problems||{}},inSearch,events};
 }
 function yandexObservation(url,report){
  const found=report.inSearch.items.find(r=>r.url===url);
  if(found)return {status:'indexed',reason:'IN_SEARCH',details:{lastCrawlTime:found.last_access||null}};
  const event=report.events.items.filter(r=>r.url===url).sort((a,b)=>String(b.event_date).localeCompare(String(a.event_date)))[0];
  if(event?.event==='REMOVED_FROM_SEARCH')return {status:'not_indexed',reason:event.excluded_url_status||event.event,details:{eventDate:event.event_date||null,lastCrawlTime:event.last_access||null}};
  return {status:'unknown',reason:'NOT_CONFIRMED_BY_API_SAMPLES',details:{samplesIncomplete:report.inSearch.truncated||report.events.truncated}};
 }
 return {configured,googleSummary,googleInspect,yandexSummary,yandexObservation};
}
module.exports={createSearchApis,SearchApiError,googleObservation};
