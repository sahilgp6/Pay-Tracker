/* Pay Tracker lab: OSINT screen (build 91). Opens full screen from the OSINT tab, tactical look after OSIRIS
   (github.com/simplifaisoul/osiris, MIT; notice in vendor/osiris/LICENSE.md). Data comes through my relay pt-osint,
   is kept on the phone (Cache Storage pt-osint-v1) and shown with its age when offline; it refreshes itself when
   there is signal. Satellites keep moving offline (positions worked out here from saved orbits, satellite.js, MIT).
   Nothing about my flights, roster or name is sent anywhere. */
const RELAY = "https://pt-osint.sahilgp6.workers.dev", OC = "pt-osint-v1", PKEY = "pt.osint";
const MIN = 60e3, H = 60 * MIN;
const FEEDS = {
  quakes:{u:"/quakes", ttl:5 * MIN}, disasters:{u:"/disasters", ttl:30 * MIN}, events:{u:"/events", ttl:30 * MIN},
  fires:{u:"/fires", ttl:H, text:1}, kp:{u:"/space?which=kp", ttl:10 * MIN}, flares:{u:"/space?which=flares", ttl:15 * MIN},
  alerts:{u:"/space?which=alerts", ttl:15 * MIN}, tle:{u:"/tle?group=visual", ttl:12 * H, text:1}, stations:{u:"/tle?group=stations", ttl:12 * H, text:1},
  mil:{u:"/military", ttl:MIN}, rain:{u:"/rain", ttl:10 * MIN},
  sdn:{u:"/sanctions", ttl:7 * 24 * H, text:1}, feodo:{u:"/threats", ttl:6 * H}, kev:{u:"/kev", ttl:24 * H},
  news:{u:"/news", ttl:15 * MIN}, gdelt:{u:"/gdelt", ttl:20 * MIN}, front:{u:"/frontlines", ttl:6 * H}, outages:{u:"/outages", ttl:20 * MIN}, markets:{u:"/markets", ttl:10 * MIN},
  sigmet:{u:"/sigmet", ttl:5 * MIN}, cyber:{u:"/cyber", ttl:15 * MIN},
  sat_mil:{u:"/tle?group=military", ttl:12 * H, text:1}, sat_wx:{u:"/tle?group=weather", ttl:12 * H, text:1},
  sat_gnss:{u:"/tle?group=gps-ops", ttl:12 * H, text:1}, sat_geo:{u:"/tle?group=geo", ttl:12 * H, text:1},
  sat_sar:{u:"/tle?group=sarsat", ttl:12 * H, text:1}
};
const SAT_GROUPS = [["vis", "VIS", "tle", "visual"], ["mil", "MIL", "sat_mil", "military"], ["wx", "WX", "sat_wx", "weather"], ["gnss", "GNSS", "sat_gnss", "gnss"], ["geo", "GEO", "sat_geo", "geo"], ["sar", "SAR", "sat_sar", "sarsat"]];
const SMALL = ["quakes", "disasters", "events", "kp", "flares", "alerts", "tle", "stations", "fires", "news", "gdelt", "outages", "markets", "sigmet"];
const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;"}[c]));
const RM = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const zulu = t => new Date(t).toISOString().slice(11, 19) + "Z";
const ago = t => { if(!t) return "never"; const m = Math.round((Date.now() - t) / MIN); return m < 1 ? "now" : m < 60 ? m + "m" : m < 1440 ? Math.round(m / 60) + "h" : Math.round(m / 1440) + "d" };
const prefs = (() => { try{ const p = JSON.parse(localStorage.getItem(PKEY) || "{}"); return Object.assign({look:"map", proj:"globe", acFilter:"all", satGroups:["vis"]}, p, {on:Object.assign({ac:1, sat:1, quake:1, fire:1, dis:1, rain:0, ship:0, cam:0, conf:1, news:1, net:0, aq:0, sigmet:1, jam:1, daynight:1, infra:0}, p.on || {})}) }catch(e){ return {on:{ac:1, sat:1, quake:1, fire:1, dis:1, rain:0, sigmet:1, jam:1, daynight:1, infra:0}, look:"map", proj:"globe", acFilter:"all", satGroups:["vis"]} } })();
prefs.on.ship = 0;   // ships dropped in build 96 (AISStream refuses Cloudflare)
const savePrefs = () => { try{ localStorage.setItem(PKEY, JSON.stringify(prefs)) }catch(e){} };

/* ---------- feeds: saved copy first when fresh, network when stale, saved copy again when offline ---------- */
async function getFeed(k, force){
  const F = FEEDS[k], url = RELAY + F.u; let c = null, hit = null, at = 0;
  try{ c = await caches.open(OC); hit = await c.match(url); if(hit) at = +hit.headers.get("x-at") || 0 }catch(e){}
  const fresh = hit && Date.now() - at < F.ttl;
  if((!fresh || force) && navigator.onLine !== false){
    try{
      const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 15000);
      const r = await fetch(url, {signal:ctl.signal}); clearTimeout(tm);
      if(r.ok){ const body = await r.text(); at = Date.now();
        if(c) await c.put(url, new Response(body, {headers:{"content-type":"text/plain", "x-at":String(at)}})).catch(() => {});
        return {data:F.text ? body : JSON.parse(body), at, live:true} }
    }catch(e){}
  }
  if(!hit) return {data:null, at:0, live:false};
  const body = await hit.text(); return {data:F.text ? body : JSON.parse(body), at, live:fresh};
}
// opening the app with signal (or signal coming back) quietly refreshes the small feeds, so they are there offline
let busy = false;
export async function refreshSmall(){
  if(busy || navigator.onLine === false) return; busy = true;
  try{ for(const k of SMALL) await getFeed(k); await runQueue() }catch(e){} busy = false;
}

/* ---------- parsing ---------- */
const P = {
  quakes:d => (d && d.features || []).map(f => ({k:"quake", id:f.id, lon:f.geometry.coordinates[0], lat:f.geometry.coordinates[1], dep:f.geometry.coordinates[2], mag:f.properties.mag, place:f.properties.place, t:f.properties.time, url:f.properties.url})),
  disasters:d => (d || []).map((e, i) => ({k:"gdacs", id:"g" + i, lon:e.lon, lat:e.lat, title:e.title, type:e.type, level:e.level, country:e.country, t:Date.parse(e.from) || 0, url:e.link})),
  events:d => (d && d.events || []).map(e => { const g = (e.geometry || []).slice(-1)[0]; if(!g || g.type !== "Point") return null;
    return {k:"eonet", id:e.id, lon:g.coordinates[0], lat:g.coordinates[1], title:e.title, cat:(e.categories[0] || {}).title || "Event", t:Date.parse(g.date) || 0, url:(e.sources[0] || {}).url} }).filter(Boolean),
  fires:txt => { if(!txt) return []; const L = txt.split("\n"), h = L[0].split(","), ix = n => h.indexOf(n), la = ix("latitude"), lo = ix("longitude"), fr = ix("frp"), cf = ix("confidence"), dt = ix("acq_date"), tm = ix("acq_time");
    const out = []; for(let i = 1; i < L.length && out.length < 25000; i++){ const r = L[i].split(","); if(r.length < 4) continue;
      out.push({k:"fire", id:"f" + i, lat:+r[la], lon:+r[lo], frp:+r[fr] || 0, conf:r[cf], t:Date.parse(r[dt] + "T" + String(r[tm]).padStart(4, "0").replace(/(\d\d)(\d\d)/, "$1:$2") + "Z") || 0}) } return out },
  tle:txt => { if(!txt) return []; const L = txt.split(/\r?\n/).map(s => s.trimEnd()).filter(Boolean), out = [];
    for(let i = 0; i + 2 < L.length + 1; i += 3){ if(!L[i + 1] || !L[i + 2]) break; out.push({name:L[i].trim(), l1:L[i + 1], l2:L[i + 2]}) } return out },
  ac:j => { if(!j || !j.data) return []; const d = j.data;
    if(d.states) return d.states.filter(s => s[5] != null && s[6] != null && !s[8]).map(s => ({k:"ac", id:s[0], hex:s[0], cs:(s[1] || "").trim(), lon:s[5], lat:s[6], alt:s[7] != null ? s[7] * 3.28084 : null, gs:s[9] != null ? s[9] * 1.94384 : null, trk:s[10] || 0, sq:s[14], ctry:s[2], cat:s[17], mil:0, jam:0}));
    return (d.ac || []).filter(a => a.lat != null && a.alt_baro !== "ground").map(a => ({k:"ac", id:a.hex, hex:a.hex, cs:(a.flight || "").trim(), lon:a.lon, lat:a.lat, alt:typeof a.alt_baro === "number" ? a.alt_baro : null, gs:a.gs, trk:a.track || 0, sq:a.squawk, type:a.t, reg:a.r, mil:(a.dbFlags & 1) ? 1 : 0, jam:(a.nac_p != null && a.nac_p <= 4) || (a.nic != null && a.nic <= 4) ? 1 : 0})) },
  mil:d => (d && d.ac || []).filter(a => a.lat != null).map(a => ({k:"ac", id:a.hex, hex:a.hex, cs:(a.flight || "").trim(), lon:a.lon, lat:a.lat, alt:typeof a.alt_baro === "number" ? a.alt_baro : null, gs:a.gs, trk:a.track || 0, sq:a.squawk, type:a.t, reg:a.r, mil:1, jam:(a.nac_p != null && a.nac_p <= 4) || (a.nic != null && a.nic <= 4) ? 1 : 0}))
};
const pt = (o, props) => ({type:"Feature", id:undefined, geometry:{type:"Point", coordinates:[o.lon, o.lat]}, properties:props});
const fc = f => ({type:"FeatureCollection", features:f});

