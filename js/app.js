/* Dashboard: Superficie quemada en España, 2020–2026
 * Datos: MODIS MCD64A1 (500 m), agregados por provincia y mes.
 * Dependencias (CDN): Leaflet 1.9.4 y Chart.js 4.4.1.
 */
(() => {
'use strict';

/* ------------------------------------------------------------------ */
/* Configuración                                                        */
/* ------------------------------------------------------------------ */
const DATA = {
  csv:  'data/superficie_quemada_provincias_espana_2020_2026_hasta_noviembre.csv',
  ca:   'data/comunidades_autonomas_espana_simplificado.geojson',
  prov: 'data/provincias_espana_simplificado.geojson'
};

const MESES = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const MESES_CORTO = ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];

// Clases de la escala (hectáreas quemadas en el mes). Escala fija para poder comparar meses.
const CLASSES = [
  { label: '0 ha',            color: '#cfd8dc', op: 0.22 },
  { label: '> 0 a 10',        color: '#fde9a9', op: 0.82 },
  { label: '10 a 100',        color: '#f9c26a', op: 0.82 },
  { label: '100 a 1.000',     color: '#f08a3c', op: 0.82 },
  { label: '1.000 a 10.000',  color: '#d0442a', op: 0.82 },
  { label: '> 10.000',        color: '#7a1424', op: 0.88 }
];
const classOf = ha => ha === 0 ? 0 : ha <= 10 ? 1 : ha <= 100 ? 2 : ha <= 1000 ? 3 : ha <= 10000 ? 4 : 5;

const BOUNDS = {
  es:  [[35.8, -9.6], [43.9, 4.6]],
  bal: [[38.5, 1.1],  [40.2, 4.5]],
  can: [[27.5, -18.3],[29.5, -13.3]]
};

const BASEMAPS = {
  sat: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 17, maxNativeZoom: 18,
    attribution: 'Imágenes: Esri, Maxar, Earthstar Geographics y la comunidad de usuarios de GIS (Esri World Imagery)'
  }),
  ter: L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
    maxZoom: 17, subdomains: 'abc',
    attribution: 'Datos: © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, SRTM | Estilo: © <a href="https://opentopomap.org">OpenTopoMap</a> (<a href="https://creativecommons.org/licenses/by-sa/3.0/">CC-BY-SA</a>)'
  })
};

/* ------------------------------------------------------------------ */
/* Utilidades                                                           */
/* ------------------------------------------------------------------ */
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// Normaliza nombres para la unión: sin tildes, minúsculas, sin signos y espacios simples.
const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const CA_ALIAS = {
  'baleares': 'illes balears', 'islas baleares': 'illes balears',
  'asturias': 'principado de asturias',
  'madrid': 'comunidad de madrid',
  'navarra': 'comunidad foral de navarra',
  'murcia': 'region de murcia',
  'comunidad valenciana': 'comunitat valenciana', 'valenciana': 'comunitat valenciana',
  'euskadi': 'pais vasco'
};
const caKeyOf = s => { const n = norm(s); return CA_ALIAS[n] || n; };
const provKeyOf = (ca, p) => caKeyOf(ca) + '|' + norm(p);

const nf = (v, d) => v.toLocaleString('es-ES', { maximumFractionDigits: d, minimumFractionDigits: 0, useGrouping: 'always' });
const fmtHa = v => v == null ? 'Sin dato' : v === 0 ? '0 ha' : nf(v, v < 10 ? 2 : v < 100 ? 1 : 0) + ' ha';
const fmtTotal = v => v == null ? '—' : nf(v, 0) + ' ha';
const fmtPct = v => v == null ? 'Sin dato' : v === 0 ? '0 %' : v < 0.001 ? '< 0,001 %' : nf(v, v >= 1 ? 2 : 3) + ' %';

const periodOf = (y, m) => `${y}-${String(m).padStart(2, '0')}`;
const pYear = p => +p.slice(0, 4);
const pMonth = p => +p.slice(5, 7);
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const labelLong = p => `${cap(MESES[pMonth(p) - 1])} de ${pYear(p)}`;
const labelShort = p => `${MESES_CORTO[pMonth(p) - 1]} ${pYear(p)}`;

function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cur); cur = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  const head = rows.shift().map(h => h.trim());
  return rows.map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}

const num = s => (s === '' || s == null || isNaN(+s)) ? null : +s;

