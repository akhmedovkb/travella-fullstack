const SITE = 'https://travella.uz';
function publicUrl(value) {
  const u = new URL(String(value || ''));
  const decodedPath=decodeURIComponent(u.pathname);
  if (u.origin !== SITE || u.username || u.password || u.hash || u.search || u.href.length > 700 ||
    !/^\/(?:ru|uz|en)(?:\/|$)/.test(u.pathname) || /\/(?:admin|dashboard|login|register|api)(?:\/|$)/.test(decodedPath))
    throw new Error('Укажите публичный адрес Travella на RU, UZ или EN без параметров.');
  return u.href;
}
function attributes(tag) {
  return Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*(["'])(.*?)\2/gs)].map(m => [m[1].toLowerCase(), m[3]]));
}
function analyzePage(url, response) {
  const html = response.body || '';
  const meta = [...html.matchAll(/<meta\b[^>]*>/gi)].map(m => attributes(m[0]));
  const links = [...html.matchAll(/<link\b[^>]*>/gi)].map(m => attributes(m[0]));
  const canonical = links.find(l => l.rel?.toLowerCase() === 'canonical')?.href || '';
  const robots = meta.filter(m => /^(robots|googlebot|yandex)$/i.test(m.name || '')).map(m => m.content).join(' ');
  const noindex = /\bnoindex\b/i.test(`${robots} ${response.robots || ''}`);
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim() || '';
  const description = meta.find(m => m.name?.toLowerCase() === 'description')?.content || '';
  const alternates = links.filter(l => l.rel === 'alternate' && l.hreflang);
  const issues = [];
  if (response.status !== 200) issues.push(`HTTP ${response.status || 'недоступен'}`);
  if (noindex) issues.push('noindex');
  const base={url,httpStatus:response.status,noindex,title,description,canonical,language:new URL(url).pathname.split('/')[1],checkedAt:new Date().toISOString(),error:response.error||null};
  if(response.status!==200)return {...base,issues};
  if (!title) issues.push('Нет title');
  if (!description) issues.push('Нет description');
  if (!canonical) issues.push('Нет canonical');
  else if (canonical.replace(/\/$/, '') !== url.replace(/\/$/, '')) issues.push('Canonical ведёт на другой URL');
  if (!/<h1(?:\s|>)/i.test(html)) issues.push('Нет H1 в исходном HTML');
  if (!/<script\b[^>]*type=["']application\/ld\+json["']/i.test(html)) issues.push('Нет структурированных данных');
  else for(const m of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)){
    try{JSON.parse(m[1]);}catch{issues.push('Ошибка JSON-LD');break;}
  }
  for (const lang of ['ru', 'uz', 'en']) if (!alternates.some(l => l.hreflang === lang && l.href?.startsWith(SITE + '/'))) issues.push(`Нет hreflang ${lang.toUpperCase()}`);
  return { url, httpStatus: response.status, noindex, title, description, canonical,
    language: new URL(url).pathname.split('/')[1], issues, checkedAt: new Date().toISOString(), error: response.error || null };
}
async function fetchText(url, fetcher = fetch) {
  let current = new URL(url);
  for (let redirects = 0; redirects < 4; redirects++) {
    if (current.origin !== SITE) throw new Error('Внешний редирект не проверяется');
    const response = await fetcher(current.href, { redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { 'User-Agent': 'Travella-SEO-Check/1.0', 'Cache-Control': 'no-cache' } });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      current = new URL(response.headers.get('location'), current); continue;
    }
    if(!response.body)return {status:response.status,body:'',robots:response.headers.get('x-robots-tag')||'',finalUrl:current.href};
    const reader = response.body.getReader(); let bytes = 0, chunks = [];
    try { while (true) { const { value, done } = await reader.read(); if (done) break; bytes += value.length;
      if (bytes > 6 * 1024 * 1024) throw new Error('Ответ больше 6 МБ'); chunks.push(Buffer.from(value));
    } } finally { await reader.cancel().catch(() => {}); }
    return { status: response.status, body: Buffer.concat(chunks).toString('utf8'), robots: response.headers.get('x-robots-tag') || '', finalUrl: current.href };
  }
  throw new Error('Слишком много редиректов');
}
function sitemapLocations(xml) {
  return [...xml.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/g)].map(m => m[1].trim().replace(/&amp;/g, '&'));
}
function robotsBlocksAll(text){
  const groups=[];let group=null,hasRules=false;
  for(const raw of text.split(/\r?\n/)){const line=raw.replace(/#.*/,'').trim(),m=line.match(/^([^:]+):\s*(.*)$/);if(!m)continue;
    const key=m[1].trim().toLowerCase(),value=m[2].trim();
    if(key==='user-agent'){if(!group||hasRules){group={agents:[],disallow:[],allow:[]};groups.push(group);hasRules=false;}group.agents.push(value.toLowerCase());}
    else if(group&&['allow','disallow'].includes(key)){hasRules=true;group[key].push(value);}
  }
  return ['googlebot','yandex'].some(agent=>{const specific=groups.filter(g=>g.agents.some(v=>v===agent||agent==='yandex'&&v==='yandexbot'));const relevant=specific.length?specific:groups.filter(g=>g.agents.includes('*'));return relevant.some(g=>g.disallow.includes('/')&&!g.allow.includes('/'));});
}
async function auditSite(urls, read = fetchText, progress=async()=>{}) {
  await progress({stage:'robots_sitemap',completed:0,total:Math.min(24,new Set([...urls,...['ru','uz','en'].map(l=>SITE+'/'+l)]).size)});
  const readSafe = async url => { try { return await read(url); } catch (e) { return { status: 0, body: '', error: e.message }; } };
  const [robots, sitemap] = await Promise.all([readSafe(SITE + '/robots.txt'), readSafe(SITE + '/sitemap.xml')]);
  let locations = sitemapLocations(sitemap.body), sitemapTruncated = false;
  if (/<sitemapindex\b/i.test(sitemap.body)) {
    const children = locations.filter(u => u.startsWith(SITE + '/') && /\.xml$/.test(u));
    sitemapTruncated = children.length > 4;
    const results = await Promise.all(children.slice(0, 4).map(readSafe));
    locations = results.flatMap(r => sitemapLocations(r.body));
    if (results.some(r => r.status !== 200)) sitemapTruncated = true;
  }
  const safeLocations = [...new Set(locations.filter(u => { try { publicUrl(u); return true; } catch { return false; } }))];
  const samples = [...new Set([...['ru','uz','en'].map(l => SITE + '/' + l), ...urls])].slice(0, 24);
  const pages = [];
  for (let i = 0; i < samples.length; i += 4){pages.push(...await Promise.all(samples.slice(i, i + 4).map(async url => analyzePage(url, await readSafe(url)))));await progress({stage:'pages',completed:pages.length,total:samples.length});}
  return { checkedAt: new Date().toISOString(), scope: 'sample', sampleCount: pages.length, sitemapCount: safeLocations.length, sitemapTruncated,
    robots: { status: robots.status, blocksEverything: robotsBlocksAll(robots.body), hasSitemap: /Sitemap:\s*https:\/\/travella\.uz\/sitemap\.xml/i.test(robots.body), error: robots.error },
    sitemap: { status: sitemap.status, validXml: /<(urlset|sitemapindex)\b/i.test(sitemap.body), error: sitemap.error }, pages };
}
module.exports = { SITE, publicUrl, analyzePage, fetchText, sitemapLocations, auditSite,robotsBlocksAll };