/* ---------- screen ---------- */
const ICO = {
  ac:'<path d="M10.5 3.5l1.5-1 1.5 1V9l7 4v2l-7-2v5l2 1.5V21l-3.5-1-3.5 1v-1.5l2-1.5v-5l-7 2v-2l7-4z"/>',
  sat:'<path d="M4 14l6-6M14 4l6 6-4 4-6-6zM8 10l6 6-4 4-6-6z"/><path d="M15 15l4 4"/>',
  quake:'<path d="M2 12h4l2-5 3 10 3-8 2 3h6"/>', fire:'<path d="M12 3c1 4 5 5 5 10a5 5 0 01-10 0c0-3 2-4 2-7 1 1 2 2 3-3z"/>',
  dis:'<path d="M12 3l9 16H3z"/><path d="M12 10v4M12 17v.5"/>', rain:'<path d="M7 16a5 5 0 01-.5-9.9A6 6 0 0118 8a4 4 0 01-1 8"/><path d="M9 19l1-2M13 20l1-2"/>',
  ship:'<path d="M3 15h18M5 15l2 4h10l2-4M12 15V4l6 7h-6"/>', cam:'<rect x="3" y="7" width="13" height="10" rx="1"/><path d="M16 10l5-3v10l-5-3"/>',
  feed:'<path d="M4 6h16M4 12h10M4 18h13"/>', conf:'<path d="M12 2l3 6 6 1-4.5 4 1 6-5.5-3-5.5 3 1-6L3 9l6-1z"/>', news:'<rect x="3" y="5" width="18" height="14" rx="1"/><path d="M7 9h10M7 13h6"/>',
  net:'<path d="M2 9a15 15 0 0120 0M5 12.5a10 10 0 0114 0M8.5 16a5 5 0 017 0"/><path d="M3 3l18 18"/>', aq:'<path d="M3 8h11a3 3 0 10-3-3M3 12h15a3 3 0 11-3 3M3 16h7"/>',
  sigmet:'<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>', jam:'<circle cx="12" cy="12" r="2"/><path d="M8.5 8.5a5 5 0 000 7M15.5 8.5a5 5 0 010 7M5.5 5.5a9.5 9.5 0 000 13M18.5 5.5a9.5 9.5 0 010 13"/>',
  daynight:'<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 000 18z" fill="currentColor" opacity=".35"/>', infra:'<polygon points="12 3 20 8 20 16 12 21 4 16 4 8"/><circle cx="12" cy="12" r="2.5"/>',
  cyber:'<path d="M12 2l8 4v6c0 5-3.5 9.5-8 10-4.5-.5-8-5-8-10V6l8-4z"/><path d="M9 12l2 2 4-4"/>', legend:'<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 015 .5c0 1.5-2.5 2-2.5 3.5M12 17v.5"/>',
  mkt:'<path d="M3 20h18M6 16v-5M10 16V8M14 16v-7M18 16V5"/>', draw:'<path d="M4 20l4-1 11-11-3-3L5 16z"/><path d="M14 6l3 3"/>', ai:'<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>', search:'<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>', recon:'<path d="M4 17l6-6-6-6M12 19h8"/>',
  north:'<circle cx="12" cy="12" r="9"/><path d="M12 6l2.5 6L12 18l-2.5-6z"/>', loc:'<circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>',
  save:'<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>', alert:'<path d="M12 3l9 16H3z"/><path d="M12 10v4"/>', x:'<path d="M6 6l12 12M18 6L6 18"/>', radar:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 12l6-6"/>'
};
const svg = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICO[k]}</svg>`;
const RAIL = [["ac", "Aircraft"], ["sat", "Satellites"], ["sigmet", "Aviation SIGMETs"], ["jam", "GNSS / GPS Jamming"], ["conf", "Conflict zones and front lines"], ["news", "News on the map and live TV"], ["quake", "Earthquakes"], ["fire", "Fires"], ["dis", "Disasters and events"],
  ["net", "Internet outages"], ["infra", "Strategic infrastructure & chokepoints"], ["daynight", "Day / night solar terminator"], ["aq", "Air quality"], ["rain", "Rain radar"], ["cam", "Public cameras"]];

let S = null;   // the open screen's state
export async function openOsint(){
  if(S) return; const css = document.getElementById("oscss");
  if(!css){ const l = document.createElement("link"); l.id = "oscss"; l.rel = "stylesheet"; l.href = new URL("./osint.css?b=150", import.meta.url).href; document.head.appendChild(l) }
  const el = document.createElement("div"); el.id = "osint"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "OSINT");
  el.innerHTML = `<div class="os-map"></div><div class="os-top"><div class="os-brand">${svg("radar")}<div><b>OSINT</b><small>PAY TRACKER · OPEN SOURCE INTEL</small></div>
    <button class="os-x" data-os="close" aria-label="Close OSINT">${svg("x")}</button></div>
    <div class="os-stat"><span>ZULU <i data-os-z></i></span><span>STATUS <em data-os-live></em></span><span>TRACKED <u data-os-n>0</u></span><span>SOLAR <em data-os-kp>Kp ?</em></span></div></div>
    <div class="os-acbar" hidden><button data-os-f="all">ALL</button><button data-os-f="mil">MIL</button><button data-os-f="emg" class="emg">EMG</button></div>
    <div class="os-satbar" hidden>${SAT_GROUPS.map(([k, l]) => `<button data-os-sg="${k}">${l}</button>`).join("")}</div>
    <div class="os-rail">${RAIL.map(([k, l]) => `<button data-os-l="${k}" aria-label="${l}" aria-pressed="false">${svg(k)}<em hidden></em></button>`).join("")}
    <hr><button data-os="feed" aria-label="Live feed">${svg("feed")}</button><button data-os="cyber" aria-label="Cyber & threats">${svg("cyber")}</button><button data-os="search" aria-label="Search">${svg("search")}</button><button data-os="mkt" aria-label="Markets">${svg("mkt")}</button><button data-os="recon" aria-label="Recon">${svg("recon")}</button><button data-os="ai" aria-label="Assistant">${svg("ai")}</button><button data-os="legend" aria-label="Map legend">${svg("legend")}</button></div>
    <div class="os-rr"><button data-os="north" aria-label="North up">${svg("north")}</button><button data-os="loc" aria-label="My location">${svg("loc")}</button>
    <button data-os="save" aria-label="Save this area for offline">${svg("save")}</button><button data-os="draw" aria-label="Draw and measure an area">${svg("draw")}</button><button data-os="alerts" aria-label="Space weather alerts" class="os-red">${svg("alert")}</button></div>
    <div class="os-pills"><button data-os-p="globe">◎ 3D</button><button data-os-p="mercator">▢ 2D</button><button data-os-v="map">MAP</button><button data-os-v="sat">SAT</button><button data-os-v="s2">S2</button></div>
    <div class="os-card" hidden></div><div class="os-panel" hidden></div><div class="os-toast" hidden></div>
    <div class="os-tick"><div class="os-tickin"></div></div>`;
  document.body.appendChild(el); document.documentElement.classList.add("sheet-open");
  S = {el, map:null, data:{}, at:{}, ac:[], acAt:0, mil:[], sats:[], trails:new Map(), sel:null, timers:[], follow:false};
  requestAnimationFrame(() => el.classList.add("on"));
  el.addEventListener("click", onClick);
  document.addEventListener("keydown", onKey);
  tickClock(); S.timers.push(setInterval(tickClock, 1000));
  paintRail(); paintPills();
  loadAll(false);
  try{ await startMap() }catch(e){ toast("Map could not start: " + (e.message || e)) }
  S && S.timers.push(setInterval(() => loadAll(false), MIN), setInterval(loadAircraft, 20000), setInterval(deadReckon, 1000), setInterval(trackPoll, 5000), setInterval(moveSats, 2000), setInterval(loadShips, 90000), setInterval(paintDayNight, 60000));
  addEventListener("online", onOnline); addEventListener("offline", paintStatus);
}
function onOnline(){ runQueue(); if(S){ loadAll(true); loadAircraft(); loadShips() } }
function onKey(e){ if(e.key === "Escape" && S) closeOsint() }
export function closeOsint(){
  if(!S) return; const s = S; S = null;
  s.timers.forEach(clearInterval); removeEventListener("online", onOnline); removeEventListener("offline", paintStatus); document.removeEventListener("keydown", onKey);
  s.el.classList.remove("on"); document.documentElement.classList.remove("sheet-open");
  setTimeout(() => { try{ s.map && s.map.remove() }catch(e){} s.el.remove() }, RM() ? 0 : 380);
}

/* ---------- data into the screen ---------- */
let ptT = 0;
function schedulePaint(){
  if(!S) return; clearTimeout(ptT);
  ptT = setTimeout(() => { if(!S) return; buildPlaces(); buildSats(); paintData(); paintAircraft(); paintStatus(); paintTicker() }, 80);
}
async function loadMil(){
  if(!S) return;
  if(!S.mil.length){ try{ const h = await (await caches.open(OC)).match(RELAY + "/mil-last"); if(h){ const o = await h.json(); if(S && !S.mil.length){ S.mil = o.m || []; S.milAt = o.at || 0; paintAircraft() } } }catch(e){} }
  if(navigator.onLine === false || (S.milAt && Date.now() - S.milAt <= MIN)) return;
  for(const u of ["https://api.adsb.lol/v2/mil", "https://api.airplanes.live/v2/mil", "https://opendata.adsb.fi/api/v2/mil"]){
    try{ const r = await fetch(u, {signal:AbortSignal.timeout(7000)}); if(!r.ok) continue; const m = P.mil(await r.json());
      if(m.length && S){ S.mil = m; S.milAt = Date.now(); try{ (await caches.open(OC)).put(RELAY + "/mil-last", new Response(JSON.stringify({m, at:S.milAt}))) }catch(e){} paintAircraft(); break } }catch(e){} }
}
async function loadAll(force){
  if(!S) return;
  if(!S.static){ fetch(new URL("./osintdata.json?b=149", import.meta.url)).then(r => r.json()).then(d => { if(S){ S.static = d; schedulePaint() } }).catch(() => { if(S) S.static = S.static || {zones:[], news:[]} });
    fetch(new URL("./gazetteer.json?b=149", import.meta.url)).then(r => r.json()).then(g => { if(S){ S.gaz = g; schedulePaint() } }).catch(() => { if(S) S.gaz = S.gaz || [] }) }
  const ks = ["quakes", "disasters", "events", "fires", "kp", "flares", "alerts", "tle", "stations"];
  for(const [k, , fk] of SAT_GROUPS) if((prefs.satGroups || ["vis"]).includes(k) && !ks.includes(fk)) ks.push(fk);
  if(prefs.on.rain) ks.push("rain");
  if(prefs.on.sigmet) ks.push("sigmet");
  if(prefs.on.news) ks.push("news", "gdelt"); if(prefs.on.net) ks.push("outages"); if(prefs.on.conf) ks.push("front");
  loadMil();
  if(prefs.on.aq) loadAQ();
  await Promise.all(ks.map(async k => {
    if(!force){ try{ const c = await caches.open(OC), hit = await c.match(RELAY + FEEDS[k].u);
      if(hit){ const txt = await hit.text(), at = +hit.headers.get("x-at") || 0, raw = FEEDS[k].text ? txt : JSON.parse(txt);
        if(S){ S.at[k] = at; S.live = S.live || {}; S.live[k] = Date.now() - at < FEEDS[k].ttl;
          if(k === "tle" || k === "stations" || k.startsWith("sat_")) S.data[k] = P.tle(raw); else if(P[k]) S.data[k] = P[k](raw); else S.data[k] = raw;
          schedulePaint() } } }catch(e){} }
    const r = await getFeed(k, force); if(!S) return; S.at[k] = r.at; S.live = S.live || {}; S.live[k] = r.live;
    if(k === "tle" || k === "stations" || k.startsWith("sat_")){ S.data[k] = P.tle(r.data) } else if(P[k]) S.data[k] = P[k](r.data); else S.data[k] = r.data;
    schedulePaint() }));
}
async function loadAircraft(){
  if(!S || !S.map || !prefs.on.ac) return;
  if(navigator.onLine === false){ paintAircraft(); return }
  const b = S.map.getBounds(), z = S.map.getZoom(); if(z < 3.2){ paintAircraft(); toastOnce("zoom", "Zoom in for fresh civil traffic; military aircraft show worldwide"); return }
  if(S.acBusy || Date.now() - (S.acTry || 0) < 8000){ clearTimeout(S.acLater); S.acLater = setTimeout(loadAircraft, 8000); return }
  S.acBusy = true; S.acTry = Date.now();
  const la0 = Math.max(-85, b.getSouth()), la1 = Math.min(85, b.getNorth()), lo0 = Math.max(-180, b.getWest()), lo1 = Math.min(180, b.getEast());
  const q = `lamin=${la0.toFixed(1)}&lamax=${la1.toFixed(1)}&lomin=${lo0.toFixed(1)}&lomax=${lo1.toFixed(1)}`, c = S.map.getCenter();
  const dist = Math.max(25, Math.min(250, Math.round(Math.max(la1 - la0, (lo1 - lo0) * Math.cos(c.lat * Math.PI / 180)) * 30))), la = c.lat.toFixed(2), lo = c.lng.toFixed(2);
  // build 94: the phone asks the aircraft feeds itself (they refuse Cloudflare's servers); the relay is the last resort
  const SRC = [["adsblol", `https://api.adsb.lol/v2/point/${la}/${lo}/${dist}`], ["opensky", `https://opensky-network.org/api/states/all?${q}`],
    ["airplaneslive", `https://api.airplanes.live/v2/point/${la}/${lo}/${dist}`], ["adsbfi", `https://opendata.adsb.fi/api/v2/lat/${la}/lon/${lo}/dist/${dist}`], ["relay", `${RELAY}/flights?${q}`]];
  const order = S.acSrc ? [...SRC.filter(x => x[0] === S.acSrc), ...SRC.filter(x => x[0] !== S.acSrc)] : SRC;
  for(const [n, u] of order){
    try{ const r = await fetch(u, {signal:AbortSignal.timeout(9000)}); if(!r.ok) continue; let j = await r.json(); if(n !== "relay") j = {src:n, data:j};
      const list = P.ac(j); if(!list.length && n !== order[order.length - 1][0]) continue; if(!S) return;
      mergeAc(list, Date.now()); S.acSrc = n; S.acAt = Date.now();
      try{ (await caches.open(OC)).put(RELAY + "/flights-last", new Response(JSON.stringify({j, at:S.acAt}))) }catch(e){}
      break }catch(e){} }
  S && (S.acBusy = false); paintAircraft();
}
async function lastAircraft(){ try{ const h = await (await caches.open(OC)).match(RELAY + "/flights-last"); if(h){ const o = await h.json(); mergeAc(P.ac(o.j), o.at); S.acAt = o.at } }catch(e){} }
// aircraft are kept by id: a failed or partial request no longer wipes them; unseen for 90 s, they go
function pushTrail(id, lon, lat){ if(!S || !S.trails) return; let tr = S.trails.get(id); if(!tr){ tr = []; S.trails.set(id, tr) }
  const last = tr[tr.length - 1]; if(!last || Math.abs(last[0] - lon) > .003 || Math.abs(last[1] - lat) > .003){ tr.push([lon, lat]); if(tr.length > 16) tr.shift() } }
function mergeAc(list, at){ S.acMap = S.acMap || new Map(); for(const a of list){ const o = S.acMap.get(a.id); pushTrail(a.id, a.lon, a.lat); S.acMap.set(a.id, Object.assign(o || {}, a, {fx:a.lon, fy:a.lat, fixAt:at})) }
  for(const [k, a] of S.acMap) if(Date.now() - a.fixAt > 90e3 && !(S.sel && S.sel.id === k)){ S.acMap.delete(k); S.trails && S.trails.delete(k) }
  S.ac = [...S.acMap.values()] }
// between updates each aircraft moves along its track at its ground speed (up to 60 s past the last fix)
function deadReckon(){
  if(!S || !S.map || !prefs.on.ac) return; const now = Date.now();
  for(const a of [...(S.ac || []), ...(S.mil || [])]){ if(a.fx == null){ a.fx = a.lon; a.fy = a.lat; a.fixAt = a.fixAt || now }
    const dt = Math.min(60, (now - a.fixAt) / 1000); if(!a.gs || dt <= 0) continue;
    const d = a.gs * dt / 3600 / 60, r = (a.trk || 0) * Math.PI / 180; a.lat = a.fy + d * Math.cos(r); a.lon = a.fx + d * Math.sin(r) / Math.max(.2, Math.cos(a.fy * Math.PI / 180)) }
  paintAircraft(true);
}
// the tracked aircraft gets its own fresh position every 5 s
async function trackPoll(){
  if(!S || !S.follow || !S.sel || S.sel.k !== "ac" || navigator.onLine === false) return; const h = S.sel.hex;
  for(const u of [`https://api.adsb.lol/v2/hex/${h}`, `https://api.airplanes.live/v2/hex/${h}`, `https://opendata.adsb.fi/api/v2/hex/${h}`]){
    try{ const r = await fetch(u, {signal:AbortSignal.timeout(6000)}); if(!r.ok) continue; const a = P.mil(await r.json())[0]; if(!a || !S || !S.sel || S.sel.hex !== h) continue;
      a.mil = S.sel.mil; const now = Date.now(); pushTrail(a.id, a.lon, a.lat); Object.assign(S.sel, a, {fx:a.lon, fy:a.lat, fixAt:now}); if(S.acMap && S.acMap.has(S.sel.id)) S.acMap.set(S.sel.id, S.sel); break }catch(e){} }
}

/* ships: AIS positions for the view (zoom 4 and closer), last copy kept for offline */
const shipCls = t => t >= 70 && t < 80 ? "cargo" : t >= 80 && t < 90 ? "tanker" : t >= 60 && t < 70 ? "pass" : t === 30 ? "fish" : "other";
const SHIPT = {cargo:"CARGO", tanker:"TANKER", pass:"PASSENGER", fish:"FISHING", other:"VESSEL"};
async function loadShips(){
  if(!S || !S.map || !prefs.on.ship) { if(S) paintShips(); return }
  if(navigator.onLine !== false && S.map.getZoom() >= 4){ const b = S.map.getBounds();
    const q = `lamin=${b.getSouth().toFixed(1)}&lamax=${b.getNorth().toFixed(1)}&lomin=${b.getWest().toFixed(1)}&lomax=${b.getEast().toFixed(1)}`;
    try{ const r = await fetch(`${RELAY}/ships?${q}`); if(r.ok){ const j = await r.json(); if(!S) return; S.ships = j.map(x => ({k:"ship", ...x})); S.shipAt = Date.now();
      try{ (await caches.open(OC)).put(RELAY + "/ships-last", new Response(JSON.stringify({j:S.ships, at:S.shipAt}))) }catch(e){} } }catch(e){} }
  else if(navigator.onLine !== false) toastOnce("ships", "Zoom in to see ships");
  if(!S.ships){ try{ const h = await (await caches.open(OC)).match(RELAY + "/ships-last"); if(h){ const o = await h.json(); S.ships = o.j; S.shipAt = o.at } }catch(e){} }
  paintShips();
}
function paintShips(){ if(!S) return; setSrc("os-ship", prefs.on.ship ? (S.ships || []).map(x => pt(x, {id:String(x.id), cog:x.hdg != null && x.hdg < 360 ? x.hdg : x.cog || 0, cls:shipCls(x.type)})) : []); paintRail() }
/* public cameras: the list ships with the app (cameras.json, from OSIRIS's public camera lists), so it works offline */
async function loadCams(){
  if(!S.cams){ try{ const r = await fetch(new URL("./cameras.json?b=149", import.meta.url)); const a = await r.json(); if(!S) return;
    S.cams = a.map(c => ({k:"cam", lat:c[0], lon:c[1], name:c[2], city:c[3], ctry:c[4], img:c[5], stream:c[6], st:c[7], ext:c[8], src:c[9]})) }catch(e){ S.cams = [] } }
  setSrc("os-cam", prefs.on.cam ? S.cams.map((c, i) => pt(c, {i})) : []); paintRail();
}
const camImg = u => u.startsWith("P") ? RELAY + "/img?url=" + encodeURIComponent(u.slice(1)) : u;