// Los GeoJSON vienen como GeometryCollection (polígonos + puntos + líneas sueltas):
// se conservan solo los polígonos y se pasan a MultiPolygon para pintarlos como unidades.
function flattenGeometry(f) {
  const g = f.geometry;
  if (!g || g.type !== 'GeometryCollection') return;
  const polys = [];
  (function walk(list) {
    for (const x of list) {
      if (x.type === 'Polygon') polys.push(x.coordinates);
      else if (x.type === 'MultiPolygon') polys.push(...x.coordinates);
      else if (x.type === 'GeometryCollection') walk(x.geometries);
    }
  })(g.geometries);
  f.geometry = { type: 'MultiPolygon', coordinates: polys };
}

/* ------------------------------------------------------------------ */
/* Estado y modelo de datos                                             */
/* ------------------------------------------------------------------ */
let periods = [];                 // ['2020-01', ..., '2026-11']
const provinces = new Map();      // provKey -> {key, name, ca, caKey, total, vals: Map(period -> {ha,pct}|null)}
const units = { es: null, ca: new Map(), prov: new Map() };
const quality = { caCsvOnly: [], caGeoOnly: [], provCsvOnly: [], provGeoOnly: [], caMatched: 0, provMatched: 0, caTotal: 0, provTotal: 0 };

const state = { level: 'ca', focus: null, sel: null, period: null, base: 'sat' };

let map, caLayer, provLayer, focusOutline = null, popup, chart;
const layerOf = { ca: new Map(), prov: new Map() };

const cache = new Map();
function valueOf(unit, period) {
  const k = unit.type + '|' + unit.key + '|' + period;
  let r = cache.get(k);
  if (r) return r;
  let ha = 0, nData = 0;
  for (const p of unit.provs) { const v = p.vals.get(period); if (v) { ha += v.ha; nData++; } }
  const n = unit.provs.length;
  if (!nData) r = { ha: null, pct: null, total: unit.total, n, nData: 0, partial: false };
  else r = { ha, pct: unit.total > 0 ? ha / unit.total * 100 : null, total: unit.total, n, nData, partial: nData < n };
  cache.set(k, r);
  return r;
}

function buildModel(rows) {
  const set = new Set();
  for (const r of rows) {
    const period = periodOf(+r.anio, +r.mes);
    set.add(period);
    const key = provKeyOf(r.comunidad_autonoma, r.provincia);
    let p = provinces.get(key);
    if (!p) {
      p = { key, name: r.provincia, ca: r.comunidad_autonoma, caKey: caKeyOf(r.comunidad_autonoma), total: num(r.area_total_provincia_ha) ?? 0, vals: new Map() };
      provinces.set(key, p);
    }
    const ha = num(r.area_quemada_ha);
    p.vals.set(period, ha === null ? null : { ha, pct: num(r.porcentaje_area_quemada) });
  }
  periods = [...set].sort();
  const allProvs = [...provinces.values()];
  units.es = { type: 'es', key: 'es', name: 'España (total)', provs: allProvs, total: allProvs.reduce((s, p) => s + p.total, 0), caKey: null };
  const byCa = new Map();
  for (const p of allProvs) {
    if (!byCa.has(p.caKey)) byCa.set(p.caKey, { type: 'ca', key: p.caKey, caKey: p.caKey, name: p.ca, provs: [], total: 0 });
    const u = byCa.get(p.caKey);
    u.provs.push(p);
    u.total += p.total; // cada provincia se suma una sola vez
  }
  byCa.forEach((u, k) => units.ca.set(k, u));
  for (const p of allProvs) units.prov.set(p.key, { type: 'prov', key: p.key, caKey: p.caKey, name: p.name, ca: p.ca, provs: [p], total: p.total });
}

