import {seoEventPayload,visitContext} from './seoEvents';
// frontend/src/utils/activityTracker.js

import { apiPost } from "../api";

const SESSION_KEY = "travella:activity_session_id";
const LAST_PAGE_KEY = "travella:activity_last_page";

function getSessionId() {
  try {
    let id = sessionStorage.getItem(SESSION_KEY);
    if (!id) {
      const rand = Math.random().toString(36).slice(2, 10);
      id = `web_${Date.now()}_${rand}`;
      sessionStorage.setItem(SESSION_KEY, id);
    }
    return id;
  } catch {
    return `web_${Date.now()}`;
  }
}

function parseJwt(token) {
  try {
    const part = String(token || "").split(".")[1];
    if (!part) return null;
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const json = decodeURIComponent(
      atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4))
        .split("")
        .map((c) => "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2))
        .join("")
    );
    return JSON.parse(json);
  } catch {
    return null;
  }
}

function getActor() {
  const clientToken = localStorage.getItem("clientToken") || "";
  const providerToken = localStorage.getItem("providerToken") || localStorage.getItem("token") || "";
  const token = clientToken || providerToken;
  const claims = parseJwt(token) || {};

  const role = clientToken ? "client" : (claims.role || claims.type || "provider");
  const actorId = claims.id || claims.userId || claims.uid || claims.clientId || claims.providerId || claims.sub || null;

  return { actorRole: String(role || "").toLowerCase(), actorId };
}

function visibleText(el) {
  if (!el) return "";
  const aria = el.getAttribute?.("aria-label") || el.getAttribute?.("title") || "";
  const txt = aria || el.innerText || el.textContent || el.value || "";
  return String(txt || "").replace(/\s+/g, " ").trim().slice(0, 260);
}

function pickClickable(start) {
  let el = start;
  for (let i = 0; el && i < 8; i += 1) {
    const tag = String(el.tagName || "").toLowerCase();
    if (
      tag === "button" ||
      tag === "a" ||
      tag === "input" ||
      tag === "select" ||
      tag === "textarea" ||
      el.getAttribute?.("role") === "button" ||
      el.getAttribute?.("data-track")
    ) {
      return el;
    }
    el = el.parentElement;
  }
  return start;
}

function pickDataset(el) {
  const out = {};
  const d = el?.dataset || {};
  for (const [k, v] of Object.entries(d)) {
    if (k.startsWith("track")) out[k] = v;
  }
  return out;
}