/* news on the map: headlines pinned by the first place they name (country, capital or a few well-known names) */
function placeOf(t){ if(!t || !S.gaz) return null; for(const g of S.gaz){ const n = g[0], re = n.length <= 3 ? new RegExp("\\b" + n + "\\b") : new RegExp("\\b" + n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "i"); if(re.test(t)) return g } return null }
function buildPlaces(){
  const items = [...(S.data.news || []).map(n => ({title:n.title, link:n.link, t:n.t, src:n.src})),
    ...((S.data.gdelt || {}).articles || []).map(a => ({title:a.title, link:a.url, t:Date.parse(String(a.seendate || "").replace(/(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z/, "$1-$2-$3T$4:$5:$6Z")) || 0, src:a.domain || "GDELT"}))];
  const by = new Map(); for(const i of items){ const g = placeOf(i.title); if(!g) continue; const k = g[1] + g[0]; if(!by.has(k)) by.set(k, {k:"place", id:"p" + k, name:g[0], iso:g[1], lat:g[2], lon:g[3], items:[]}); by.get(k).items.push(i) }
  S.places = [...by.values()].map(p => (p.items.sort((a, b) => b.t - a.t), p));
  const out = ((S.data.outages || {}).data || []).map((e, n) => { const code = String(e.location || (e.entity || {}).code || "").split("/").pop().toUpperCase(), g = (S.gaz || []).find(x => x[1] === code);
    return g ? {k:"outage", id:"o" + n, name:e.location_name || (e.entity || {}).name || g[0], lat:g[2] + (n % 5) * .3, lon:g[3] + (n % 3) * .3, start:(e.start || 0) * 1000, dur:e.duration, score:e.score, src:e.datasource} : null }).filter(Boolean);
  S.outs = out;
}
/* air quality: current US AQI and PM2.5 for capitals and big cities (Open-Meteo, asked by the phone) */
async function loadAQ(){
  if(!S || !S.gaz || navigator.onLine === false) return; if(S.aq && Date.now() - S.aqAt < 30 * MIN) return paintData();
  const cities = S.gaz.filter(g => /^(Delhi|Mumbai|Beijing|Tokyo|Seoul|Bangkok|Jakarta|Manila|Hanoi|Dhaka|Karachi|Islamabad|Kathmandu|Colombo|Tehran|Riyadh|Dubai|Doha|Cairo|Lagos|Nairobi|Johannesburg|Istanbul|Moscow|Kyiv|Berlin|Paris|London|Brussels|New York|Washington|Mexico City|Brasilia|Buenos Aires|Sydney|Ottawa|Singapore|Hong Kong|Taipei|Kabul|Baghdad|Ankara)$/.test(g[0]));
  try{ const u = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${cities.map(c => c[2]).join(",")}&longitude=${cities.map(c => c[3]).join(",")}&current=us_aqi,pm2_5`;
    const j = await (await fetch(u, {signal:AbortSignal.timeout(10000)})).json(), arr = Array.isArray(j) ? j : [j];
    S.aq = arr.map((r, i) => r && r.current ? {k:"aq", id:"a" + i, name:cities[i][0], lat:cities[i][2], lon:cities[i][3], aqi:r.current.us_aqi, pm:r.current.pm2_5, t:Date.parse(r.current.time + "Z") || Date.now()} : null).filter(Boolean); S.aqAt = Date.now() }catch(e){}
  paintData();
}
const aqCol = a => a <= 50 ? "#00E676" : a <= 100 ? "#FFD700" : a <= 150 ? "#FF9500" : a <= 200 ? "#FF3D3D" : "#B388FF";

/* GNSS / GPS jamming: inferred from ADS-B nac_p <= 4 or nic <= 4 in live aircraft + military traffic */
function buildJam(){
  if(!S) return []; const cells = new Map(), seen = new Set();
  for(const a of [...(S.ac || []), ...(S.mil || [])]){
    if(a.lat == null || a.lon == null || seen.has(a.id)) continue; seen.add(a.id);
    const gla = Math.round(a.lat), glo = Math.round(a.lon), k = gla + "," + glo;
    let c = cells.get(k); if(!c){ c = {k:"jam", id:"j" + k, lat:gla, lon:glo, bad:0, total:0, samples:[]}; cells.set(k, c) }
    c.total++; if(a.jam){ c.bad++; if(c.samples.length < 5) c.samples.push(a.cs || String(a.hex).toUpperCase()) }
  }
  S.jam = [...cells.values()].filter(c => c.bad > 0).map(c => ({...c, pct:Math.round(c.bad / c.total * 100)}));
  return S.jam;
}

/* Solar terminator (day/night shadow): pure math from UTC, works offline on 2D and 3D globe */
function dayNightGeo(d = new Date()){
  const rad = Math.PI / 180, deg = 180 / Math.PI;
  const doy = (d - new Date(Date.UTC(d.getUTCFullYear(), 0, 0))) / 86400e3;
  const g = 2 * Math.PI / 365 * (doy - 1 + (d.getUTCHours() - 12) / 24);
  const dec = (0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g)) * deg;
  const eqT = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const subLon = -((d.getUTCHours() * 60 + d.getUTCMinutes() + eqT) / 4 - 180);
  const tanDec = Math.tan(dec * rad), line = [];
  for(let lon = -180; lon <= 180; lon += 4){
    const ha = (lon - subLon) * rad;
    const lat = Math.abs(tanDec) < 1e-4 ? (Math.cos(ha) >= 0 ? -89 : 89) : Math.atan(-Math.cos(ha) / tanDec) * deg;
    line.push([lon, Math.max(-85, Math.min(85, lat))]);
  }
  const nightPole = dec >= 0 ? -85 : 85;
  const poly = [...line, [180, nightPole], [-180, nightPole], line[0]];
  return [{type:"Feature", geometry:{type:"Polygon", coordinates:[poly]}, properties:{k:"night"}}, {type:"Feature", geometry:{type:"LineString", coordinates:line}, properties:{k:"term"}}];
}
function paintDayNight(){ if(!S || !S.map || !S.map.getSource("os-dn")) return; setSrc("os-dn", prefs.on.daynight ? dayNightGeo().map(f => f) : []) }

/* Strategic infrastructure: maritime chokepoints, nuclear sites, and key air/naval bases (offline-ready) */
const INFRA = [
  {id:"ch-red", type:"CHOKEPOINT", name:"Bab el-Mandeb Strait", lat:12.58, lon:43.33, note:"Red Sea / Gulf of Aden bottleneck (~12% global trade)"},
  {id:"ch-hor", type:"CHOKEPOINT", name:"Strait of Hormuz", lat:26.56, lon:56.25, note:"Persian Gulf oil & LNG transit corridor"},
  {id:"ch-suez", type:"CHOKEPOINT", name:"Suez Canal", lat:30.46, lon:32.34, note:"Mediterranean–Red Sea maritime link"},
  {id:"ch-mal", type:"CHOKEPOINT", name:"Strait of Malacca", lat:2.5, lon:101.2, note:"Indian Ocean–South China Sea main shipping lane"},
  {id:"ch-bos", type:"CHOKEPOINT", name:"Bosphorus Strait", lat:41.12, lon:29.08, note:"Black Sea–Mediterranean naval & grain corridor"},
  {id:"ch-tai", type:"CHOKEPOINT", name:"Taiwan Strait", lat:24.15, lon:119.5, note:"East Asia strategic shipping & airspace corridor"},
  {id:"ch-pan", type:"CHOKEPOINT", name:"Panama Canal", lat:9.08, lon:-79.68, note:"Atlantic–Pacific maritime lock corridor"},
  {id:"bs-dgo", type:"BASE", name:"Diego Garcia (NSF)", lat:-7.31, lon:72.41, note:"Indian Ocean strategic bomber & naval logistics hub"},
  {id:"bs-aud", type:"BASE", name:"Al Udeid Air Base", lat:25.12, lon:51.31, note:"CENTCOM forward air operations hub, Qatar"},
  {id:"bs-ram", type:"BASE", name:"Ramstein Air Base", lat:49.44, lon:7.6, note:"USAFE & NATO Allied Air Command, Germany"},
  {id:"bs-inc", type:"BASE", name:"Incirlik Air Base", lat:37.0, lon:35.43, note:"Eastern Med / Turkey strategic air base"},
  {id:"bs-kad", type:"BASE", name:"Kadena Air Base", lat:26.35, lon:127.77, note:"Okinawa Indo-Pacific air hub"},
  {id:"bs-and", type:"BASE", name:"Andersen AFB", lat:13.58, lon:144.92, note:"Guam Western Pacific bomber & ISR hub"},
  {id:"bs-dji", type:"BASE", name:"Djibouti Logistics Hub", lat:11.55, lon:43.15, note:"Multi-nation Horn of Africa naval/air staging"},
  {id:"nu-zap", type:"NUCLEAR", name:"Zaporizhzhia NPP", lat:47.51, lon:34.58, note:"Europe's largest nuclear plant (frontline proximity)"},
  {id:"nu-bus", type:"NUCLEAR", name:"Bushehr NPP", lat:28.83, lon:50.89, note:"Iranian Persian Gulf nuclear power station"},
  {id:"nu-nat", type:"NUCLEAR", name:"Natanz Facility", lat:33.72, lon:51.72, note:"Uranium enrichment complex, central Iran"},
  {id:"nu-kud", type:"NUCLEAR", name:"Kudankulam NPP", lat:8.17, lon:77.71, note:"India's largest nuclear power complex, Tamil Nadu"},
  {id:"nu-tar", type:"NUCLEAR", name:"Tarapur Atomic Station", lat:19.83, lon:72.66, note:"Nuclear power station north of Mumbai"},
  {id:"nu-yong", type:"NUCLEAR", name:"Yongbyon Complex", lat:39.8, lon:125.75, note:"DPRK nuclear research & reactor site"},
  {id:"in-vabb", type:"BASE", name:"Mumbai (VABB)", lat:19.09, lon:72.87, note:"Western India primary international & naval-adjacent hub"},
  {id:"in-vidp", type:"BASE", name:"Delhi (VIDP)", lat:28.56, lon:77.1, note:"Northern India primary civil & IAF Hindon/Palam corridor"},
  {id:"in-kar", type:"BASE", name:"INS Kadamba (Karwar)", lat:14.79, lon:74.13, note:"Indian Navy Western Fleet carrier base"},
  {id:"in-anc", type:"BASE", name:"Andaman & Nicobar Cmd", lat:11.65, lon:92.73, note:"Tri-service command overlooking Malacca approaches"},
  {id:"in-leh", type:"BASE", name:"Leh / Ladakh (VILH)", lat:34.14, lon:77.55, note:"High-altitude Himalayan strategic air hub"}
].map(x => ({k:"infra", ...x}));


/* satellites: positions from saved orbits, so they keep moving offline */
const SAT_FLAGS = [
  [/ISS|ZARYA/i, "🌐", "INTL"],
  [/^(GSAT|INSAT|CARTOSAT|RESOURCESAT|EOS-0|IRNSS|NAVIC|RISAT|OCEANSAT|ADITYA|CHANDRAYAAN|MEGHA|SARAL|SCATSAT|ASTROSAT|HYSIS)/i, "🇮🇳", "INDIA"],
  [/^(CSS|TIANHE|WENTIAN|MENGTIAN|SHENZHOU|TIANZHOU|YAOGAN|FENGYUN|FY-|BEIDOU|GAOFEN|GF-|TIANTONG|SHIJIAN|SJ-|JILIN|ZIYUAN|HY-|HAIYANG|CZ-)/i, "🇨🇳", "CHINA"],
  [/^(COSMOS|KOSMOS|GLONASS|METEOR|PROGRESS|SOYUZ|RESURS|KANOPUS|LUCH|YAMAL|EXPRESS|EKSPRESS|MERIDIAN|BARS|PERSONA|LIANA)/i, "🇷🇺", "RUSSIA"],
  [/^(USA |GPS |NOAA|GOES|LANDSAT|STARLINK|IRIDIUM|NROL|TDRS|SBIRS|AEHF|WGS|MUOS|DMSP|DSP |SBSS|GSSAP|JPSS|SUOMI|AQUA|TERRA|AURA|ICESAT|JWT|HST|TESS)/i, "🇺🇸", "USA"],
  [/^(GALILEO|SENTINEL|METEOSAT|MSG-|MTG-|METOP|ENVISAT|ERS-|SMOS|SWARM|CRYO|AEOLUS|BIOMASS)/i, "🇪🇺", "EU/ESA"],
  [/^(ONEWEB|SKYNET|NOVA|UK-DMC|CARBONITE)/i, "🇬🇧", "UK"],
  [/^(ALOS|HIMAWARI|QZS|MICHIBIKI|IGS|GOSAT|GCOM|ASNARO|SLIM|XRISM)/i, "🇯🇵", "JAPAN"],
  [/^(SPOT|PLEIADES|HELIOS|CSO|SYRACUSE|CERES|ELISA|SWOT)/i, "🇫🇷", "FRANCE"],
  [/^(SAR-LUPE|TERRASAR|TANDEM-X|SARAH|HEINRICH)/i, "🇩🇪", "GERMANY"],
  [/^(ARIRANG|KOMPSAT|KOREASAT|CAS500)/i, "🇰🇷", "S. KOREA"],
  [/^(OFEQ|EROS|AMOS|TECSAR|DROR)/i, "🇮🇱", "ISRAEL"],
  [/^(RADARSAT|RCM-|SCISAT|NEOSSAT|SAPPHIRE)/i, "🇨🇦", "CANADA"],
  [/^(TURKSAT|GOKTURK|IMECE)/i, "🇹🇷", "TURKEY"],
  [/^(YAHSAT|KHALIFASAT|MBZ-SAT|DUBAISAT)/i, "🇦🇪", "UAE"],
  [/^(ARABSAT|SAUDISAT|BADR)/i, "🇸🇦", "SAUDI"],
  [/^(HISPASAT|PAZ|INGENIO)/i, "🇪🇸", "SPAIN"],
  [/^(COSMO-SKYMED|PRISMA|SICRAL)/i, "🇮🇹", "ITALY"]
];
function satFlag(name){ for(const [re, fl, ct] of SAT_FLAGS) if(re.test(name)) return [fl, ct]; return ["🛰️", ""] }
function buildSats(){
  const sl = window.satellite; if(!sl) return;
  const seen = new Set(), list = [], on = prefs.satGroups || ["vis"];
  const add = (arr, cat) => { for(const t of arr || []){ const id = t.l1.slice(2, 7); if(seen.has(id)) continue; seen.add(id);
    const [flag, ctry] = satFlag(t.name);
    try{ list.push({name:t.name, id, cat, flag, ctry, rec:sl.twoline2satrec(t.l1, t.l2)}) }catch(e){} } };
  add((S.data.stations || []).slice(0, 12), "station");
  for(const [k, , fk, cat] of SAT_GROUPS) if(on.includes(k)) add(S.data[fk], cat);
  S.sats = list; moveSats();
}
function satAt(rec, d){ const sl = window.satellite, pv = sl.propagate(rec, d); if(!pv || !pv.position) return null; const g = sl.eciToGeodetic(pv.position, sl.gstime(d));
  const v = pv.velocity ? Math.hypot(pv.velocity.x, pv.velocity.y, pv.velocity.z) : 0; return {lon:sl.degreesLong(g.longitude), lat:sl.degreesLat(g.latitude), alt:g.height, v} }
function footprintGeo(lat, lon, altKm){
  if(!altKm || altKm <= 0) return null;
  const R = 6371, th = Math.acos(R / (R + altKm)), r = Math.PI / 180, la1 = lat * r, lo1 = lon * r, pts = [];
  for(let i = 0; i <= 36; i++){ const br = i * 10 * r, la2 = Math.asin(Math.sin(la1) * Math.cos(th) + Math.cos(la1) * Math.sin(th) * Math.cos(br));
    const lo2 = lo1 + Math.atan2(Math.sin(br) * Math.sin(th) * Math.cos(la1), Math.cos(th) - Math.sin(la1) * Math.sin(la2));
    pts.push([((lo2 / r + 540) % 360) - 180, la2 / r]) }
  return {type:"Feature", geometry:{type:"Polygon", coordinates:[pts]}, properties:{km:Math.round(th * R)}};
}
function moveSats(){
  if(!S || !S.map || !S.map.getSource("os-sat") || !window.satellite) return; const d = new Date(), f = [];
  for(const s of S.sats){ const p = satAt(s.rec, d); if(!p || !isFinite(p.lon)) continue; s.p = p; f.push(pt(p, {id:s.id, name:s.name, flag:s.flag || "🛰️", cat:s.cat || "visual", iss:/ISS|ZARYA/.test(s.name) ? 1 : 0})) }
  S.map.getSource("os-sat").setData(fc(prefs.on.sat ? f : []));
  if(S.sel && S.sel.k === "sat"){ const fp = S.sel.s.p ? footprintGeo(S.sel.s.p.lat, S.sel.s.p.lon, S.sel.s.p.alt) : null; setSrc("os-foot", fp ? [fp] : []); paintCard() }
}
function orbitOf(s){ const out = [], d0 = Date.now(); let seg = [];
  for(let m = -45; m <= 95; m += 1){ const p = satAt(s.rec, new Date(d0 + m * MIN)); if(!p) continue; if(seg.length && Math.abs(p.lon - seg[seg.length - 1][0]) > 180){ out.push(seg); seg = [] } seg.push([p.lon, p.lat]) }
  out.push(seg); return {type:"Feature", geometry:{type:"MultiLineString", coordinates:out}, properties:{}} }

/* ---------- map ---------- */
async function startMap(){
  const satP = window.satellite ? Promise.resolve() : new Promise(res => { const s = document.createElement("script"); s.src = new URL("./vendor/satellite/satellite.min.js", import.meta.url).href; s.onload = res; s.onerror = res; document.head.appendChild(s) });
  const [B] = await Promise.all([import("./brief.js?b=149"), satP]);
  const ml = await B.loadLib();
  if(!S) return; buildSats();
  let style;
  try{ const raw = await (await B.cget(B.STYLES.dark, false)).text(); style = JSON.parse(B.toP(raw)) }
  catch(e){ const g = await import("./globedata.js"); const rings = g.WORLD.split("|").map(r => r.trim().split(" ").map(p => p.split(",").map(Number)));
    style = {version:8, sources:{land:{type:"geojson", data:{type:"Feature", geometry:{type:"MultiPolygon", coordinates:rings.map(r => [r])}, properties:{}}}},
      layers:[{id:"bg", type:"background", paint:{"background-color":"#04040A"}}, {id:"land", type:"fill", source:"land", paint:{"fill-color":"#0E1220", "fill-outline-color":"rgba(212,175,55,.35)"}}]};
    toast("Offline: coastlines only here. Save an area with signal for the full map") }
  style.projection = {type:prefs.proj};
  style.sources.os_sat = {type:"raster", tiles:["ptc://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"], tileSize:256, maxzoom:17, attribution:"Imagery Esri"};
  style.sources.os_s2 = {type:"raster", tiles:["ptc://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2023_3857/default/g/{z}/{y}/{x}.jpg"], tileSize:256, maxzoom:15, attribution:"Sentinel-2 cloudless by EOX (CC BY-NC-SA 4.0), contains Copernicus data"};
  style.layers.splice(1, 0, {id:"os-satimg", type:"raster", source:"os_sat", layout:{visibility:prefs.look === "sat" ? "visible" : "none"}}, {id:"os-s2img", type:"raster", source:"os_s2", layout:{visibility:prefs.look === "s2" ? "visible" : "none"}});
  const map = new ml.Map({container:S.el.querySelector(".os-map"), style, center:[80, 20], zoom:3.4, pitch:0, attributionControl:{compact:true}, maxPitch:70});
  S.map = map;
  await new Promise(r => map.once("load", r)); if(!S) return;
  addImages(map); addLayers(map);
  if(!S.acAt) await lastAircraft();
  paintData(); paintAircraft(); moveSats(); loadAircraft();
  map.on("moveend", () => { clearTimeout(S && S.mv); if(S) S.mv = setTimeout(() => { loadAircraft(); loadShips() }, 600) });
  loadCams(); loadShips();
  map.on("click", e => { if(S.draw){ S.draw.pts.push([e.lngLat.lng, e.lngLat.lat]); paintDraw(); return } const f = map.queryRenderedFeatures([[e.point.x - 10, e.point.y - 10], [e.point.x + 10, e.point.y + 10]], {layers:["os-ac", "os-ship", "os-tv", "os-cam", "os-sat", "os-infra", "os-jam", "os-place", "os-out", "os-aq", "os-quake", "os-gdacs", "os-eonet", "os-zone", "os-sigmet-f", "os-fire"].filter(l => map.getLayer(l))})[0];
    if(!f){ select(null); return } select(pick(f)) });
  map.on("dragstart", () => { if(S && S.follow){ S.follow = false; paintCard(); toast("Tracking stopped") } });
  window.__os = {map, S, select, getFeed};   // for the tests
}
function addImages(map){
  const c = document.createElement("canvas"), n = 48; c.width = c.height = n; const g = c.getContext("2d"); g.translate(n / 2, n / 2); g.scale(n / 24, n / 24); g.translate(-12, -12);
  g.fillStyle = "#fff"; g.fill(new Path2D("M10.5 3.5l1.5-1 1.5 1V9l7 4v2l-7-2v5l2 1.5V21l-3.5-1-3.5 1v-1.5l2-1.5v-5l-7 2v-2l7-4z"));
  map.addImage("os-plane", g.getImageData(0, 0, n, n), {sdf:true, pixelRatio:2});
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, n, n); g.beginPath(); g.moveTo(24, 6); g.lineTo(33, 40); g.lineTo(24, 34); g.lineTo(15, 40); g.closePath(); g.fill();
  map.addImage("os-ship", g.getImageData(0, 0, n, n), {sdf:true, pixelRatio:2});
}
function addLayers(map){
  const src = id => map.addSource(id, {type:"geojson", data:fc([])});
  ["os-dn", "os-front", "os-sigmet", "os-zone", "os-jam", "os-fire", "os-quake", "os-gdacs", "os-eonet", "os-infra", "os-out", "os-aq", "os-place", "os-tv", "os-cam", "os-ship", "os-draw", "os-route", "os-trail", "os-foot", "os-orbit", "os-sat", "os-emg", "os-ac", "os-selp"].forEach(src);
  map.addLayer({id:"os-dn-f", type:"fill", source:"os-dn", filter:["==", ["get", "k"], "night"], paint:{"fill-color":"#02030A", "fill-opacity":.38}});
  map.addLayer({id:"os-dn-l", type:"line", source:"os-dn", filter:["==", ["get", "k"], "term"], paint:{"line-color":"#D4AF37", "line-width":1.2, "line-opacity":.55, "line-dasharray":[3, 3]}});
  map.addLayer({id:"os-front-f", type:"fill", source:"os-front", filter:["==", ["geometry-type"], "Polygon"], paint:{"fill-color":"#FF3D3D", "fill-opacity":.16}});
  map.addLayer({id:"os-front-l", type:"line", source:"os-front", filter:["==", ["geometry-type"], "Polygon"], paint:{"line-color":"#FF3D3D", "line-width":1, "line-opacity":.6}});
  map.addLayer({id:"os-sigmet-f", type:"fill", source:"os-sigmet", paint:{"fill-color":["match", ["get", "hz"], "VA", "#E040FB", "CONV", "#FF3D3D", "TS", "#FF3D3D", "TURB", "#FF9500", "ICE", "#00E5FF", "#FFD700"], "fill-opacity":.14}});
  map.addLayer({id:"os-sigmet-l", type:"line", source:"os-sigmet", paint:{"line-color":["match", ["get", "hz"], "VA", "#E040FB", "CONV", "#FF3D3D", "TS", "#FF3D3D", "TURB", "#FF9500", "ICE", "#00E5FF", "#FFD700"], "line-width":1.3, "line-opacity":.75, "line-dasharray":[2, 2]}});
  map.addLayer({id:"os-zone", type:"circle", source:"os-zone", paint:{"circle-radius":["interpolate", ["linear"], ["zoom"], 2, ["match", ["get", "sev"], "war", 16, "high", 12, 9], 6, ["match", ["get", "sev"], "war", 60, "high", 44, 32]],
    "circle-color":["match", ["get", "sev"], "war", "#FF3D3D", "high", "#FF9500", "#FFD700"], "circle-opacity":.12, "circle-stroke-width":1.2, "circle-stroke-color":["match", ["get", "sev"], "war", "#FF3D3D", "high", "#FF9500", "#FFD700"]}});
  map.addLayer({id:"os-zone-l", type:"symbol", source:"os-zone", layout:{"text-field":["get", "label"], "text-size":9.5, "text-font":["Noto Sans Regular"], "text-letter-spacing":.12, "text-offset":[0, 1.6]}, paint:{"text-color":"#FF8A80", "text-halo-color":"#04040A", "text-halo-width":1.2}});
  map.addLayer({id:"os-jam", type:"circle", source:"os-jam", paint:{"circle-radius":["interpolate", ["linear"], ["zoom"], 2, 10, 6, 22], "circle-color":["case", [">=", ["get", "pct"], 50], "rgba(255,61,61,.26)", "rgba(255,149,0,.22)"], "circle-stroke-color":["case", [">=", ["get", "pct"], 50], "#FF3D3D", "#FF9500"], "circle-stroke-width":1.4}});
  map.addLayer({id:"os-jam-l", type:"symbol", source:"os-jam", layout:{"text-field":["concat", "GPS ", ["to-string", ["get", "pct"]], "%"], "text-size":8.5, "text-font":["Noto Sans Regular"], "text-allow-overlap":true}, paint:{"text-color":"#FFD0D0", "text-halo-color":"#04040A", "text-halo-width":1}});
  map.addLayer({id:"os-fire", type:"circle", source:"os-fire", paint:{"circle-radius":["interpolate", ["linear"], ["zoom"], 2, 1.2, 8, 3.5], "circle-color":["case", [">", ["get", "frp"], 50], "#FF3D3D", "#FF7A2F"], "circle-opacity":.85}});
  map.addLayer({id:"os-quake-r", type:"circle", source:"os-quake", paint:{"circle-radius":["*", ["get", "mag"], 3.2], "circle-color":"transparent", "circle-stroke-color":"#FF9500", "circle-stroke-width":1, "circle-stroke-opacity":.6}});
  map.addLayer({id:"os-quake", type:"circle", source:"os-quake", paint:{"circle-radius":["*", ["get", "mag"], 1.5], "circle-color":"rgba(255,149,0,.35)", "circle-stroke-color":"#FF9500", "circle-stroke-width":1.2}});
  map.addLayer({id:"os-gdacs", type:"circle", source:"os-gdacs", paint:{"circle-radius":6, "circle-color":"transparent", "circle-stroke-width":2,
    "circle-stroke-color":["match", ["get", "level"], "Red", "#FF3D3D", "Orange", "#FF9500", "#00E676"]}});
  map.addLayer({id:"os-eonet", type:"circle", source:"os-eonet", paint:{"circle-radius":4.5, "circle-color":"#E040FB", "circle-stroke-color":"#04040A", "circle-stroke-width":1}});
  map.addLayer({id:"os-infra", type:"circle", source:"os-infra", paint:{"circle-radius":5.5, "circle-color":"#04040A", "circle-stroke-width":1.8, "circle-stroke-color":["match", ["get", "type"], "NUCLEAR", "#FFD700", "BASE", "#448AFF", "#00E5FF"]}});
  map.addLayer({id:"os-infra-l", type:"symbol", source:"os-infra", minzoom:3.5, layout:{"text-field":["get", "name"], "text-size":8.5, "text-font":["Noto Sans Regular"], "text-offset":[0, 1.3]}, paint:{"text-color":"#c9d4e3", "text-halo-color":"#04040A", "text-halo-width":1}});
  map.addLayer({id:"os-cam", type:"circle", source:"os-cam", paint:{"circle-radius":4, "circle-color":"#04040A", "circle-stroke-color":"#00E676", "circle-stroke-width":1.6}});
  map.addLayer({id:"os-ship", type:"symbol", source:"os-ship", layout:{"icon-image":"os-ship", "icon-size":["interpolate", ["linear"], ["zoom"], 4, .45, 10, .8], "icon-rotate":["get", "cog"], "icon-rotation-alignment":"map", "icon-allow-overlap":true},
    paint:{"icon-color":["match", ["get", "cls"], "cargo", "#7CFC9A", "tanker", "#FF6B6B", "pass", "#448AFF", "fish", "#FFD700", "#9FB0C4"]}});
  map.addLayer({id:"os-out", type:"circle", source:"os-out", paint:{"circle-radius":7, "circle-color":"rgba(255,215,0,.15)", "circle-stroke-color":"#FFD700", "circle-stroke-width":1.5}});
  map.addLayer({id:"os-aq", type:"circle", source:"os-aq", paint:{"circle-radius":6, "circle-color":["get", "col"], "circle-opacity":.8, "circle-stroke-color":"#04040A", "circle-stroke-width":1}});
  map.addLayer({id:"os-aq-l", type:"symbol", source:"os-aq", layout:{"text-field":["to-string", ["get", "aqi"]], "text-size":9, "text-font":["Noto Sans Regular"], "text-offset":[0, 1.3]}, paint:{"text-color":["get", "col"], "text-halo-color":"#04040A", "text-halo-width":1}});
  map.addLayer({id:"os-place", type:"circle", source:"os-place", paint:{"circle-radius":["interpolate", ["linear"], ["get", "n"], 1, 5, 10, 12], "circle-color":"rgba(255,64,129,.25)", "circle-stroke-color":"#FF4081", "circle-stroke-width":1.4}});
  map.addLayer({id:"os-place-l", type:"symbol", source:"os-place", layout:{"text-field":["to-string", ["get", "n"]], "text-size":9, "text-font":["Noto Sans Regular"], "text-allow-overlap":true}, paint:{"text-color":"#FFD1E0"}});
  map.addLayer({id:"os-tv", type:"circle", source:"os-tv", paint:{"circle-radius":5, "circle-color":"#04040A", "circle-stroke-color":"#ffffff", "circle-stroke-width":1.6}});
  map.addLayer({id:"os-draw-f", type:"fill", source:"os-draw", filter:["==", ["geometry-type"], "Polygon"], paint:{"fill-color":"#D4AF37", "fill-opacity":.12}});
  map.addLayer({id:"os-draw-l", type:"line", source:"os-draw", filter:["!=", ["geometry-type"], "Point"], paint:{"line-color":"#D4AF37", "line-width":1.6, "line-dasharray":[2, 1]}});
  map.addLayer({id:"os-draw-p", type:"circle", source:"os-draw", filter:["==", ["geometry-type"], "Point"], paint:{"circle-radius":4, "circle-color":"#D4AF37"}});
  map.addLayer({id:"os-route", type:"line", source:"os-route", paint:{"line-color":"#D4AF37", "line-width":1.6, "line-dasharray":[3, 3], "line-opacity":.75}});
  map.addLayer({id:"os-trail", type:"line", source:"os-trail", paint:{"line-color":"#00E5FF", "line-width":2, "line-dasharray":[2, 2], "line-opacity":.85}});
  map.addLayer({id:"os-foot-f", type:"fill", source:"os-foot", paint:{"fill-color":"#00E676", "fill-opacity":.07}});
  map.addLayer({id:"os-foot-l", type:"line", source:"os-foot", paint:{"line-color":"#00E676", "line-width":1, "line-dasharray":[3, 3], "line-opacity":.5}});
  map.addLayer({id:"os-orbit", type:"line", source:"os-orbit", paint:{"line-color":"#00E676", "line-width":1, "line-dasharray":[2, 3], "line-opacity":.7}});
  map.addLayer({id:"os-sat", type:"circle", source:"os-sat", paint:{"circle-radius":["case", ["==", ["get", "iss"], 1], 5, ["==", ["get", "cat"], "military"], 3.4, 2.7], "circle-color":["match", ["get", "cat"], "station", "#00E676", "military", "#FF3D3D", "weather", "#00E5FF", "gnss", "#FFD700", "geo", "#B388FF", "#7CFC9A"], "circle-stroke-color":"#04040A", "circle-stroke-width":.8}});
  map.addLayer({id:"os-sat-f", type:"symbol", source:"os-sat", minzoom:2.2, layout:{"text-field":["get", "flag"], "text-size":10, "text-offset":[0, -1.1], "text-allow-overlap":false}});
  map.addLayer({id:"os-sat-l", type:"symbol", source:"os-sat", filter:["==", ["get", "iss"], 1], layout:{"text-field":["concat", ["get", "flag"], " ", ["get", "name"]], "text-size":10, "text-offset":[0, 1.2], "text-font":["Noto Sans Regular"]}, paint:{"text-color":"#00E676", "text-halo-color":"#04040A", "text-halo-width":1}});
  map.addLayer({id:"os-emg", type:"circle", source:"os-emg", paint:{"circle-radius":12, "circle-color":"rgba(255,215,0,.18)", "circle-stroke-color":"#FFD700", "circle-stroke-width":1.8}});
  map.addLayer({id:"os-ac", type:"symbol", source:"os-ac", layout:{"icon-image":"os-plane", "icon-size":["interpolate", ["linear"], ["zoom"], 3, .5, 9, .9], "icon-rotate":["get", "trk"], "icon-rotation-alignment":"map", "icon-allow-overlap":true, "icon-ignore-placement":true},
    paint:{"icon-color":["case", ["==", ["get", "mil"], 1], "#FF3D3D", ["==", ["get", "emg"], 1], "#FFD700", "#00E5FF"], "icon-opacity":["case", ["==", ["get", "old"], 1], .35, .95]}});
  map.addLayer({id:"os-selp", type:"circle", source:"os-selp", paint:{"circle-radius":13, "circle-color":"transparent", "circle-stroke-color":"#D4AF37", "circle-stroke-width":1.5}});
  if(prefs.on.rain) addRain();
}
async function addRain(){
  const m = S && S.map; if(!m || m.getLayer("os-rain")) return;
  const r = await getFeed("rain"); if(!S || !r.data || !r.data.radar || !r.live){ if(S) toast("Rain radar needs signal"); return }
  const fr = r.data.radar.past.slice(-1)[0]; if(!fr) return;
  m.addSource("os-rain", {type:"raster", tiles:[r.data.host + fr.path + "/256/{z}/{x}/{y}/2/1_1.png"], tileSize:256, maxzoom:7, attribution:"RainViewer"});
  m.addLayer({id:"os-rain", type:"raster", source:"os-rain", paint:{"raster-opacity":.6}}, "os-fire");
}
function pick(f){ const p = f.properties, L = f.layer.id;
  if(L === "os-ac") return [...S.ac, ...S.mil].find(a => a.id === p.id) || null;
  if(L === "os-sigmet-f"){ const s = (S.data.sigmet || []).find(x => x.id === p.id); return s ? {k:"sigmet", ...s, lon:s.coords[0][0], lat:s.coords[0][1]} : null }
  if(L === "os-jam") return (S.jam || []).find(x => x.id === p.id) || null;
  if(L === "os-infra") return INFRA.find(x => x.id === p.id) || null;
  if(L === "os-place") return (S.places || []).find(x => x.id === p.id) || null;
  if(L === "os-out") return (S.outs || []).find(x => x.id === p.id) || null;
  if(L === "os-aq") return (S.aq || []).find(x => x.id === p.id) || null;
  if(L === "os-zone") return ((S.static || {}).zones || []).map(z => ({k:"zone", ...z})).find(x => x.id === p.id) || null;
  if(L === "os-tv") return ((S.static || {}).news || []).map((z, i) => ({k:"tv", id:"tv" + i, ...z}))[p.i] || null;
  if(L === "os-ship") return (S.ships || []).find(a => String(a.id) === String(p.id)) || null;
  if(L === "os-cam") return (S.cams || [])[p.i] || null;
  if(L === "os-sat"){ const s = S.sats.find(x => x.id === p.id); return s ? {k:"sat", id:s.id, s} : null }
  if(L === "os-quake") return (S.data.quakes || []).find(q => q.id === p.id);
  if(L === "os-gdacs") return (S.data.disasters || []).find(q => q.id === p.id);
  if(L === "os-eonet") return (S.data.events || []).find(q => q.id === p.id);
  if(L === "os-fire") return (S.data.fires || []).find(q => q.id === p.id);
  return null }

/* ---------- painting ---------- */
function setSrc(id, f){ const s = S.map && S.map.getSource(id); if(s) s.setData(fc(f)) }
function paintData(){
  if(!S) return; const on = prefs.on;
  paintDayNight();
  setSrc("os-sigmet", on.sigmet ? (S.data.sigmet || []).filter(s => Array.isArray(s.coords) && s.coords.length >= 3).map(s => ({type:"Feature", geometry:{type:"Polygon", coordinates:[[...s.coords, s.coords[0]]]}, properties:{id:s.id, hz:String(s.hazard || "").toUpperCase().slice(0, 4)}})) : []);
  setSrc("os-infra", on.infra ? INFRA.map(x => pt(x, {id:x.id, type:x.type, name:x.name})) : []);
  setSrc("os-quake", on.quake ? (S.data.quakes || []).map(q => pt(q, {id:q.id, mag:Math.max(1, q.mag || 1)})) : []);
  setSrc("os-fire", on.fire ? (S.data.fires || []).map(q => pt(q, {id:q.id, frp:q.frp})) : []);
  setSrc("os-gdacs", on.dis ? (S.data.disasters || []).map(q => pt(q, {id:q.id, level:q.level})) : []);
  setSrc("os-eonet", on.dis ? (S.data.events || []).map(q => pt(q, {id:q.id})) : []);
  const st = S.static || {zones:[], news:[]}, fr = S.data.front, frf = fr && ((fr.map && fr.map.features) || fr.features) || [];
  setSrc("os-zone", on.conf ? st.zones.map(z => pt(z, {id:z.id, sev:z.sev, label:z.label})) : []);
  setSrc("os-front", on.conf ? frf.filter(f => f.geometry && /Polygon/.test(f.geometry.type)).map(f => ({type:"Feature", geometry:f.geometry.type === "MultiPolygon" ? f.geometry : f.geometry, properties:{}})) : []);
  setSrc("os-place", on.news ? (S.places || []).map(p => pt(p, {id:p.id, n:p.items.length})) : []);
  setSrc("os-tv", on.news ? st.news.map((n, i) => pt(n, {i})) : []);
  setSrc("os-out", on.net ? (S.outs || []).map(o => pt(o, {id:o.id})) : []);
  setSrc("os-aq", on.aq ? (S.aq || []).map(a => pt(a, {id:a.id, aqi:Math.round(a.aqi || 0), col:aqCol(a.aqi || 0)})) : []);
  paintRail(); paintStatus();
}
function paintAircraft(tick){
  if(!S) return; const old = Date.now() - S.acAt > 2 * MIN, gone = Date.now() - S.acAt > 10 * MIN;
  const seen = new Set(S.mil.map(a => a.id)), all = [...(gone ? [] : S.ac.filter(a => !seen.has(a.id))), ...S.mil];
  const f = prefs.acFilter || "all", list = f === "mil" ? all.filter(a => a.mil) : f === "emg" ? all.filter(a => /^7[567]00$/.test(a.sq || "")) : all;
  S.acShown = list.length;
  setSrc("os-ac", prefs.on.ac ? list.map(a => pt(a, {id:a.id, trk:a.trk || 0, mil:a.mil, emg:/^7[567]00$/.test(a.sq || "") ? 1 : 0, old:old ? 1 : 0})) : []);
  setSrc("os-emg", prefs.on.ac ? list.filter(a => /^7[567]00$/.test(a.sq || "")).map(a => pt(a, {id:a.id})) : []);
  if(!tick){ buildJam(); setSrc("os-jam", prefs.on.jam ? (S.jam || []).map(j => pt(j, {id:j.id, pct:j.pct})) : []) }
  if(S.sel && S.sel.k === "ac"){ const n = all.find(a => a.id === S.sel.id) || S.sel; if(n !== S.sel) S.sel = Object.assign(S.sel, n);
    setSrc("os-selp", [pt(S.sel, {})]);
    const tr = S.trails && S.trails.get(S.sel.id);
    setSrc("os-trail", tr && tr.length > 1 ? [{type:"Feature", geometry:{type:"LineString", coordinates:[...tr, [S.sel.lon, S.sel.lat]]}, properties:{}}] : []);
    if(S.follow) S.map.easeTo({center:[S.sel.lon, S.sel.lat], duration:tick ? 950 : 600, easing:t => t});
    if(!tick || Date.now() % 5000 < 1000) paintCard() }
  if(tick) return; paintRail(); paintStatus();
}
function counts(){ return {conf:((S.static || {}).zones || []).length, news:(S.places || []).length, net:(S.outs || []).length, aq:(S.aq || []).length, sigmet:(S.data.sigmet || []).length, jam:(S.jam || []).length, infra:INFRA.length, ship:(S.ships || []).length, cam:(S.cams || []).length, ac:S.acShown || 0, sat:S.sats.length, quake:(S.data.quakes || []).length, fire:(S.data.fires || []).length, dis:(S.data.disasters || []).length + (S.data.events || []).length} }
const short = n => n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + "k" : String(n);
function paintRail(){
  if(!S) return; const c = counts();
  S.el.querySelectorAll("[data-os-l]").forEach(b => { const k = b.dataset.osL, on = !!prefs.on[k]; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on));
    const em = b.querySelector("em"); if(c[k] != null && on){ em.hidden = false; em.textContent = short(c[k]) } else em.hidden = true });
  const bar = S.el.querySelector(".os-acbar"); if(bar){ bar.hidden = !prefs.on.ac; bar.querySelectorAll("[data-os-f]").forEach(b => b.classList.toggle("on", b.dataset.osF === (prefs.acFilter || "all"))) }
  const sbar = S.el.querySelector(".os-satbar"); if(sbar){ sbar.hidden = !prefs.on.sat; sbar.querySelectorAll("[data-os-sg]").forEach(b => b.classList.toggle("on", (prefs.satGroups || ["vis"]).includes(b.dataset.osSg))) }
}
function paintPills(){ S.el.querySelectorAll("[data-os-p]").forEach(b => b.classList.toggle("on", b.dataset.osP === prefs.proj)); S.el.querySelectorAll("[data-os-v]").forEach(b => b.classList.toggle("on", b.dataset.osV === prefs.look)) }
function kpNow(){ const k = S.data.kp; if(!Array.isArray(k) || !k.length) return null; const l = k[k.length - 1]; return l.kp_index != null ? l.kp_index : l.estimated_kp }
function paintStatus(){
  if(!S) return; const off = navigator.onLine === false, live = Object.values(S.live || {}).filter(Boolean).length, c = counts();
  const lv = S.el.querySelector("[data-os-live]"); lv.textContent = off ? "OFFLINE" : "LIVE " + live; lv.className = off ? "os-off" : "";
  S.el.querySelector("[data-os-n]").textContent = (c.ac + c.sat).toLocaleString("en-US");
  const kp = kpNow(); S.el.querySelector("[data-os-kp]").textContent = kp == null ? "Kp ?" : "Kp" + Math.round(kp);
}
function tickClock(){ if(S) S.el.querySelector("[data-os-z]").textContent = zulu(Date.now()) }
function feedItems(){
  const it = [];
  for(const q of S.data.quakes || []) it.push({t:q.t, tag:"QUAKE", c:"#FF9500", txt:`M${(q.mag || 0).toFixed(1)} ${q.place || ""}`, o:q});
  for(const g of S.data.disasters || []) it.push({t:g.t, tag:"GDACS", c:g.level === "Red" ? "#FF3D3D" : g.level === "Orange" ? "#FF9500" : "#00E676", txt:g.title, o:g});
  for(const e of S.data.events || []) it.push({t:e.t, tag:"EONET", c:"#E040FB", txt:e.title, o:e});
  for(const s of (S.data.sigmet || []).slice(0, 12)) it.push({t:s.from || S.at.sigmet, tag:"SIGMET", c:"#FF9500", txt:`${s.fir} ${s.hazard} ${s.qual || ""}`.trim(), o:{k:"sigmet", ...s, lon:s.coords[0][0], lat:s.coords[0][1]}});
  for(const j of S.jam || []) it.push({t:S.acAt || Date.now(), tag:"GNSS", c:"#FF3D3D", txt:`GPS degradation ${j.pct}% (${j.bad}/${j.total}) near ${ll(j.lat, j.lon)}`, o:j});
  for(const a of S.data.alerts || []) it.push({t:Date.parse(a.issue_datetime + "Z") || 0, tag:"SPACE", c:"#B388FF", txt:String(a.message || "").split("\n").find(l => /^(ALERT|WARNING|WATCH|SUMMARY)/.test(l)) || "Space weather notice"});
  for(const p of S.places || []) for(const i of p.items.slice(0, 6)) it.push({t:i.t, tag:"NEWS", c:"#FF4081", txt:`${p.name}: ${i.title}`, o:p});
  for(const o of S.outs || []) it.push({t:o.start, tag:"NET", c:"#FFD700", txt:`Internet outage, ${o.name}`, o});
  for(const a of [...S.ac, ...S.mil]) if(/^7[567]00$/.test(a.sq || "")) it.push({t:S.acAt, tag:"SQK " + a.sq, c:"#FFD700", txt:`${a.cs || a.hex} squawking ${a.sq}`, o:a});
  return it.filter(i => i.t).sort((a, b) => b.t - a.t);
}
function paintTicker(){
  if(!S) return; const it = feedItems().slice(0, 24), kp = kpNow();
  const html = it.map(i => `<span><b style="color:${i.c}">${esc(i.tag)}</b> ${esc(i.txt)}</span>`).join("") + (kp != null ? `<span><b style="color:#00E676">Kp ${Math.round(kp)}</b> geomagnetic</span>` : "");
  const box = S.el.querySelector(".os-tickin"); box.innerHTML = html ? html + html : `<span>No saved data yet. Open with signal once.</span>`; box.classList.toggle("run", !!html && !RM());
}

/* ---------- selection card ---------- */
function arcBetween(a, b){
  const r = Math.PI / 180, d2r = Math.PI / 180, lat1 = a[1] * d2r, lon1 = a[0] * d2r, lat2 = b[1] * d2r, lon2 = b[0] * d2r;
  const d = 2 * Math.asin(Math.sqrt(Math.sin((lat2 - lat1) / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin((lon2 - lon1) / 2) ** 2));
  if(!d || !isFinite(d)) return [a, b];
  const pts = []; for(let i = 0; i <= 24; i++){ const f = i / 24, A = Math.sin((1 - f) * d) / Math.sin(d), B = Math.sin(f * d) / Math.sin(d);
    const x = A * Math.cos(lat1) * Math.cos(lon1) + B * Math.cos(lat2) * Math.cos(lon2), y = A * Math.cos(lat1) * Math.sin(lon1) + B * Math.cos(lat2) * Math.sin(lon2), z = A * Math.sin(lat1) + B * Math.sin(lat2);
    pts.push([Math.atan2(y, x) / r, Math.atan2(z, Math.hypot(x, y)) / r]) }
  return pts;
}
function select(o){
  S.sel = o; S.follow = false;
  setSrc("os-selp", o && o.lon != null ? [pt(o, {})] : o && o.k === "sat" && o.s.p ? [pt(o.s.p, {})] : []);
  setSrc("os-orbit", o && o.k === "sat" ? [orbitOf(o.s)] : []);
  const fp = o && o.k === "sat" && o.s.p ? footprintGeo(o.s.p.lat, o.s.p.lon, o.s.p.alt) : null;
  setSrc("os-foot", fp ? [fp] : []);
  setSrc("os-route", o && o.k === "ac" && o.arc ? [{type:"Feature", geometry:{type:"LineString", coordinates:o.arc}, properties:{}}] : []);
  const tr = o && o.k === "ac" && S.trails && S.trails.get(o.id);
  setSrc("os-trail", tr && tr.length > 1 ? [{type:"Feature", geometry:{type:"LineString", coordinates:[...tr, [o.lon, o.lat]]}, properties:{}}] : []);
  if(o && o.k === "ac") lookupAc(o);
  paintCard();
}
async function lookupAc(a){
  if(navigator.onLine === false) return;
  const get = async u => { try{ const r = await fetch(RELAY + u); return r.ok ? r.json() : null }catch(e){ return null } };
  const [ac, rt] = await Promise.all([a.hex ? get("/aircraft?hex=" + a.hex) : null, a.cs ? get("/route?callsign=" + encodeURIComponent(a.cs)) : null]);
  if(!S || !S.sel || S.sel.id !== a.id) return;
  const A = ac && ac.response && ac.response.aircraft, R = rt && rt.response && rt.response.flightroute;
  if(A){ a.type = a.type || A.icao_type; a.reg = a.reg || A.registration; a.owner = A.registered_owner }
  if(R){ a.from = (R.origin || {}).iata_code || (R.origin || {}).icao_code; a.to = (R.destination || {}).iata_code || (R.destination || {}).icao_code;
    if(R.origin && R.destination && R.origin.latitude != null && R.destination.latitude != null){
      a.arc = arcBetween([R.origin.longitude, R.origin.latitude], [R.destination.longitude, R.destination.latitude]);
      setSrc("os-route", [{type:"Feature", geometry:{type:"LineString", coordinates:a.arc}, properties:{}}]);
    } }
  paintCard();
}
const ll = (lat, lon) => `${Math.abs(lat).toFixed(1)}${lat >= 0 ? "N" : "S"} ${Math.abs(lon).toFixed(1)}${lon >= 0 ? "E" : "W"}`;
function paintCard(){
  const c = S.el.querySelector(".os-card"), o = S.sel; if(!o){ c.hidden = true; return }
  let head = "", title = "", sub = "", ico = "ac", grid = [], acts = "", link = "";
  if(o.k === "ac"){ head = `ADS-B · ${String(o.hex || "").toUpperCase()} · ${ll(o.lat, o.lon)}`; title = o.cs || String(o.hex).toUpperCase();
    sub = [o.type, o.reg, o.mil ? "MILITARY" : "CIVIL", o.jam ? "GNSS DEGRADED" : "", S.acSrc && !o.mil ? "VIA " + S.acSrc.toUpperCase() : ""].filter(Boolean).join(" · ");
    grid = [["ALT", o.alt == null ? "—" : o.alt >= 10000 ? "FL" + Math.round(o.alt / 100) : Math.round(o.alt) + "ft"], ["GS", o.gs == null ? "—" : Math.round(o.gs) + "kt"], ["HDG", String(Math.round(o.trk || 0)).padStart(3, "0") + "°"], ["SQK", o.sq || "—"]];
    acts = `<button data-os="follow"${S.follow ? ' class="on"' : ""}>${S.follow ? "TRACKING" : "TRACK"}</button><span>${o.owner ? esc(o.owner) : Date.now() - S.acAt > 2 * MIN ? "SEEN " + ago(S.acAt) + " AGO" : "LIVE"}</span>` }
  else if(o.k === "sat"){ const p = o.s.p || {}, fp = p.alt ? Math.round(Math.acos(6371 / (6371 + p.alt)) * 6371) : 0; ico = "sat"; head = `NORAD ${o.s.id} · ${String(o.s.cat || "SAT").toUpperCase()}${o.s.ctry ? " · " + o.s.ctry : ""} · ${p.lat != null ? ll(p.lat, p.lon) : ""}`; title = `${o.s.flag || ""} ${o.s.name}`.trim(); sub = `ORBIT FROM SAVED DATA${fp ? " · HORIZON " + fp + " KM" : ""}`;
    grid = [["ALT", p.alt ? Math.round(p.alt) + "km" : "—"], ["VEL", p.v ? p.v.toFixed(1) + "km/s" : "—"], ["LAT", p.lat != null ? p.lat.toFixed(1) : "—"], ["LON", p.lon != null ? p.lon.toFixed(1) : "—"]];
    acts = `<span>DASHED: 95 MIN ORBIT &amp; FOOTPRINT</span>` }
  else if(o.k === "sigmet"){ ico = "sigmet"; head = `SIGMET · ${o.fir} · ${ll(o.lat, o.lon)}`; title = `${o.hazard || "HAZARD"}${o.qual ? " · " + o.qual : ""}`; sub = "AviationWeather.gov";
    const fl = v => v == null ? "SFC" : v === 0 ? "SFC" : "FL" + Math.round(v / 100);
    grid = [["BASE", fl(o.base)], ["TOP", o.top ? "FL" + Math.round(o.top / 100) : "—"], ["MOV", o.dir ? `${o.dir} ${o.spd || ""}kt` : "—"], ["UNTIL", o.to ? zulu(o.to).slice(0, 5) + "Z" : "—"]];
    S.camHtml = o.raw ? `<pre class="os-pre">${esc(o.raw)}</pre>` : "" }
  else if(o.k === "jam"){ ico = "jam"; head = `GNSS INTERFERENCE · ${ll(o.lat, o.lon)}`; title = `${o.pct}% DEGRADED (${o.bad}/${o.total} AC)`; sub = "Inferred from ADS-B NACp / NIC";
    grid = [["BAD", o.bad], ["TOTAL", o.total], ["PCT", o.pct + "%"], ["GRID", `${o.lat}°, ${o.lon}°`]];
    acts = `<span>${o.samples && o.samples.length ? "SAMPLES: " + esc(o.samples.join(", ")) : ""}</span>` }
  else if(o.k === "infra"){ ico = "infra"; head = `STRATEGIC · ${o.type} · ${ll(o.lat, o.lon)}`; title = o.name; sub = "Curated offline reference";
    S.camHtml = `<p class="os-txt">${esc(o.note)}</p>` }
  else if(o.k === "ship"){ ico = "ship"; head = `AIS · MMSI ${o.id} · ${ll(o.lat, o.lon)}`; title = o.name || "MMSI " + o.id; sub = [SHIPT[shipCls(o.type)], o.call].filter(Boolean).join(" · ");
    grid = [["SOG", o.sog != null ? o.sog.toFixed(1) + "kt" : "—"], ["COG", o.cog != null ? Math.round(o.cog) + "°" : "—"], ["DEST", o.dest || "—"], ["SEEN", ago(Date.parse(o.t) || S.shipAt)]] }
  else if(o.k === "zone"){ ico = "conf"; head = `CONFLICT · ${String(o.sev).toUpperCase()} · ${ll(o.lat, o.lon)}`; title = o.label; sub = "Editorial rating (OSIRIS list)";
    const rel = (S.places || []).filter(p => (o.label + " " + o.desc).toUpperCase().includes(p.name.toUpperCase())).flatMap(p => p.items).slice(0, 6);
    S.camHtml = `<p class="os-txt">${esc(o.desc)}</p>` + rel.map(i => `<a class="os-hl" href="${esc(i.link)}" target="_blank" rel="noopener">${esc(i.title)} <i>${esc(i.src)} · ${ago(i.t)}</i></a>`).join("") }
  else if(o.k === "place"){ ico = "news"; head = `NEWS · ${o.items.length} HEADLINES · ${ll(o.lat, o.lon)}`; title = o.name.toUpperCase(); sub = "Pinned by the place named in the headline";
    S.camHtml = o.items.slice(0, 20).map(i => `<a class="os-hl" href="${esc(i.link)}" target="_blank" rel="noopener">${esc(i.title)} <i>${esc(i.src)} · ${ago(i.t)}</i></a>`).join("") }
  else if(o.k === "tv"){ ico = "news"; head = `LIVE TV · ${ll(o.lat, o.lon)}`; title = o.name; sub = [o.city, o.ctry].filter(Boolean).join(", "); link = o.url;
    const ch = (o.url.match(/channel[=\/]([A-Za-z0-9_-]+)/) || [])[1];
    S.camHtml = navigator.onLine === false ? `<p class="os-empty">Live TV needs signal</p>` : o.embed && ch ? `<iframe class="os-vid" src="https://www.youtube.com/embed/live_stream?channel=${esc(ch)}&mute=1&autoplay=1&playsinline=1" allow="autoplay; encrypted-media" allowfullscreen></iframe>` : `<p class="os-empty">This channel only plays on YouTube. Tap SOURCE.</p>` }
  else if(o.k === "outage"){ ico = "net"; head = `IODA · INTERNET OUTAGE`; title = o.name; sub = "Detected by " + (o.src || "IODA"); grid = [["START", o.start ? zulu(o.start).slice(0, 5) + "Z" : "—"], ["AGO", ago(o.start)], ["LENGTH", o.dur ? Math.round(o.dur / 60) + "min" : "ongoing"], ["SCORE", o.score ? Math.round(o.score).toLocaleString() : "—"]]; acts = `<button data-os-piv="sdn|${esc(o.name)}">SANCTIONS CHECK</button><span>IODA</span>` }
  else if(o.k === "aq"){ ico = "aq"; head = `AIR QUALITY · OPEN-METEO · ${ll(o.lat, o.lon)}`; title = o.name.toUpperCase(); sub = o.aqi <= 50 ? "Good" : o.aqi <= 100 ? "Moderate" : o.aqi <= 150 ? "Unhealthy for sensitive groups" : o.aqi <= 200 ? "Unhealthy" : "Very unhealthy";
    grid = [["US AQI", Math.round(o.aqi)], ["PM2.5", o.pm != null ? o.pm.toFixed(0) + "µg" : "—"], ["AT", zulu(o.t).slice(0, 5) + "Z"], ["AGO", ago(o.t)]] }
  else if(o.k === "cam"){ ico = "cam"; head = `${o.src || "PUBLIC CAMERA"} · ${ll(o.lat, o.lon)}`; title = o.name; sub = [o.city, o.ctry].filter(Boolean).join(", "); link = o.ext;
    const off = navigator.onLine === false;
    S.camHtml = off ? `<p class="os-empty">Camera pictures need signal</p>` : o.stream && (o.st === "hls" || o.st === "mp4") ? `<video class="os-vid" src="${esc(o.stream)}" playsinline muted autoplay controls></video>`
      : o.stream && o.st === "iframe" ? `<iframe class="os-vid" src="${esc(o.stream)}" allow="autoplay" loading="lazy"></iframe>` : o.img ? `<img class="os-vid" src="${esc(camImg(o.img))}&t=${Date.now()}" alt="" onerror="this.outerHTML='<p class=os-empty>Picture unavailable right now. Tap SOURCE to open the camera on its site.</p>'">` : `<p class="os-empty">This camera opens on its own site</p>` }
  else if(o.k === "quake"){ ico = "quake"; head = `USGS · ${ll(o.lat, o.lon)}`; title = "M" + (o.mag || 0).toFixed(1) + " EARTHQUAKE"; sub = o.place || ""; grid = [["DEPTH", Math.round(o.dep || 0) + "km"], ["TIME", zulu(o.t).slice(0, 5) + "Z"], ["AGO", ago(o.t)], ["MAG", (o.mag || 0).toFixed(1)]]; link = o.url }
  else if(o.k === "fire"){ ico = "fire"; head = `NASA FIRMS · ${ll(o.lat, o.lon)}`; title = "ACTIVE FIRE"; sub = "Satellite hotspot"; grid = [["FRP", Math.round(o.frp) + "MW"], ["CONF", esc(o.conf || "—")], ["SEEN", o.t ? zulu(o.t).slice(0, 5) + "Z" : "—"], ["AGO", ago(o.t)]] }
  else if(o.k === "gdacs"){ ico = "dis"; head = `GDACS · ${o.level || ""} ALERT`; title = o.title; sub = o.country || ""; grid = [["TYPE", o.type || "—"], ["LEVEL", o.level || "—"], ["FROM", o.t ? new Date(o.t).toISOString().slice(5, 10) : "—"], ["AGO", ago(o.t)]]; link = o.url }
  else if(o.k === "eonet"){ ico = "dis"; head = `NASA EONET · ${ll(o.lat, o.lon)}`; title = o.title; sub = o.cat; grid = [["CAT", o.cat], ["SEEN", o.t ? new Date(o.t).toISOString().slice(5, 10) : "—"], ["AGO", ago(o.t)], ["", ""]]; link = o.url }
  const route = o.k === "ac" && (o.from || o.to) ? `<div class="os-route"><span>${esc(o.from || "?")}</span><div class="os-ln"></div><span>${esc(o.to || "?")}</span></div>` : "";
  c.innerHTML = `<div class="os-ch"><span>${esc(head)}</span><span>${zulu(Date.now()).slice(0, 5)}Z · ${navigator.onLine === false ? "OFFLINE" : "LIVE"}</span></div>
    <div class="os-ct"><div class="os-ic">${svg(ico)}</div><div><b>${esc(title)}</b><small>${esc(sub)}</small></div><button class="os-cx" data-os="unsel" aria-label="Close card">${svg("x")}</button></div>${route}
    ${/^(cam|zone|place|tv|sigmet|infra)$/.test(o.k) ? S.camHtml : ""}<div class="os-grid"${grid.length ? "" : " hidden"}>${grid.map(([a, b]) => `<div><small>${esc(a)}</small><b>${esc(b)}</b></div>`).join("")}</div>
    <div class="os-acts">${acts}${link ? `<a href="${esc(link)}" target="_blank" rel="noopener">SOURCE</a>` : ""}</div>`;
  c.hidden = false; c.querySelectorAll(".os-grid:not([hidden])").forEach(g => { if(!g.textContent.trim()) g.hidden = true });
}

/* ---------- panels: feed, search, recon, alerts ---------- */
function panel(html){ const p = S.el.querySelector(".os-panel"); p.classList.remove("os-low"); if(html == null){ p.hidden = true; return } p.innerHTML = `<div class="os-ph"><b></b><button data-os="pclose" aria-label="Close">${svg("x")}</button></div>` + html; p.hidden = false }
function showFeed(){
  const it = feedItems().slice(0, 150), age = Math.max(...["quakes", "disasters", "events"].map(k => S.at[k] || 0));
  panel(`<div class="os-pt">LIVE FEED · UPDATED ${ago(age).toUpperCase()}${navigator.onLine === false ? " · OFFLINE" : ""}</div>` + (it.length ? it.map((i, n) => `<button class="os-row" data-os-i="${n}"><b style="color:${i.c}">${esc(i.tag)}</b><span>${esc(i.txt)}</span><i>${ago(i.t)}</i></button>`).join("") : `<p class="os-empty">Nothing saved yet. Open OSINT once with signal.</p>`));
  S.feed = it;
}
function showSearch(){
  panel(`<div class="os-pt">SEARCH CALLSIGN, REG, HEX, SATELLITE, BASE OR PLACE</div><input class="os-in" type="search" placeholder="AIC101, VT-BWA, ISS, Hormuz" autocomplete="off" autocapitalize="characters"><div class="os-res"></div>`);
  const i = S.el.querySelector(".os-in"); i.focus();
  i.addEventListener("input", () => { const q = i.value.trim().toUpperCase(), res = S.el.querySelector(".os-res"); if(q.length < 2){ res.innerHTML = ""; return }
    const hits = [];
    for(const a of [...S.ac, ...S.mil]) if((a.cs || "").toUpperCase().includes(q) || (a.reg || "").toUpperCase().includes(q) || (a.hex || "").toUpperCase() === q) hits.push({o:a, tag:"AIR", txt:`${a.cs || a.hex} ${a.type || ""}`});
    for(const s of S.sats) if(s.name.toUpperCase().includes(q) || (s.ctry || "").includes(q)) hits.push({o:{k:"sat", id:s.id, s}, tag:"SAT", txt:`${s.flag || ""} ${s.name}`.trim()});
    for(const f of INFRA) if(f.name.toUpperCase().includes(q) || f.type.includes(q)) hits.push({o:f, tag:f.type.slice(0, 5), txt:f.name});
    for(const s of S.data.sigmet || []) if((s.fir || "").toUpperCase().includes(q) || (s.hazard || "").toUpperCase().includes(q)) hits.push({o:{k:"sigmet", ...s, lon:s.coords[0][0], lat:s.coords[0][1]}, tag:"SIGMT", txt:`${s.fir} ${s.hazard}`});
    for(const q2 of S.data.quakes || []) if((q2.place || "").toUpperCase().includes(q)) hits.push({o:q2, tag:"QUAKE", txt:`M${(q2.mag || 0).toFixed(1)} ${q2.place}`});
    for(const e of [...(S.data.disasters || []), ...(S.data.events || [])]) if((e.title || "").toUpperCase().includes(q) || (e.country || "").toUpperCase().includes(q)) hits.push({o:e, tag:e.k === "gdacs" ? "GDACS" : "EONET", txt:e.title});
    S.hits = hits.slice(0, 40); res.innerHTML = S.hits.length ? S.hits.map((h, n) => `<button class="os-row" data-os-h="${n}"><b>${h.tag}</b><span>${esc(h.txt)}</span></button>`).join("") : `<p class="os-empty">No match in what is loaded</p>` });
}
async function showCyber(){
  panel(`<div class="os-pt">CYBER &amp; INFRASTRUCTURE THREATS</div><p class="os-empty">Loading threat feeds…</p>`);
  const r = await getFeed("cyber"), d = r.data; if(!S) return;
  if(!d){ panel(`<div class="os-pt">CYBER &amp; INFRASTRUCTURE THREATS</div><p class="os-empty">Unavailable${navigator.onLine === false ? " offline until loaded once" : ""}.</p>`); return }
  const rw = (d.ransom || []).slice(0, 15).map(x => `<div class="os-row"><b style="color:#FF3D3D">${esc(x.group || "RW")}</b><span>${esc(x.victim)}${x.ctry ? " (" + esc(x.ctry) + ")" : ""}${x.sector ? " · " + esc(x.sector) : ""}</span><i>${x.at ? ago(Date.parse(x.at)) : ""}</i></div>`).join("");
  const kv = (d.kev || []).slice(0, 12).map(x => `<button class="os-row" data-os-piv="cve|${esc(x.id)}"><b style="color:#FF9500">${esc(x.id)}</b><span>${esc(x.vendor)} ${esc(x.product)} — ${esc(x.name)}</span><i>${esc(x.added)}</i></button>`).join("");
  const fd = (d.feodo || []).slice(0, 10).map(x => `<button class="os-row" data-os-piv="ip|${esc(x.ip)}"><b style="color:#FFD700">C2</b><span>${esc(x.ip)}:${esc(x.port)} · ${esc(x.mw)} (${esc(x.ctry || "?")})</span><i>${esc(x.st)}</i></button>`).join("");
  panel(`<div class="os-pt">CYBER &amp; THREATS · UPDATED ${ago(r.at).toUpperCase()}</div>
    <div class="os-kv"><span>FEODO C2 <b>${d.feodoCount || 0}</b></span><span>RANSOM <b>${(d.ransom || []).length}</b></span><span>KEV <b>${(d.kev || []).length}</b></span></div>
    <div class="os-sec">RECENT RANSOMWARE VICTIMS (RANSOMWARE.LIVE)</div>${rw || '<p class="os-empty">None</p>'}
    <div class="os-sec">NEWEST CISA EXPLOITED VULNS (KEV)</div>${kv || '<p class="os-empty">None</p>'}
    <div class="os-sec">ACTIVE BOTNET C2 (ABUSE.CH FEODO)</div>${fd || '<p class="os-empty">None</p>'}`);
}
function showLegend(){
  const L = [["#00E5FF","Civil aircraft"],["#FF3D3D","Military aircraft"],["#FFD700","Emergency squawk (75/76/7700)"],["#00E676","Satellites & ISS"],
    ["#FF3D3D","SIGMET Convective / TS"],["#E040FB","SIGMET Volcanic Ash"],["#FF9500","SIGMET Turbulence / Quake"],["#FF3D3D","GNSS / GPS jamming cell"],
    ["#FF7A2F","Active fire (NASA FIRMS)"],["#FF4081","News cluster"],["#448AFF","Strategic air/naval base"],["#FFD700","Nuclear / IODA outage"]];
  panel(`<div class="os-pt">TACTICAL MAP LEGEND</div><div class="os-leg">${L.map(([c, t]) => `<div><span class="os-dot" style="color:${c};background:${c}33"></span><span>${esc(t)}</span></div>`).join("")}</div>
    <div class="os-sec">AIRCRAFT FILTER BAR</div><p class="os-empty">Use ALL / MIL / EMG at top-left to isolate military or emergency squawk traffic. Tap any aircraft to view its live breadcrumb trail.</p>`);
}
function showAlerts(){
  const a = (S.data.alerts || []).slice(0, 12), f = S.data.flares, kp = kpNow(), fl = Array.isArray(f) && f.length ? f[f.length - 1] : null;
  panel(`<div class="os-pt">SPACE WEATHER · NOAA SWPC · ${ago(S.at.alerts).toUpperCase()}</div><div class="os-kv"><span>Kp <b>${kp == null ? "?" : kp.toFixed(1)}</b></span><span>LAST FLARE <b>${fl ? esc(fl.max_class || fl.current_class || "?") : "?"}</b></span></div>` +
    (a.length ? a.map(x => `<div class="os-msg"><i>${esc(String(x.issue_datetime || "").slice(0, 16))}Z</i><pre>${esc(String(x.message || "").split("\n").slice(0, 8).join("\n"))}</pre></div>`).join("") : `<p class="os-empty">No alerts saved</p>`));
}
function goTo(o){ if(!o) return; panel(null); const p = o.k === "sat" ? o.s.p : o; if(p && p.lon != null) S.map.flyTo({center:[p.lon, p.lat], zoom:Math.max(S.map.getZoom(), 5), duration:RM() ? 0 : 1400}); select(o) }

/* ---------- recon: passive lookups through my relay; offline they wait and run when signal returns ---------- */
const TOOLS = [["dns", "DNS", "example.com"], ["whois", "WHOIS", "example.com or 8.8.8.8"], ["ssl", "SSL", "example.com"], ["ip", "IP", "8.8.8.8"], ["cve", "CVE", "CVE-2024-3400 or keyword"],
  ["wx", "METAR/TAF", "VABB VIDP VOBL"], ["threat", "THREATS", "IP to check"], ["sdn", "SANCTIONS", "person, company, vessel"], ["wallet", "WALLET", "BTC or ETH address"]];
const QKEY = "pt.osint.queue", RKEY = "pt.osint.done";
const lsGet = (k, d) => { try{ return JSON.parse(localStorage.getItem(k) || "null") || d }catch(e){ return d } };
const lsSet = (k, v) => { try{ localStorage.setItem(k, JSON.stringify(v)) }catch(e){} };
let rtool = "dns";
function showRecon(){
  const done = lsGet(RKEY, []), qd = lsGet(QKEY, []);
  panel(`<div class="os-pt">RECON TOOLKIT · PASSIVE LOOKUPS</div><div class="os-tools">${TOOLS.map(([k, l]) => `<button data-os-t="${k}"${k === rtool ? ' class="on"' : ""}>${l}</button>`).join("")}</div>
    <div class="os-rq"><input class="os-in" placeholder="${esc(TOOLS.find(t => t[0] === rtool)[2])}" autocomplete="off" autocapitalize="off" spellcheck="false"><button data-os="rgo">RUN</button></div><div class="os-out"></div>` +
    (qd.length ? `<div class="os-pt">WAITING FOR SIGNAL</div>${qd.map(x => `<div class="os-row"><b>${esc(x.t.toUpperCase())}</b><span>${esc(x.v)}</span></div>`).join("")}` : "") +
    (done.length ? `<div class="os-pt">RAN WHEN SIGNAL CAME BACK</div>${done.slice(0, 6).map(x => `<div class="os-msg"><i>${esc(x.t.toUpperCase())} ${esc(x.v)}</i><pre>${esc(x.out)}</pre></div>`).join("")}` : ""));
  S.el.querySelector(".os-rq input").addEventListener("keydown", e => { if(e.key === "Enter") runRecon() });
}
async function runRecon(){
  const i = S.el.querySelector(".os-rq input"), v = i.value.trim(), out = S.el.querySelector(".os-out"); if(!v) return;
  const local = rtool === "sdn" || rtool === "threat";   // these search lists kept on the phone, so they work offline once downloaded
  if(navigator.onLine === false && !local){ const q = lsGet(QKEY, []); q.push({t:rtool, v}); lsSet(QKEY, q); out.innerHTML = `<p class="os-empty">Offline: saved. It runs by itself when signal returns.</p>`; return }
  out.innerHTML = `<p class="os-empty">Looking up…</p>`;
  const txt = await recon(rtool, v); if(S) out.innerHTML = `<pre class="os-pre">${esc(txt)}</pre>`;
}
async function rj(u){ const r = await fetch(RELAY + u); if(!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "HTTP " + r.status); return r.json() }
async function recon(t, v){
  try{
    if(t === "dns"){ const lines = []; for(const ty of ["A", "AAAA", "MX", "NS", "TXT", "CNAME"]){ const j = await rj(`/dns?name=${encodeURIComponent(v)}&type=${ty}`); for(const a of j.Answer || []) lines.push(`${ty.padEnd(6)}${a.data}`) } return lines.join("\n") || "No records" }
    if(t === "whois"){ const j = await rj(`/rdap?q=${encodeURIComponent(v)}`), ev = (j.events || []).map(e => `${e.eventAction}: ${String(e.eventDate).slice(0, 10)}`), ent = (j.entities || []).map(e => `${(e.roles || []).join("/")}: ${((e.vcardArray || [])[1] || []).find(x => x[0] === "fn")?.[3] || e.handle || ""}`);
      return [j.ldhName || j.name || j.handle, j.startAddress ? `${j.startAddress} - ${j.endAddress}` : "", j.country ? "Country: " + j.country : "", ...(j.status || []).map(s => "Status: " + s), ...ev, ...ent, ...(j.nameservers || []).map(n => "NS: " + n.ldhName)].filter(Boolean).join("\n") }
    if(t === "ssl"){ const j = await rj(`/certs?d=${encodeURIComponent(v)}`), seen = new Set();
      return j.slice(0, 40).filter(c => !seen.has(c.serial_number) && seen.add(c.serial_number)).map(c => `${String(c.not_before).slice(0, 10)} to ${String(c.not_after).slice(0, 10)}  ${c.common_name}\n  issuer: ${String(c.issuer_name).replace(/.*O=([^,]+).*/, "$1")}`).join("\n") || "No certificates found" }
    if(t === "ip"){ const j = await rj(`/ip?ip=${encodeURIComponent(v)}`), g = j.geo || {}, p = j.ports || {};
      return [`${g.ip || v}  ${[g.city, g.region, g.country].filter(Boolean).join(", ")}`, g.connection ? `ASN ${g.connection.asn} ${g.connection.org || g.connection.isp || ""}` : "", p.ports ? "Ports seen open: " + p.ports.join(", ") : "No open ports on record",
        p.hostnames && p.hostnames.length ? "Hostnames: " + p.hostnames.join(", ") : "", p.vulns && p.vulns.length ? "Known vulns: " + p.vulns.slice(0, 12).join(", ") : "", p.tags && p.tags.length ? "Tags: " + p.tags.join(", ") : ""].filter(Boolean).join("\n") }
    if(t === "cve"){ const id = /^cve-/i.test(v); const j = await rj(id ? `/cve?id=${encodeURIComponent(v)}` : `/cve?q=${encodeURIComponent(v)}`);
      const kev = (await getFeed("kev")).data, kv = new Set(((kev || {}).vulnerabilities || []).map(x => x.cveID));
      return (j.vulnerabilities || []).slice(0, 15).map(({cve:c}) => { const m = (c.metrics || {}), s = (m.cvssMetricV31 || m.cvssMetricV30 || m.cvssMetricV2 || [])[0];
        return `${c.id}${kv.has(c.id) ? "  [EXPLOITED: CISA KEV]" : ""}${s ? "  CVSS " + s.cvssData.baseScore : ""}\n  ${((c.descriptions || [])[0] || {}).value || ""}`.slice(0, 400) }).join("\n\n") || "Nothing found" }
    if(t === "wx"){ const j = await rj(`/wx?ids=${encodeURIComponent(v)}`);
      return [j.metar ? "METAR:\n" + j.metar : "No METAR", j.taf ? "\nTAF:\n" + j.taf : ""].filter(Boolean).join("\n") }
    if(t === "threat"){ const r = await getFeed("feodo"); if(!r.data) return "Threat list not downloaded yet (needs signal once)"; const hit = r.data.filter(x => x.ip_address === v);
      return hit.length ? hit.map(x => `LISTED: ${x.ip_address}:${x.port} ${x.malware} (${x.status}), first seen ${x.first_seen}, ${x.country || ""}`).join("\n") : `${v} is not on the Feodo botnet list (${r.data.length} entries, updated ${ago(r.at)} ago)` }
    if(t === "sdn"){ const r = await getFeed("sdn"); if(!r.data) return "Sanctions list not downloaded yet (needs signal once, about a few MB)"; const q = v.toLowerCase(), L = r.data.split("\n"), out = [];
      for(let i = 1; i < L.length && out.length < 25; i++) if(L[i].toLowerCase().includes(q)){ const c = csvRow(L[i]); out.push(`${c[2]}  (${c[1]})${c[5] ? "  " + c[5] : ""}\n  ${String(c[8] || "").slice(0, 160)}`) }
      return (out.length ? out.join("\n") : "No match on the US OFAC SDN list") + `\nList from OpenSanctions, updated ${ago(r.at)} ago` }
    if(t === "wallet"){ const j = await rj(`/wallet?a=${encodeURIComponent(v)}`);
      if(j.chain_stats){ const c = j.chain_stats, m = j.mempool_stats || {}; return `BTC ${j.address}\nBalance: ${((c.funded_txo_sum - c.spent_txo_sum) / 1e8).toFixed(8)} BTC\nTransactions: ${c.tx_count}${m.tx_count ? " (+" + m.tx_count + " pending)" : ""}\nReceived: ${(c.funded_txo_sum / 1e8).toFixed(8)} BTC` }
      return `ETH ${j.hash}\nBalance: ${(Number(j.coin_balance || 0) / 1e18).toFixed(6)} ETH\n${j.is_contract ? "Contract" : "Wallet"}${j.name ? "  " + j.name : ""}${j.ens_domain_name ? "\nENS: " + j.ens_domain_name : ""}` }
  }catch(e){ return "Lookup failed: " + (e.message || e) }
  return "";
}
function csvRow(l){ const out = []; let cur = "", q = false; for(let i = 0; i < l.length; i++){ const ch = l[i]; if(q){ if(ch === '"'){ if(l[i + 1] === '"'){ cur += '"'; i++ } else q = false } else cur += ch } else if(ch === '"') q = true; else if(ch === ","){ out.push(cur); cur = "" } else cur += ch } out.push(cur); return out }
export async function runQueue(){
  const q = lsGet(QKEY, []); if(!q.length || navigator.onLine === false) return; lsSet(QKEY, []);
  const done = lsGet(RKEY, []); for(const x of q) done.unshift({...x, out:await recon(x.t, x.v), at:Date.now()}); lsSet(RKEY, done.slice(0, 20));
}

/* ---------- markets (figures only) ---------- */
async function showMarkets(){
  const r = await getFeed("markets"), rows = Array.isArray(r.data) ? r.data : [];
  panel(`<div class="os-pt">MARKETS · ${r.at ? "UPDATED " + ago(r.at).toUpperCase() : "NOT LOADED"}${navigator.onLine === false ? " · OFFLINE" : ""}</div>` + (rows.length ? `<div class="os-mk">${rows.map(m => `<div><span>${esc(m.n)}</span><b>${Number(m.p).toLocaleString("en-IN", {maximumFractionDigits:m.p < 100 ? 2 : 0})}</b><i class="${m.ch >= 0 ? "up" : "dn"}">${m.ch == null ? "" : (m.ch >= 0 ? "▲" : "▼") + Math.abs(m.ch).toFixed(2) + "%"}</i></div>`).join("")}</div><p class="os-empty">Last price against the previous close. Figures only, not advice.</p>` : `<p class="os-empty">Markets unavailable${navigator.onLine === false ? " offline until loaded once" : ""}.</p>`));
}

/* ---------- draw and measure: tap points; line length and area; export as GeoJSON ---------- */
const hav = (a, b) => { const R = 6371, d = x => x * Math.PI / 180, dl = d(b[1] - a[1]), dn = d(b[0] - a[0]), h = Math.sin(dl / 2) ** 2 + Math.cos(d(a[1])) * Math.cos(d(b[1])) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)) };
function areaKm2(p){ if(p.length < 3) return 0; const R = 6371, d = x => x * Math.PI / 180; let s = 0; for(let i = 0; i < p.length; i++){ const a = p[i], b = p[(i + 1) % p.length]; s += d(b[0] - a[0]) * (2 + Math.sin(d(a[1])) + Math.sin(d(b[1]))) } return Math.abs(s * R * R / 2) }
function drawGeo(){ const p = S.draw.pts, f = p.map(c => ({type:"Feature", geometry:{type:"Point", coordinates:c}, properties:{}}));
  if(p.length >= 3) f.push({type:"Feature", geometry:{type:"Polygon", coordinates:[[...p, p[0]]]}, properties:{area_km2:+areaKm2(p).toFixed(1)}}); else if(p.length === 2) f.push({type:"Feature", geometry:{type:"LineString", coordinates:p}, properties:{}}); return f }
function paintDraw(){ if(!S.draw){ setSrc("os-draw", []); return } setSrc("os-draw", drawGeo()); const p = S.draw.pts; let len = 0; for(let i = 1; i < p.length; i++) len += hav(p[i - 1], p[i]);
  panel(`<div class="os-pt">DRAW AND MEASURE · TAP THE MAP TO ADD POINTS</div><div class="os-kv"><span>POINTS <b>${p.length}</b></span><span>LENGTH <b>${(len / 1.852).toFixed(1)} NM</b> (${len.toFixed(1)} km)</span></div>
    ${p.length >= 3 ? `<div class="os-kv"><span>AREA <b>${areaKm2(p).toFixed(1)} km²</b></span><span>CLOSED <b>${((len + hav(p[p.length - 1], p[0])) / 1.852).toFixed(1)} NM</b></span></div>` : ""}
    <div class="os-tools"><button data-os="dundo">UNDO</button><button data-os="dclear">CLEAR</button><button data-os="dexp">EXPORT GEOJSON</button><button data-os="dend">DONE</button></div>`);
  S.el.querySelector(".os-panel").classList.add("os-low") }
async function exportDraw(){ const txt = JSON.stringify({type:"FeatureCollection", features:drawGeo()}, null, 1), f = new File([txt], "osint-area.geojson", {type:"application/geo+json"});
  try{ if(navigator.canShare && navigator.canShare({files:[f]})){ await navigator.share({files:[f], title:"OSINT area"}); return } }catch(e){}
  const a = document.createElement("a"); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000) }

/* ---------- assistant: my own Claude API key, kept only on this phone; it sees what the screen has loaded ---------- */
const AIKEY = "pt.osint.ai";
function showAI(){
  const k = localStorage.getItem(AIKEY);
  const chips = ["Situation brief", "Threats near map", "Military & GNSS", "Aviation hazards"];
  panel(`<div class="os-pt">ASSISTANT · ASKS CLAUDE ABOUT WHAT IS ON SCREEN</div>` + (k ? `<div class="os-chips">${chips.map(c => `<button data-os-q="${esc(c)}">${esc(c)}</button>`).join("")}</div><div class="os-rq"><input class="os-in" placeholder="What stands out right now?" autocomplete="off"><button data-os="aigo">ASK</button></div><div class="os-out"></div><div class="os-tools"><button data-os="aikey">FORGET KEY</button></div>`
    : `<p class="os-empty">Paste your Claude API key (from console.anthropic.com). It stays on this phone only and is sent only to Anthropic with your questions.</p><div class="os-rq"><input class="os-in" type="password" placeholder="sk-ant-..." autocomplete="off"><button data-os="aisave">SAVE</button></div>`));
}
function context(){
  const c = counts(), it = feedItems().slice(0, 40).map(i => `${new Date(i.t).toISOString().slice(0, 16)}Z ${i.tag}: ${i.txt}`), z = ((S.static || {}).zones || []).map(z => `${z.label} (${z.sev})`).join("; "), kp = kpNow();
  return `Time ${new Date().toISOString().slice(0, 16)}Z. Map centre ${S.map ? S.map.getCenter().lat.toFixed(1) + "," + S.map.getCenter().lng.toFixed(1) : "?"}. Loaded: ${c.ac} aircraft (${S.mil.length} military), ${c.sat} satellites, ${c.sigmet} SIGMETs, ${c.jam} GNSS jam cells, ${c.quake} quakes, ${c.fire} fire hotspots, ${c.dis} disasters/events, ${c.net} internet outages. Kp ${kp == null ? "?" : kp}.\nConflict zones: ${z}\nLatest items:\n${it.join("\n")}${S.sel ? "\nSelected: " + JSON.stringify(S.sel).slice(0, 600) : ""}`;
}
async function askAI(){
  const i = S.el.querySelector(".os-rq input"), q = i.value.trim(), out = S.el.querySelector(".os-out"); if(!q) return;
  if(navigator.onLine === false){ out.innerHTML = `<p class="os-empty">The assistant needs signal</p>`; return }
  out.innerHTML = `<p class="os-empty">Thinking…</p>`;
  try{ const r = await fetch("https://api.anthropic.com/v1/messages", {method:"POST", headers:{"content-type":"application/json", "x-api-key":localStorage.getItem(AIKEY), "anthropic-version":"2023-06-01", "anthropic-dangerous-direct-browser-access":"true"},
      body:JSON.stringify({model:"claude-sonnet-5-5", max_tokens:900, system:"You are an OSINT analyst inside a pilot's dashboard. Answer briefly and plainly from the data given; say when the data does not cover something. No em dashes.", messages:[{role:"user", content:context() + "\n\nQuestion: " + q}]})});
    const j = await r.json(); if(!S) return; out.innerHTML = `<pre class="os-pre">${esc(r.ok ? (j.content || []).map(c => c.text || "").join("") : "Error: " + ((j.error || {}).message || r.status))}</pre>` }
  catch(e){ out.innerHTML = `<pre class="os-pre">Failed: ${esc(e.message || e)}</pre>` }
}

/* ---------- save an area for offline: map tiles for the view, a few zooms deeper ---------- */
async function saveArea(){
  if(navigator.onLine === false){ toast("Saving needs signal"); return }
  const B = await import("./brief.js?b=149"), m = S.map, b = m.getBounds(), z0 = Math.max(2, Math.floor(m.getZoom()));
  let tpl; try{ const tj = await (await B.cget(B.HOST + "/planet", true)).json(); tpl = tj.tiles[0] }catch(e){ toast("Could not reach the map server"); return }
  const t2 = (lon, lat, z) => { const n = 2 ** z, x = Math.floor((lon + 180) / 360 * n), r = lat * Math.PI / 180, y = Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n); return [Math.max(0, Math.min(n - 1, x)), Math.max(0, Math.min(n - 1, y))] };
  const list = []; for(let z = z0; z <= Math.min(14, z0 + 3) && list.length < 1500; z++){ const [x0, y0] = t2(Math.max(-180, b.getWest()), Math.min(85, b.getNorth()), z), [x1, y1] = t2(Math.min(180, b.getEast()), Math.max(-85, b.getSouth()), z);
    for(let x = x0; x <= x1; x++) for(let y = y0; y <= y1; y++) if(list.length < 1500) list.push(tpl.replace("{z}", z).replace("{x}", x).replace("{y}", y)) }
  let done = 0; toast(`Saving ${list.length} map tiles…`);
  for(let i = 0; i < list.length; i += 4){ await Promise.all(list.slice(i, i + 4).map(u => B.cget(u).then(() => done++).catch(() => {}))); if(!S) return; if(i % 40 === 0) toast(`Saving map tiles ${done} of ${list.length}`) }
  toast(`Saved ${done} tiles for offline`);
}

/* ---------- controls ---------- */
let tt = 0; function toast(m){ if(!S) return; const t = S.el.querySelector(".os-toast"); t.textContent = m; t.hidden = false; clearTimeout(tt); tt = setTimeout(() => { if(S) t.hidden = true }, 3500) }
const once = new Set(); function toastOnce(k, m){ if(once.has(k)) return; once.add(k); toast(m) }
function onClick(e){
  const b = e.target.closest("button,[data-os-i],[data-os-h]"); if(!b || !S) return;
  const L = b.dataset.osL, a = b.dataset.os;
  if(L){ prefs.on[L] = !prefs.on[L]; savePrefs(); if(L === "ship") loadShips(); if(L === "cam") loadCams(); if(L === "aq" && prefs.on.aq) loadAQ(); if(/^(news|net|conf|sigmet)$/.test(L) && prefs.on[L]) loadAll(false);
    if(L === "rain"){ if(prefs.on.rain) addRain(); else if(S.map && S.map.getLayer("os-rain")){ S.map.removeLayer("os-rain"); S.map.removeSource("os-rain") } }
    paintData(); paintAircraft(); moveSats(); if(L === "ac" && prefs.on.ac) loadAircraft(); return }
  if(b.dataset.osF){ prefs.acFilter = b.dataset.osF; savePrefs(); paintAircraft(); return }
  if(b.dataset.osSg){ const g = b.dataset.osSg, cur = new Set(prefs.satGroups || ["vis"]); if(cur.has(g)) cur.delete(g); else cur.add(g);
    prefs.satGroups = [...cur]; savePrefs(); paintRail();
    const ent = SAT_GROUPS.find(x => x[0] === g); if(ent && cur.has(g) && !S.data[ent[2]]){ toast("Loading " + ent[1] + " satellites…"); getFeed(ent[2], false).then(r => { if(!S) return; S.data[ent[2]] = P.tle(r.data); buildSats(); paintRail(); paintStatus() }) }
    else { buildSats(); paintRail(); paintStatus() } return }
  if(b.dataset.osPiv){ const [t, v] = b.dataset.osPiv.split("|"); rtool = t; showRecon(); const i = S.el.querySelector(".os-rq input"); if(i){ i.value = v; runRecon() } return }
  if(b.dataset.osQ){ const i = S.el.querySelector(".os-rq input"); if(i){ i.value = b.dataset.osQ; askAI() } return }
  if(b.dataset.osP){ prefs.proj = b.dataset.osP; savePrefs(); paintPills(); if(S.map) S.map.setProjection({type:prefs.proj}); return }
  if(b.dataset.osV){ prefs.look = b.dataset.osV; savePrefs(); paintPills(); if(S.map && S.map.getLayer("os-satimg")){ S.map.setLayoutProperty("os-satimg", "visibility", prefs.look === "sat" ? "visible" : "none"); S.map.setLayoutProperty("os-s2img", "visibility", prefs.look === "s2" ? "visible" : "none") } if(prefs.look === "sat" && navigator.onLine === false) toast("Satellite imagery shows only where you looked before"); return }
  if(b.dataset.osT){ rtool = b.dataset.osT; showRecon(); return }
  if(b.dataset.osI != null){ goTo((S.feed[+b.dataset.osI] || {}).o); return }
  if(b.dataset.osH != null){ goTo((S.hits[+b.dataset.osH] || {}).o); return }
  switch(a){
    case "close": closeOsint(); break;
    case "unsel": select(null); break;
    case "pclose": panel(null); if(S.draw){ S.draw = null; paintDraw() } break;
    case "feed": showFeed(); break;
    case "cyber": showCyber(); break;
    case "legend": showLegend(); break;
    case "search": showSearch(); break;
    case "alerts": showAlerts(); break;
    case "recon": showRecon(); break;
    case "mkt": showMarkets(); break;
    case "ai": showAI(); break;
    case "aisave": { const v = S.el.querySelector(".os-rq input").value.trim(); if(/^sk-ant-/.test(v)){ localStorage.setItem(AIKEY, v); showAI() } else toast("That does not look like a Claude API key") } break;
    case "aikey": localStorage.removeItem(AIKEY); showAI(); break;
    case "aigo": askAI(); break;
    case "draw": S.draw = S.draw || {pts:[]}; select(null); paintDraw(); toast("Tap the map to add points"); break;
    case "dundo": S.draw && S.draw.pts.pop(); paintDraw(); break;
    case "dclear": if(S.draw) S.draw.pts = []; paintDraw(); break;
    case "dexp": S.draw && S.draw.pts.length && exportDraw(); break;
    case "dend": S.draw = null; paintDraw(); panel(null); break;
    case "rgo": runRecon(); break;
    case "north": S.map && S.map.easeTo({bearing:0, pitch:0, duration:600}); break;
    case "loc": navigator.geolocation && navigator.geolocation.getCurrentPosition(p => S && S.map.flyTo({center:[p.coords.longitude, p.coords.latitude], zoom:7}), () => toast("Location not available")); break;
    case "save": saveArea(); break;
    case "follow": S.follow = !S.follow; paintCard(); if(S.follow && S.sel){ S.map.easeTo({center:[S.sel.lon, S.sel.lat], zoom:Math.max(7, S.map.getZoom())}); trackPoll() } break;
  }
}