// Une las geometrías con el CSV; las que no tienen correspondencia quedan como unidades "huérfanas".
function joinGeo(caFC, provFC) {
  const geoCa = new Set(), geoProv = new Set();
  for (const f of caFC.features) {
    flattenGeometry(f);
    const k = caKeyOf(f.properties.comunidad_autonoma);
    geoCa.add(k);
    let u = units.ca.get(k);
    if (!u) { u = { type: 'ca', key: k, caKey: k, name: f.properties.comunidad_autonoma, provs: [], total: null, orphan: true }; units.ca.set(k, u); quality.caGeoOnly.push(u.name); }
    f.properties.__unit = u;
  }
  for (const f of provFC.features) {
    flattenGeometry(f);
    const k = provKeyOf(f.properties.comunidad_autonoma, f.properties.provincia);
    geoProv.add(k);
    let u = units.prov.get(k);
    if (!u) { u = { type: 'prov', key: k, caKey: caKeyOf(f.properties.comunidad_autonoma), name: f.properties.provincia, ca: f.properties.comunidad_autonoma, provs: [], total: null, orphan: true }; units.prov.set(k, u); quality.provGeoOnly.push(`${u.name} (${u.ca})`); }
    f.properties.__unit = u;
  }
  units.ca.forEach((u, k) => { if (!geoCa.has(k) && !u.orphan) quality.caCsvOnly.push(u.name); });
  units.prov.forEach((u, k) => { if (!geoProv.has(k) && !u.orphan) quality.provCsvOnly.push(`${u.name} (${u.ca})`); });
  quality.caTotal = units.ca.size; quality.provTotal = units.prov.size;
  quality.caMatched = quality.caTotal - quality.caCsvOnly.length - quality.caGeoOnly.length;
  quality.provMatched = quality.provTotal - quality.provCsvOnly.length - quality.provGeoOnly.length;
  const bad = quality.caCsvOnly.length + quality.caGeoOnly.length + quality.provCsvOnly.length + quality.provGeoOnly.length;
  if (bad) console.warn('Unidades sin correspondencia entre CSV y GeoJSON:', quality);
}

/* ------------------------------------------------------------------ */
/* Mapa                                                                 */
/* ------------------------------------------------------------------ */
function styleOf(u) {
  const v = valueOf(u, state.period);
  const sel = state.sel === u;
  const dim = state.level === 'prov' && state.focus && u.caKey !== state.focus;
  const st = { weight: sel ? 3 : 1, color: sel ? '#ffffff' : 'rgba(255,255,255,.7)', opacity: 1, dashArray: null, fillColor: '#7d868b', fillOpacity: 0.35 };
  if (v.ha == null) { st.dashArray = '4 3'; }
  else { const c = CLASSES[classOf(v.ha)]; st.fillColor = c.color; st.fillOpacity = c.op; }
  if (dim) { st.fillOpacity *= 0.3; st.opacity = 0.4; st.weight = 0.6; }
  return st;
}

function tipHtml(u) {
  if (u.orphan) return `<b>${esc(u.name)}</b><br>Sin correspondencia en el CSV`;
  const v = valueOf(u, state.period);
  let extra = v.ha != null && v.partial ? '<br><i>Cobertura parcial</i>' : '';
  return `<b>${esc(u.name)}</b><br>${fmtHa(v.ha)}${extra}`;
}

function popupHtml(u) {
  const v = valueOf(u, state.period);
  const kind = u.type === 'ca' ? 'Comunidad autónoma' : u.type === 'prov' ? `Provincia · ${esc(u.ca)}` : 'Total nacional';
  if (u.orphan) return `<div class="pop"><div class="pop-name">${esc(u.name)}</div><div class="pop-sub">${kind}</div>Sin correspondencia en el CSV.</div>`;
  const cov = v.ha != null && v.partial ? `<div class="pop-sub">Cobertura parcial: ${v.nData} de ${v.n} provincias con dato</div>` : '';
  return `<div class="pop"><div class="pop-name">${esc(u.name)}</div><div class="pop-sub">${kind} · ${labelLong(state.period)}</div>${cov}
    <dl><dt>Área total</dt><dd>${fmtTotal(v.total)}</dd>
    <dt>Área quemada</dt><dd>${fmtHa(v.ha)}</dd>
    <dt>Porcentaje</dt><dd>${fmtPct(v.pct)}</dd></dl></div>`;
}

function makeLayer(fc, type) {
  return L.geoJSON(fc, {
    style: f => styleOf(f.properties.__unit),
    onEachFeature: (f, layer) => {
      const u = f.properties.__unit;
      layer._unit = u;
      layerOf[type].set(u.key, layer);
      layer.on('click', e => { L.DomEvent.stopPropagation(e); onUnitClick(u, e.latlng); });
      layer.bindTooltip(() => tipHtml(u), { sticky: true, className: 'map-tip' });
    }
  });
}

function initMap(caFC, provFC) {
  map = L.map('map', { zoomControl: false, minZoom: 3, maxZoom: 17, attributionControl: true });
  L.control.zoom({ position: 'bottomright', zoomInTitle: 'Acercar', zoomOutTitle: 'Alejar' }).addTo(map);
  map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
  BASEMAPS[state.base].addTo(map);
  caLayer = makeLayer(caFC, 'ca');
  provLayer = makeLayer(provFC, 'prov');
  caLayer.addTo(map);
  map.fitBounds(BOUNDS.es, { padding: [10, 10] });
  popup = L.popup({ className: 'dark-popup', maxWidth: 280, autoPanPadding: [20, 20] });
  popup.on('remove', () => { popup._unit = null; });
}