function inferEventName(el) {
  const explicit = el?.getAttribute?.("data-track") || el?.dataset?.trackName;
  if (explicit) return explicit;

  const text = visibleText(el).toLowerCase();
  const href = el?.getAttribute?.("href") || "";

  if (text.includes("открыть") && text.includes("контакт")) return "click_open_contacts";
  if (text.includes("оплат") || text.includes("payme")) return "click_pay";
  if (text.includes("создать")) return "click_create";
  if (text.includes("сохранить")) return "click_save";
  if (text.includes("удалить")) return "click_delete";
  if (text.includes("архив")) return "click_archive";
  const ids=extractIds(el);
  if(ids.serviceId||ids.providerId){
    if(/^tel:/i.test(href))return 'seo_contact_phone';
    if(/^https:\/\/t\.me\//i.test(href))return 'seo_contact_telegram';
  }
  if (href) return "link_click";
  return "click";
}

function extractIds(el) {
  let cur = el;
  const out = {};
  for (let i = 0; cur && i < 16; i += 1) {
    const d = cur.dataset || {};
    if (!out.serviceId && (d.serviceId || d.trackServiceId)) out.serviceId = d.serviceId || d.trackServiceId;
    if (!out.providerId && (d.providerId || d.trackProviderId)) out.providerId = d.providerId || d.trackProviderId;
    if (!out.clientId && (d.clientId || d.trackClientId)) out.clientId = d.clientId || d.trackClientId;
    cur = cur.parentElement;
  }
  return out;
}

let queue = [];
let flushTimer = null;

function send(payload) {
  queue.push(payload);
  if (flushTimer) return;
  flushTimer = window.setTimeout(async () => {
    const items = queue.splice(0, 10);
    flushTimer = null;
    for (const item of items) {
      try {
        await apiPost("/api/activity/track", item, true);
      } catch {
        // analytics must never break UX
      }
    }
  }, 350);
}

let visit;
const visitKey='travella:searchVisit:v1';
function updateVisit(){
 const first=!visit;
 let previous=visit,external=false;
 if(first){
   try{previous=JSON.parse(sessionStorage.getItem(visitKey));}catch{}
   try{external=!!document.referrer&&new URL(document.referrer).origin!==location.origin;}catch{}
   if(/[?&](utm_source|gclid|yclid|gbraid|wbraid)=/i.test(location.search))external=true;
   if(performance.getEntriesByType?.('navigation')?.[0]?.type==='reload')external=false;
 }
 visit=visitContext(previous,{now:Date.now(),path:location.pathname,query:location.search,referrer:document.referrer,external,first,
    id:window.crypto?.randomUUID?.()||Date.now()+'_'+Math.random().toString(36).slice(2)});
 try{sessionStorage.setItem(visitKey,JSON.stringify(visit))}catch{}
 if(visit.id!==previous?.id&&/^(organic|paid)_/.test(visit.channel))trackActivity('seo_visit');
}

export function trackActivity(eventName, extra = {}) {
  if (/^\/(?:ru\/|uz\/|en\/)?tikka(?:\/|$)/.test(window.location.pathname)) return;
  const action=({seo_service_view:'view',seo_contact_phone:'contact',seo_contact_telegram:'contact',seo_lead_submit:'lead',seo_booking_submit:'booking'})[eventName];
  if(action&&extra.serviceId){
    const params=new URLSearchParams(window.location.search),wish=params.get('wish');
    if(/^\d+$/.test(wish)&&params.get('opened')===String(extra.serviceId)){
      const role=localStorage.getItem('clientToken')?'client':localStorage.getItem('token')||localStorage.getItem('providerToken')?'provider':null;
      if(role)apiPost('/api/requests/wishes',{action,wish,service:extra.serviceId,drop:params.get('drop')},role,{keepalive:true}).catch(()=>{});
    }
  }
  const internal=/^\/(?:ru\/|uz\/|en\/)?admin(?:\/|$)/.test(location.pathname);
  if(internal&&eventName.startsWith('seo_'))return;
  if(!internal){
    if(!visit||Date.now()-visit.at>=1800000)updateVisit();
    else if(Date.now()-visit.at>1000){
      visit.at=Date.now();
      try{sessionStorage.setItem(visitKey,JSON.stringify(visit))}catch{}
    }
  }
  const channel=visit?.channel||'direct';
  const seo=seoEventPayload(eventName,{...extra,meta:{language:document.documentElement.lang,channel,...extra.meta}},window.location.pathname);
  if(seo){
    seo.sessionId=getSessionId();
    seo.meta={...seo.meta,channel,visit:visit.id,landing:visit.landing};
    // Only event name, public IDs, language and pathname; no contacts, query strings or form data.
    try{fetch('/api/activity/track',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(seo),keepalive:true}).catch(()=>{});}catch{}
    try{if(typeof window.gtag==='function')window.gtag('event',eventName,{service_id:seo.serviceId,provider_id:seo.providerId,language:seo.meta.language,channel:seo.meta.channel});}catch{}
    return;
  }
  const actor = getActor();
  send({
    eventType: extra.eventType || "event",
    eventName,
    sessionId: getSessionId(),
    pagePath: window.location.pathname + window.location.search,
    pageTitle: document.title || "",
    source: "web",
    actorRole: actor.actorRole,
    actorId: actor.actorId,
    ...extra,
  });
}

export function installActivityTracker() {
  if (typeof window === "undefined" || window.__travellaActivityTrackerInstalled) return;
  window.__travellaActivityTrackerInstalled = true;

  if(!/^\/(?:ru\/|uz\/|en\/)?(?:tikka|admin)(?:\/|$)/.test(location.pathname))updateVisit();
  const trackPage = () => {
    const path = window.location.pathname + window.location.search;
    const prev = sessionStorage.getItem(LAST_PAGE_KEY);
    if (prev !== path) {
      sessionStorage.setItem(LAST_PAGE_KEY, path);
      trackActivity("page_view", { eventType: "page_view" });
    }
  };

  trackPage();
  window.addEventListener("popstate", trackPage);

  const origPush = history.pushState;
  const origReplace = history.replaceState;
  history.pushState = function pushStatePatched(...args) {
    const ret = origPush.apply(this, args);
    setTimeout(trackPage, 0);
    return ret;
  };
  history.replaceState = function replaceStatePatched(...args) {
    const ret = origReplace.apply(this, args);
    setTimeout(trackPage, 0);
    return ret;
  };

  document.addEventListener(
    "click",
    (e) => {
      const el = pickClickable(e.target);
      if (!el) return;
      const ids = extractIds(el);
      const href = el.getAttribute?.("href") || "";
      trackActivity(inferEventName(el), {
        eventType: "click",
        elementText: visibleText(el),
        elementTag: String(el.tagName || "").toLowerCase(),
        elementRole: el.getAttribute?.("role") || "",
        elementHref: href,
        serviceId: ids.serviceId,
        providerId: ids.providerId,
        clientId: ids.clientId,
        meta: {
          dataset: pickDataset(el),
          className: String(el.className || "").slice(0, 300),
        },
      });
    },
    true
  );

  document.addEventListener(
    "submit",
    (e) => {
      const form = e.target;
      trackActivity(form?.getAttribute?.("data-track") || "form_submit", {
        eventType: "form_submit",
        elementText: form?.getAttribute?.("aria-label") || form?.getAttribute?.("name") || "form",
        elementTag: "form",
        meta: { action: form?.getAttribute?.("action") || "" },
      });
    },
    true
  );
}