function openPopup(u, latlng) {
  popup._unit = u;
  popup.setLatLng(latlng).setContent(popupHtml(u)).openOn(map);
}

function fitFocus() {
  const f = state.focus && layerOf.ca.get(state.focus);
  if (f) map.fitBounds(f.getBounds(), { padding: [30, 30], maxZoom: 9 });
  else map.fitBounds(BOUNDS.es, { padding: [10, 10] });
}

function applyLevel(level, focus, fit) {
  state.level = level;
  state.focus = level === 'prov' ? focus : null;
  if (level === 'ca') { map.removeLayer(provLayer); if (!map.hasLayer(caLayer)) caLayer.addTo(map); }
  else { map.removeLayer(caLayer); if (!map.hasLayer(provLayer)) provLayer.addTo(map); }
  if (focusOutline) { map.removeLayer(focusOutline); focusOutline = null; }
  if (state.focus && layerOf.ca.get(state.focus)) {
    const feat = layerOf.ca.get(state.focus).feature;
    focusOutline = L.geoJSON(feat, { interactive: false, style: { fill: false, color: '#ffffff', weight: 2.2, opacity: 0.9 } }).addTo(map);
  }
  if (fit) fitFocus();
  refresh();
}

function onUnitClick(u, latlng) {
  if (u.orphan) { state.sel = u; refresh(); openPopup(u, latlng); return; }
  if (u.type === 'ca') {
    state.sel = u;
    applyLevel('prov', u.key, true);     // al hacer clic en una comunidad se exploran sus provincias
  } else {
    state.sel = u;
    if (state.focus && state.focus !== u.caKey) applyLevel('prov', u.caKey, true);
    else refresh();
  }
  openPopup(u, latlng);
}

/* Selección desde el panel (ranking, migas) sin clic en el mapa */
function selectUnit(u) {
  state.sel = u;
  map.closePopup();
  if (u.type === 'ca') applyLevel('prov', u.key, true);
  else {
    if (state.level === 'prov' && state.focus !== u.caKey) applyLevel('prov', u.caKey, true);
    else if (state.level === 'ca') applyLevel('prov', u.caKey, true);
    else refresh();
    const l = layerOf.prov.get(u.key);
    if (l) map.fitBounds(l.getBounds(), { padding: [40, 40], maxZoom: 9 });
  }
}

/* ------------------------------------------------------------------ */
/* Refresco de la interfaz                                              */
/* ------------------------------------------------------------------ */
function refresh() {
  syncControls();
  restyle();
  renderBadge();
  renderLegend();
  renderCrumbs();
  renderCard();
  renderRank();
  updateChart();
  renderTable();
  if (popup && popup.isOpen() && popup._unit) popup.setContent(popupHtml(popup._unit));
}

function restyle() {
  const layers = state.level === 'ca' ? layerOf.ca : layerOf.prov;
  layers.forEach(l => l.setStyle(styleOf(l._unit)));
  const s = state.sel && layers.get(state.sel.key);
  if (s && s._unit === state.sel) s.bringToFront();
}

function renderBadge() {
  $('mbMonth').textContent = labelLong(state.period);
  const what = state.level === 'ca' ? 'comunidad autónoma' : (state.focus ? `provincia · ${units.ca.get(state.focus)?.name || ''}` : 'provincia');
  $('mbSub').textContent = `Hectáreas quemadas por ${what}`;
}

function renderLegend() {
  const rows = CLASSES.map(c => `<div class="row"><span class="sw" style="background:${c.color};opacity:${Math.max(c.op, .6)}"></span>${c.label}</div>`).join('');
  $('legend').innerHTML = `<div class="lg-title">Superficie quemada (ha)</div>${rows}<div class="row"><span class="sw nodata"></span>Sin dato</div>`;
}

function renderCrumbs() {
  const s = state.sel;
  const parts = [];
  const root = (s === units.es) ? `<span class="cur">España</span>` : `<button type="button" data-crumb="es">España</button>`;
  parts.push(root);
  if (s && s.type !== 'es') {
    const caU = s.type === 'ca' ? s : units.ca.get(s.caKey);
    if (s.type === 'ca') parts.push(`<span class="cur">${esc(s.name)}</span>`);
    else {
      if (caU) parts.push(`<button type="button" data-crumb="ca:${esc(caU.key)}">${esc(caU.name)}</button>`);
      parts.push(`<span class="cur">${esc(s.name)}</span>`);
    }
  }
  $('crumbs').innerHTML = parts.join('<span class="sep">›</span>');
}

function renderCard() {
  const u = state.sel, v = valueOf(u, state.period);
  const nP = u.provs.length;
  const kind = u.type === 'es' ? `Total nacional · ${nP} provincias`
             : u.type === 'ca' ? `Comunidad autónoma · ${nP} ${nP === 1 ? 'provincia' : 'provincias'}`
             : `Provincia · ${esc(u.ca)}`;
  let badge = '', hero;
  if (u.orphan) {
    badge = '<span class="badge nodata">Sin correspondencia en el CSV</span>';
    hero = `<div class="big nodata">Sin dato</div>`;
  } else if (v.ha == null) {
    badge = '<span class="badge nodata">Sin dato</span>';
    hero = `<div class="big nodata">Sin dato</div>`;
  } else {
    if (v.partial) badge = `<span class="badge partial">Cobertura parcial · ${v.nData} de ${v.n} provincias</span>`;
    hero = `<div class="big">${nf(v.ha, v.ha < 10 ? 2 : v.ha < 100 ? 1 : 0)}<small>ha quemadas</small></div>`;
  }
  $('unitCard').innerHTML = `
    <h2>${esc(u.name)}</h2>
    <div class="sub">${kind} · ${labelLong(state.period)}</div>
    ${badge}
    <div class="hero">${hero}</div>
    <div class="stats">
      <div><div class="v">${fmtTotal(v.total)}</div><div class="lab">Área total</div></div>
      <div><div class="v">${fmtPct(v.pct)}</div><div class="lab">Porcentaje del área</div></div>
    </div>`;
}

function renderRank() {
  let list;
  if (state.level === 'ca') { list = [...units.ca.values()]; $('rankTitle').textContent = `Comunidades con más superficie quemada`; }
  else {
    list = [...units.prov.values()].filter(u => !state.focus || u.caKey === state.focus);
    $('rankTitle').textContent = state.focus ? `Provincias de ${units.ca.get(state.focus)?.name || ''} con más superficie quemada` : 'Provincias con más superficie quemada';
  }
  const withData = list.map(u => ({ u, v: valueOf(u, state.period) })).filter(x => x.v.ha != null);
  const top = withData.filter(x => x.v.ha > 0).sort((a, b) => b.v.ha - a.v.ha).slice(0, 5);
  const ol = $('rank');
  if (!withData.length) { ol.innerHTML = `<li class="rank-empty">Sin dato para ${labelLong(state.period).toLowerCase()}.</li>`; return; }
  if (!top.length) { ol.innerHTML = `<li class="rank-empty">Ninguna unidad registra superficie quemada en ${labelLong(state.period).toLowerCase()} (0 ha).</li>`; return; }
  const max = top[0].v.ha;
  ol.innerHTML = top.map((x, i) => `<li><button type="button" data-rank="${i}">
      <span>${esc(x.u.name)}</span><span class="rv">${fmtHa(x.v.ha)}</span>
      <span class="bar"><i style="width:${Math.max(3, x.v.ha / max * 100)}%;background:${CLASSES[classOf(x.v.ha)].color}"></i></span>
    </button></li>`).join('');
  ol._top = top.map(x => x.u);
}

function renderTable() {
  const u = state.sel;
  $('tblBody').innerHTML = periods.map(p => {
    const v = valueOf(u, p);
    const cls = p === state.period ? ' class="cur"' : '';
    return v.ha == null
      ? `<tr${cls}><td>${labelShort(p)}</td><td class="nd">Sin dato</td><td class="nd">Sin dato</td></tr>`
      : `<tr${cls}><td>${labelShort(p)}</td><td>${fmtHa(v.ha)}</td><td>${fmtPct(v.pct)}</td></tr>`;
  }).join('');
}

function renderQuality() {
  const q = quality;
  const bad = q.caCsvOnly.length + q.caGeoOnly.length + q.provCsvOnly.length + q.provGeoOnly.length;
  const items = [
    `Comunidades vinculadas: ${q.caMatched} de ${q.caTotal}.`,
    `Provincias vinculadas: ${q.provMatched} de ${q.provTotal}.`
  ];
  if (q.caCsvOnly.length) items.push(`Comunidades en el CSV sin geometría: ${esc(q.caCsvOnly.join(', '))}.`);
  if (q.caGeoOnly.length) items.push(`Comunidades en el GeoJSON sin datos en el CSV: ${esc(q.caGeoOnly.join(', '))}.`);
  if (q.provCsvOnly.length) items.push(`Provincias en el CSV sin geometría: ${esc(q.provCsvOnly.join(', '))}.`);
  if (q.provGeoOnly.length) items.push(`Provincias en el GeoJSON sin datos en el CSV: ${esc(q.provGeoOnly.join(', '))}.`);
  if (!bad) items.push('Todas las unidades tienen correspondencia (los nombres se comparan sin tildes ni mayúsculas).');
  const nd = periods.filter(p => !units.es.provs.some(x => x.vals.get(p))).map(labelShort);
  if (nd.length) items.push(`Meses sin dato en ninguna provincia: ${nd.join(', ')}.`);
  $('qualityBody').innerHTML = `<ul>${items.map(i => `<li>${i}</li>`).join('')}</ul>`;
  $('qualitySummary').textContent = bad ? `Calidad de la unión de datos (${bad} sin correspondencia)` : 'Calidad de la unión de datos';
  $('quality').classList.toggle('warn', !!bad);
  if (bad) $('quality').open = true;
}

/* ------------------------------------------------------------------ */
/* Controles                                                            */
/* ------------------------------------------------------------------ */
function buildControls() {
  const years = [...new Set(periods.map(pYear))];
  $('yearSel').innerHTML = years.map(y => `<option value="${y}">${y}</option>`).join('');
  const caOpts = [...units.ca.values()].filter(u => !u.orphan).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  $('caSelect').innerHTML = `<option value="">Todas las provincias</option>` + caOpts.map(u => `<option value="${esc(u.key)}">${esc(u.name)}</option>`).join('');
  $('slider').max = periods.length - 1;
}

function syncControls() {
  const y = pYear(state.period), m = pMonth(state.period);
  $('yearSel').value = y;
  const months = periods.filter(p => pYear(p) === y).map(pMonth);
  $('monthSel').innerHTML = months.map(mm => `<option value="${mm}">${cap(MESES[mm - 1])}</option>`).join('');
  $('monthSel').value = m;
  const i = periods.indexOf(state.period);
  $('slider').value = i;
  $('prevBtn').disabled = i <= 0;
  $('nextBtn').disabled = i >= periods.length - 1;
  $('lvlCa').setAttribute('aria-pressed', state.level === 'ca');
  $('lvlProv').setAttribute('aria-pressed', state.level === 'prov');
  $('fieldFocus').hidden = state.level !== 'prov';
  $('caSelect').value = state.focus || '';
  $('baseSat').setAttribute('aria-pressed', state.base === 'sat');
  $('baseTer').setAttribute('aria-pressed', state.base === 'ter');
}

function setPeriod(p) {
  if (!periods.includes(p)) return;
  state.period = p;
  refresh();
}

function bindControls() {
  $('yearSel').addEventListener('change', e => {
    const y = +e.target.value, m = pMonth(state.period);
    const avail = periods.filter(p => pYear(p) === y);
    setPeriod(avail.find(p => pMonth(p) === m) || avail[avail.length - 1]);
  });
  $('monthSel').addEventListener('change', e => setPeriod(periodOf(pYear(state.period), +e.target.value)));
  $('prevBtn').addEventListener('click', () => setPeriod(periods[periods.indexOf(state.period) - 1]));
  $('nextBtn').addEventListener('click', () => setPeriod(periods[periods.indexOf(state.period) + 1]));
  $('slider').addEventListener('input', e => setPeriod(periods[+e.target.value]));

  $('lvlCa').addEventListener('click', () => {
    map.closePopup();
    if (state.sel && state.sel.type === 'prov') state.sel = units.ca.get(state.sel.caKey) || units.es;
    applyLevel('ca', null, true);
  });
  $('lvlProv').addEventListener('click', () => {
    map.closePopup();
    applyLevel('prov', null, true);
  });
  $('caSelect').addEventListener('change', e => {
    map.closePopup();
    const k = e.target.value;
    if (k) { state.sel = units.ca.get(k); applyLevel('prov', k, true); }
    else { state.sel = units.es; applyLevel('prov', null, true); }
  });

  const setBase = b => {
    if (b === state.base) return;
    map.removeLayer(BASEMAPS[state.base]);
    state.base = b;
    BASEMAPS[b].addTo(map);
    syncControls();
  };
  $('baseSat').addEventListener('click', () => setBase('sat'));
  $('baseTer').addEventListener('click', () => setBase('ter'));

  document.querySelectorAll('.quicknav button').forEach(b => b.addEventListener('click', () => {
    map.fitBounds(BOUNDS[b.dataset.zone], { padding: [20, 20] });
  }));

  $('crumbs').addEventListener('click', e => {
    const b = e.target.closest('button[data-crumb]');
    if (!b) return;
    map.closePopup();
    const c = b.dataset.crumb;
    if (c === 'es') { state.sel = units.es; applyLevel(state.level === 'prov' ? 'prov' : 'ca', null, true); }
    else { const u = units.ca.get(c.slice(3)); if (u) selectUnit(u); }
  });

  $('rank').addEventListener('click', e => {
    const b = e.target.closest('button[data-rank]');
    if (!b) return;
    const u = $('rank')._top[+b.dataset.rank];
    if (u) selectUnit(u);
  });
}

/* ------------------------------------------------------------------ */
/* Gráfica                                                              */
/* ------------------------------------------------------------------ */
function makeHatch(color) {
  const c = document.createElement('canvas'); c.width = c.height = 8;
  const x = c.getContext('2d');
  x.strokeStyle = color; x.lineWidth = 1;
  x.beginPath(); x.moveTo(-1, 9); x.lineTo(9, -1); x.moveTo(-1, 1); x.lineTo(1, -1); x.moveTo(7, 9); x.lineTo(9, 7); x.stroke();
  return c;
}

function initChart() {
  const css = getComputedStyle(document.documentElement);
  const C = { accent: css.getPropertyValue('--accent').trim(), muted: css.getPropertyValue('--muted').trim(), line: css.getPropertyValue('--line').trim(),
              text: css.getPropertyValue('--text').trim(), surface: css.getPropertyValue('--surface').trim(), surface2: css.getPropertyValue('--surface-2').trim() };
  const ctx0 = $('chart').getContext('2d');
  const hatch = ctx0.createPattern(makeHatch('rgba(155,164,169,.55)'), 'repeat');

  const plugin = {
    id: 'overlay',
    afterEvent(ch, args) {
      const e = args.event, a = ch.chartArea;
      if (e.type === 'mouseout') { if (ch.$h != null) { ch.$h = null; args.changed = true; } return; }
      if (['mousemove', 'touchmove', 'touchstart', 'click'].includes(e.type) && a && e.x >= a.left && e.x <= a.right && e.y >= a.top && e.y <= a.bottom) {
        const i = Math.max(0, Math.min(periods.length - 1, Math.round(ch.scales.x.getValueForPixel(e.x))));
        if (i !== ch.$h) { ch.$h = i; args.changed = true; }
      }
    },
    beforeDatasetsDraw(ch) {
      const { ctx, chartArea: a, scales: { x } } = ch;
      const data = ch.data.datasets[0].data;
      const half = periods.length > 1 ? (x.getPixelForValue(1) - x.getPixelForValue(0)) / 2 : 0;
      let first = -1;
      ctx.save();
      ctx.fillStyle = hatch;
      for (let i = 0; i < data.length; i++) {
        if (data[i] == null) { if (first < 0) first = i; ctx.fillRect(x.getPixelForValue(i) - half, a.top, half * 2, a.bottom - a.top); }
      }
      if (first >= 0) {
        ctx.fillStyle = C.muted; ctx.font = '11px "Schibsted Grotesk", system-ui, sans-serif';
        const nullCount = data.length - first;
        if (data.slice(first).every(v => v == null)) {
          ctx.textAlign = 'right'; ctx.textBaseline = 'top';
          ctx.fillText('Sin dato', x.getPixelForValue(first) - half - 4, a.top + 4);
        }
      }
      ctx.restore();
    },
    afterDatasetsDraw(ch) {
      const { ctx, chartArea: a, scales: { x, y } } = ch;
      const data = ch.data.datasets[0].data;
      const sIdx = periods.indexOf(state.period);
      ctx.save();
      if (sIdx >= 0) {
        const px = x.getPixelForValue(sIdx);
        ctx.strokeStyle = 'rgba(236,234,230,.7)'; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(px, a.top); ctx.lineTo(px, a.bottom); ctx.stroke(); ctx.setLineDash([]);
        if (data[sIdx] != null) {
          const py = y.getPixelForValue(data[sIdx]);
          ctx.fillStyle = C.accent; ctx.strokeStyle = C.surface2; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(px, py, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
      }
      const h = ch.$h;
      if (h != null && h >= 0) {
        const px = x.getPixelForValue(h);
        ctx.strokeStyle = 'rgba(236,234,230,.35)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(px, a.top); ctx.lineTo(px, a.bottom); ctx.stroke();
        const lines = [labelLong(periods[h]), data[h] == null ? 'Sin dato' : fmtHa(data[h])];
        ctx.font = '600 12px "Schibsted Grotesk", system-ui, sans-serif';
        const w = Math.max(...lines.map(t => ctx.measureText(t).width)) + 16, hh = 40;
        let bx = px + 10; if (bx + w > a.right) bx = px - 10 - w; if (bx < a.left) bx = a.left;
        const by = a.top + 4;
        ctx.fillStyle = C.surface; ctx.strokeStyle = C.line; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.roundRect(bx, by, w, hh, 6); ctx.fill(); ctx.stroke();
        ctx.fillStyle = C.muted; ctx.font = '11px "Schibsted Grotesk", system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
        ctx.fillText(lines[0], bx + 8, by + 6);
        ctx.fillStyle = C.text; ctx.font = '600 13px "Schibsted Grotesk", system-ui, sans-serif';
        ctx.fillText(lines[1], bx + 8, by + 21);
        if (data[h] != null) {
          ctx.fillStyle = C.accent; ctx.strokeStyle = C.surface2; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(px, y.getPixelForValue(data[h]), 3.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
      }
      ctx.restore();
    }
  };

  chart = new Chart($('chart'), {
    type: 'line',
    data: { labels: periods, datasets: [{ data: [], borderColor: C.accent, borderWidth: 2, pointRadius: 0, pointHoverRadius: 0, spanGaps: false, tension: 0, fill: false }] },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      layout: { padding: { top: 4, right: 6 } },
      scales: {
        x: {
          ticks: { autoSkip: false, maxRotation: 0, color: C.muted, font: { size: 11 }, callback: (v, i) => periods[i] && periods[i].endsWith('-01') ? periods[i].slice(0, 4) : '' },
          grid: { color: ctx => periods[ctx.index] && periods[ctx.index].endsWith('-01') ? 'rgba(155,164,169,.25)' : 'transparent' },
          border: { color: C.line }
        },
        y: {
          beginAtZero: true,
          ticks: { color: C.muted, maxTicksLimit: 5, font: { size: 11 }, callback: v => nf(v, 0) },
          grid: { color: 'rgba(155,164,169,.16)' }, border: { display: false }
        }
      },
      plugins: { legend: { display: false }, tooltip: { enabled: false } },
      onClick: (e, _els, ch) => {
        const i = Math.round(ch.scales.x.getValueForPixel(e.x));
        if (i >= 0 && i < periods.length) setPeriod(periods[i]);
      }
    },
    plugins: [plugin]
  });
}

function updateChart() {
  const u = state.sel;
  chart.data.datasets[0].data = periods.map(p => valueOf(u, p).ha);   // null = interrupción de la línea
  chart.update('none');
  $('chart').setAttribute('aria-label', `Evolución mensual de la superficie quemada en ${u.name}, de ${labelShort(periods[0])} a ${labelShort(periods[periods.length - 1])}. Los meses sin dato se muestran como interrupciones.`);
}

/* ------------------------------------------------------------------ */
/* Arranque                                                             */
/* ------------------------------------------------------------------ */
async function main() {
  const get = async (url, kind) => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`No se pudo cargar ${url} (HTTP ${r.status}).`);
    return kind === 'text' ? r.text() : r.json();
  };
  try {
    const [csvText, caFC, provFC] = await Promise.all([get(DATA.csv, 'text'), get(DATA.ca), get(DATA.prov)]);
    buildModel(parseCSV(csvText));
    joinGeo(caFC, provFC);

    // Último mes con datos disponibles (algún valor no vacío)
    const withData = periods.filter(p => units.es.provs.some(x => x.vals.get(p)));
    state.period = withData[withData.length - 1] || periods[periods.length - 1];
    state.sel = units.es;

    initMap(caFC, provFC);
    initChart();
    buildControls();
    bindControls();
    renderQuality();
    refresh();
    $('loading').hidden = true;
    // Si la ventana cambia de tamaño (p. ej. giro del móvil), el mapa se reajusta solo.
    setTimeout(() => map.invalidateSize(), 200);
  } catch (err) {
    console.error(err);
    $('loading').hidden = true;
    const box = $('errorBox');
    box.hidden = false;
    box.innerHTML = `<div><b>No se pudieron cargar los datos.</b><br>${esc(err.message)}<br><br>Comprueba que la carpeta <code>data/</code> contiene el CSV y los dos GeoJSON. Si abres <code>index.html</code> directamente desde el disco, usa un servidor local (por ejemplo <code>python -m http.server</code>).</div>`;
  }
}
main();
})();
