// Drone Checklist : routeur, écrans et actions.
import { CHECKLISTS, EVENT_TYPES, FLIGHT_REMINDERS, LINKS, PHASES, TRANSPORTS } from './checklists.js';
import {
  MAX_GUSTS_KMH, ZONE_SOURCE, distanceM, fetchForecast, fetchZones, recommendedHeight, fetchNow, fetchRelief, geoportailUrl, gpsPosition, hoursForDay, reverseName,
  searchPlaces, weatherAt, windLevel,
} from './geo.js';
import {
  applyBatteryCycles, classLost, effectiveSubcat, flightDuration, fmtDuration, fmtMinutes,
  deadlines, deadlineText, isDone, makeIcs, outingSummary, phaseProgress, reminders, sectionsFor,
  customSlots, setLogBattery,
} from './rules.js';
import { exportBackup, getState, importBackup, persist, requestPersistence, resetAll, saveFile, subscribe, touch, uid, update } from './store.js';
import { mapBase, mountMap, setBase } from './map.js';
import { localDay, matchOuting, parseAirdata, sameLog } from './airdata.js';
import { connectDropbox, disconnectDropbox, onSyncStatus, setAppKey, startAutoSync, syncInfo, syncNow } from './sync.js';
import { ask, esc, fmtDate, fmtLongDate, fmtTime, icon, toast, today } from './ui.js';

const view = document.getElementById('view');
const PHASE_IDS = PHASES.map((p) => p.id);

// ---------- Données dérivées ----------

const S = () => getState();
const outingById = (id) => S().outings.find((o) => o.id === id);
const droneById = (id) => S().drones.find((d) => d.id === id) || S().drones[0];
const batteryById = (id) => S().batteries.find((b) => b.id === id);
const activeFlight = (o) => (o.flights || []).find((f) => f.takeoff && !f.landing);
const phaseIndex = (p) => (p === 'done' ? PHASE_IDS.length : PHASE_IDS.indexOf(p));
const phaseHref = (o, p) => `#/sortie/${o.id}/${p}`;

function currentOuting() {
  const open = S().outings.filter((o) => o.phase !== 'done');
  open.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  return open[0];
}

// ---------- Morceaux d'interface ----------

function progressBar(o, current) {
  const reached = phaseIndex(o.phase);
  return `<div class="steps" aria-label="Avancement">${PHASES.map((p, i) => {
    const cls = i < reached ? 'done' : i === reached ? 'current' : '';
    const here = p.id === current ? ' here' : '';
    return `<span class="step ${cls}${here}"></span>`;
  }).join('')}</div>`;
}

function stepLabels(o) {
  const reached = phaseIndex(o.phase);
  return `<div class="step-labels">${PHASES.map((p, i) => `<span class="${i === reached ? 'on' : ''}">${p.short}</span>`).join('')}</div>`;
}

// Une tuile = un point de checklist. Un toucher : à faire ⇄ fait.
// Gris = à faire, vert = fait, hachuré = non applicable (avec motif).
function itemTile(o, it) {
  const c = (o.checks && o.checks[it.id]) || {};
  const na = Boolean(c.na);
  const state = c.checked ? 'done' : na ? 'na' : 'todo';
  const stateLabel = { done: 'Fait', na: 'Non applicable', todo: 'À faire' }[state];
  return `<div class="tile ${state}${it.blocking ? ' blocking' : ''}${it.link ? ' has-link' : ''}">
    <button class="tile-main" data-action="toggle" data-item="${esc(it.id)}" aria-pressed="${c.checked ? 'true' : 'false'}">
      <span class="tile-top">
        <span class="tile-state">${state === 'done' ? icon('check') : state === 'na' ? '<b>N/A</b>' : ''}</span>
        <span class="tile-status">${stateLabel}</span>
        ${it.blocking && state === 'todo' ? '<span class="tag block">Bloquant</span>' : ''}
      </span>
      <span class="tile-label">${esc(it.label)}</span>
      ${na ? `<span class="tile-help">${esc(c.reason || 'Non emporté / sans objet')}</span>` : it.help && state === 'todo' ? `<span class="tile-help">${esc(it.help)}</span>` : ''}
      ${c.checked && c.at ? `<span class="tile-help">${esc(fmtTime(c.at))}</span>` : ''}
    </button>
    <div class="tile-tools">
      ${it.link ? `<a class="mini" href="${esc(LINKS[it.link])}" target="_blank" rel="noopener" aria-label="Ouvrir le lien">${icon('link')}</a>` : ''}
      ${state === 'todo' ? `<button class="mini" data-action="na" data-item="${esc(it.id)}" ${it.blocking ? 'data-blocking="1"' : ''} aria-label="Non applicable">N/A</button>` : ''}
    </div>
  </div>`;
}

/** Tuiles rangées par famille (champ `group`), dans l'ordre d'apparition. */
function groupedTiles(o, items) {
  if (!items.some((it) => it.group)) return `<div class="tiles">${items.map((it) => itemTile(o, it)).join('')}</div>`;
  const groups = [];
  for (const it of items) {
    const name = it.group || 'Autres';
    let g = groups.find((x) => x.name === name);
    if (!g) { g = { name, items: [] }; groups.push(g); }
    g.items.push(it);
  }
  return groups.map((g) => {
    const done = g.items.filter((it) => isDone(o, it.id)).length;
    const all = done === g.items.length;
    return `<section class="tile-group${all ? ' all-done' : ''}">
      <h3 class="group-title"><span>${esc(g.name)}</span><span class="sec-count ${all ? 'ok' : ''}">${all ? icon('check') : ''}${done}/${g.items.length}</span></h3>
      <div class="tiles">${g.items.map((it) => itemTile(o, it)).join('')}</div>
    </section>`;
  }).join('');
}

function sectionTiles(o, s, extra = '') {
  const done = s.items.filter((it) => isDone(o, it.id)).length;
  const all = done === s.items.length && s.items.length > 0;
  return `<section class="tile-section${all ? ' all-done' : ''}">
    <h3><span>${esc(s.title)}</span><span class="sec-count ${all ? 'ok' : ''}">${all ? icon('check') : ''}${done}/${s.items.length}</span></h3>
    ${extra}
    <div class="tiles">${s.items.map((it) => itemTile(o, it)).join('')}</div>
  </section>`;
}

// Compteur en temps réel en haut de la page : faits, restants, bloquants.
let onlyTodo = false;
function tally(o, phase) {
  const prog = phaseProgress(phase, droneById(o.droneId), o, S().customItems);
  const left = prog.total - prog.done;
  const pct = prog.total ? Math.round((prog.done / prog.total) * 100) : 0;
  const n = prog.blockingCount;
  return `<div class="tally ${left === 0 ? 'complete' : ''}">
    <div class="tally-nums">
      <span class="tally-big"><strong>${prog.done}</strong>/${prog.total}</span>
      <span class="tally-txt">${left === 0 ? 'Tout est fait' : `${left} restant${left > 1 ? 's' : ''}`}${n ? ` · <em>${n} bloquant${n > 1 ? 's' : ''}</em>` : ''}</span>
      <button class="chip-btn ${onlyTodo ? 'on' : ''}" data-action="only-todo" aria-pressed="${onlyTodo}">${onlyTodo ? 'Tout afficher' : 'Reste à faire'}</button>
    </div>
    <div class="tally-bar"><span style="width:${pct}%"></span></div>
  </div>`;
}

const stepHref = (o, phase, stepId) => `#/sortie/${o.id}/${phase}/${stepId}`;
const phaseSteps = (o, phase) => sectionsFor(phase, droneById(o.droneId), o, S().customItems);

/** Une étape est terminée quand tous ses points sont réglés (ou, sans points, quand elle a été vue). */
function stepState(o, phase, s) {
  const blocking = s.items.filter((it) => it.blocking && !isDone(o, it.id)).length + (s.panel === 'battery' && !o.battery ? 1 : 0);
  const done = s.items.filter((it) => isDone(o, it.id)).length;
  let complete;
  if (s.panel === 'battery') complete = Boolean(o.battery);
  else if (!s.items.length) complete = Boolean(o.visited && o.visited[`${phase}.${s.id}`]);
  else complete = done === s.items.length;
  return { done, total: s.items.length, blocking, complete };
}

function phaseHeader(o, phase, steps, current) {
  const idx = PHASE_IDS.indexOf(phase) + 1;
  const ph = PHASES[idx - 1];
  const back = idx > 1 ? { href: phaseHref(o, PHASE_IDS[idx - 2]), label: PHASES[idx - 2].short } : { href: '#/', label: 'Accueil' };
  const tabs = steps.map((s, i) => {
    const st = stepState(o, phase, s);
    const cls = s.id === current.id ? 'current' : st.complete ? 'done' : st.blocking ? 'blocked' : '';
    return `<a class="step-tab ${cls}" href="${stepHref(o, phase, s.id)}" ${s.id === current.id ? 'aria-current="step"' : ''}>
      <span class="st-num">${st.complete ? icon('check') : i + 1}</span>
      <span class="st-text"><span class="st-title">${esc(s.title)}</span><span class="st-count">${st.total ? `${st.done}/${st.total}` : st.complete ? 'vu' : '—'}${st.blocking ? ` · ${st.blocking} bloq.` : ''}</span></span>
    </a>`;
  }).join('');
  return `<header class="phase-head">
    <a class="back" href="${back.href}">${icon('back')} ${esc(back.label)}</a>
    <div class="phase-band">
      <span class="phase-num">${idx}</span>
      <div><p class="eyebrow">Phase ${idx} sur 4 · ${esc(ph.when)}</p><h1>${esc(ph.label)}</h1></div>
    </div>
    <p class="eyebrow">${esc(fmtDate(o.date))} · ${esc(o.place || 'Lieu à préciser')}</p>
  </header>
  <div class="phase-sticky">
    <nav class="step-tabs" aria-label="Étapes">${tabs}</nav>
    ${tally(o, phase)}
  </div>`;
}

function emptyState(text, actionHtml = '') {
  return `<div class="empty"><p>${esc(text)}</p>${actionHtml}</div>`;
}

// ---------- Écrans ----------

function viewHome() {
  const st = S();
  const o = currentOuting();
  const drone = st.drones[0];
  const rem = reminders(st, Date.now(), syncInfo().lastSyncAt);
  let next;
  if (o) {
    const ph = o.phase;
    const prog = PHASE_IDS.includes(ph) && ph !== 'flight' ? phaseProgress(ph, droneById(o.droneId), o, st.customItems) : null;
    const cta = { prep: 'Continuer la préparation', site: 'Vérifications sur site', flight: activeFlight(o) ? 'Retour au vol en cours' : 'Journal de vol', closing: 'Clôturer la sortie' }[ph];
    next = `<section class="card hero">
      <div class="row between"><h2>Prochaine sortie</h2><span class="muted">${esc(fmtDate(o.date))}</span></div>
      <p class="place">${esc(o.place || 'Lieu à préciser')}</p>
      <p class="muted">${esc([o.purpose, droneById(o.droneId)?.model, effectiveSubcat(droneById(o.droneId), o)].filter(Boolean).join(' · '))}</p>
      ${progressBar(o)}
      ${stepLabels(o)}
      ${prog ? `<p class="muted small">${PHASES[phaseIndex(ph)].short} : ${prog.done}/${prog.total}</p>` : ''}
      <a class="btn primary block" href="${phaseHref(o, ph)}">${cta}</a>
    </section>`;
  } else {
    next = `<section class="card hero">
      <h2>Aucune sortie prévue</h2>
      <p class="muted">Créez une sortie pour lancer la préparation.</p>
      <a class="btn primary block" href="#/sortie/nouvelle">${icon('plus')} Nouvelle sortie</a>
    </section>`;
  }
  const remHtml = rem.length
    ? rem.map((r) => `<a class="reminder ${r.level}" href="${r.href}">${icon(r.level === 'info' ? 'clock' : 'alert')}<span>${esc(r.text)}</span></a>`).join('')
    : '<p class="muted">Rien à signaler.</p>';
  const batteries = st.batteries.filter((b) => b.droneId === drone?.id && !b.retired);
  return `<header class="page-head home">
      <p class="eyebrow">Bonjour${st.pilot.name ? ` ${esc(st.pilot.name)}` : ''}</p>
      <h1>Drone Checklist</h1>
    </header>
    <div class="grid-home">
      <div>${next}</div>
      <div>
        <h2 class="sec">Rappels</h2>
        <div class="stack">${remHtml}</div>
      </div>
      <div>
        <h2 class="sec">Échéancier</h2>
        <a class="card dl-mini" href="#/echeances">${deadlines(st).filter((d) => d.status !== 'missing' || d.required).slice(0, 4).map((d) => `<div class="row between"><span>${esc(d.label)}</span><span class="dl-badge ${d.status}">${d.date ? esc(fmtShortDate(d.date)) : 'à renseigner'}</span></div>`).join('')}</a>
      </div>
      ${drone ? `<div>
        <h2 class="sec">Mon drone</h2>
        <a class="card drone-card" href="#/flotte">
          <div class="row between"><strong>${esc(drone.model)}</strong><span class="row gap-s"><span class="tag blue">${esc(drone.droneClass)}</span><span class="tag blue">A1</span></span></div>
          <div class="bats">${batteries.map((b) => `<div class="bat"><span class="muted small">Batterie ${esc(b.label)}${b.type === 'plus' ? ' (Plus)' : ''}</span><strong>${b.cycles} cycle${b.cycles > 1 ? 's' : ''}</strong></div>`).join('')}</div>
        </a>
      </div>` : ''}
    </div>`;
}

function viewOutings() {
  const st = S();
  const open = st.outings.filter((o) => o.phase !== 'done').sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const done = st.outings.filter((o) => o.phase === 'done' || (o.logs || []).length).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const row = (o) => `<a class="card outing-row" href="${o.phase === 'done' ? `#/carnet/${o.id}` : phaseHref(o, o.phase)}">
      <div class="row between"><strong>${esc(o.place || 'Lieu à préciser')}</strong><span class="muted small">${esc(fmtDate(o.date))}</span></div>
      <span class="muted small">${esc(o.purpose || '')}</span>
      ${o.phase === 'done' ? '<span class="tag green">Clôturée</span>' : `${progressBar(o)}${stepLabels(o)}`}
    </a>`;
  return `<header class="page-head row between wrap">
      <h1>Sorties</h1>
      <a class="btn primary" href="#/sortie/nouvelle">${icon('plus')} Nouvelle sortie</a>
    </header>
    <h2 class="sec">En cours</h2>
    <div class="stack">${open.length ? open.map(row).join('') : emptyState('Aucune sortie en cours.')}</div>
    <h2 class="sec">Terminées</h2>
    <div class="stack">${done.length ? done.map(row).join('') : emptyState('Les sorties clôturées apparaîtront ici et dans le carnet de vol.')}</div>`;
}

function viewNewOuting() {
  const st = S();
  return `<header class="page-head">
      <a class="back" href="#/sorties">${icon('back')} Sorties</a>
      <h1>Nouvelle sortie</h1>
    </header>
    <form class="card form" id="new-outing">
      <label class="field"><span>Lieu</span><input name="place" required placeholder="Ex. : falaises d'Étretat"></label>
      <label class="field"><span>Date</span><input name="date" type="date" required value="${today()}"></label>
      <label class="field"><span>Objectif vidéo</span><input name="purpose" placeholder="Ex. : vidéo paysage"></label>
      <label class="field"><span>Drone</span><select name="droneId">${st.drones.map((d) => `<option value="${esc(d.id)}">${esc(d.model)} (${esc(d.droneClass)})</option>`).join('')}</select></label>
      <label class="field"><span>Sous-catégorie prévue</span><select name="subcategory"><option value="A1">A1 (survol de personnes isolées toléré en C0)</option><option value="A3">A3 (loin des personnes et des zones habitées)</option></select></label>
      <label class="field"><span>Plans à tourner (un par ligne)</span><textarea name="shots" rows="4" placeholder="Plan d'ouverture : survol lent vers le sujet&#10;Travelling latéral"></textarea></label>
      <button class="btn primary block" type="submit">Créer et préparer</button>
    </form>`;
}

// ---------- Pages d'étape (préparation, sur site, clôture) ----------

function viewPhase(o, phase, stepId) {
  const steps = phaseSteps(o, phase);
  let current = steps.find((s) => s.id === stepId);
  if (!current) {
    current = steps.find((s) => !stepState(o, phase, s).complete) || steps[0];
    // On fige l'étape dans l'adresse : la page ne saute pas quand on coche le dernier point.
    history.replaceState(null, '', stepHref(o, phase, current.id));
  }
  const i = steps.indexOf(current);
  // Une étape sans points est « vue » dès qu'on l'ouvre.
  if (!current.items.length && current.panel !== 'battery') {
    o.visited = o.visited || {};
    if (!o.visited[`${phase}.${current.id}`]) { o.visited[`${phase}.${current.id}`] = true; persist(); }
  }
  const panel = current.panel ? (PANELS[current.panel] || (() => ''))(o, phase) : '';
  const st = stepState(o, phase, current);
  const tiles = current.items.length ? groupedTiles(o, current.items) : '';
  return `${phaseHeader(o, phase, steps, current)}
    <section class="step-page" data-step="${esc(current.id)}">
      <div class="step-title"><span class="muted">Étape ${i + 1} sur ${steps.length}</span><h2>${esc(current.title)}</h2>
        ${st.total ? `<span class="sec-count ${st.complete ? 'ok' : ''}">${st.complete ? icon('check') : ''}${st.done}/${st.total}</span>` : ''}</div>
      ${panel}
      ${tiles}
      ${current.items.length && phase !== 'flight' ? `<button class="btn ghost small add-here" data-action="add-custom" data-phase="${esc(phase)}" data-section="${esc(current.id)}">${icon('plus')} Ajouter un item à cette étape</button>` : ''}
    </section>
    ${stepFooter(o, phase, steps, i)}`;
}

function stepFooter(o, phase, steps, i) {
  const prev = steps[i - 1];
  const next = steps[i + 1];
  const prevBtn = prev ? `<a class="btn ghost nav-btn" href="${stepHref(o, phase, prev.id)}">${icon('back')} ${esc(prev.title)}</a>` : '';
  if (next) {
    const sb = stepState(o, phase, steps[i]).blocking;
    return `<footer class="sticky-foot">
      ${sb ? `<p class="foot-msg bad">${sb} point${sb > 1 ? 's' : ''} bloquant${sb > 1 ? 's' : ''} dans cette étape</p>` : ''}
      <div class="row gap">${prevBtn}<a class="btn primary grow nav-btn" href="${stepHref(o, phase, next.id)}">${esc(next.title)} ${icon('next')}</a></div>
    </footer>`;
  }
  const prog = phaseProgress(phase, droneById(o.droneId), o, S().customItems);
  const n = prog.blockingCount;
  const msg = n === 0
    ? '<p class="foot-msg ok">Tous les points bloquants sont réglés.</p>'
    : `<p class="foot-msg bad">${n} point${n > 1 ? 's' : ''} bloquant${n > 1 ? 's' : ''} restant${n > 1 ? 's' : ''} dans la phase</p>`;
  const action = phase === 'closing'
    ? `<button class="btn ${n ? 'disabled' : 'success'} grow nav-btn" data-action="close-outing" ${n ? 'aria-disabled="true"' : ''}>Clôturer la sortie</button>`
    : `<button class="btn ${n ? 'disabled' : 'primary'} grow nav-btn" data-action="advance" data-phase="${phase}" ${n ? 'aria-disabled="true"' : ''}>${phase === 'prep' ? 'Partir sur site' : 'Prêt à décoller'} ${icon('next')}</button>`;
  return `<footer class="sticky-foot">${msg}<div class="row gap">${prevBtn}${action}</div></footer>`;
}

// ---------- Blocs d'outils des étapes ----------

let appVersion = '';
let placeResults = null;
let placeQuery = null; // texte tapé dans la recherche de lieu
let pendingPoint = null; // point touché sur la carte, pas encore validé
let busy = '';

function stat(label, value, cls = '') {
  return `<div class="stat ${cls}"><span>${esc(label)}</span><strong>${value}</strong></div>`;
}

/** Encadré « Zone réglementaire » : ce que dit la carte officielle au point et autour. */
function zoneBlock(z, relief, compact = false) {
  if (!z) return '';
  const rec = recommendedHeight(relief, z);
  const zoneTxt = (zz) => `<li><strong>${esc(zz.label)}</strong>${zz.remark ? ` <span class="muted">· ${esc(zz.remark)}</span>` : ''}</li>`;
  return `<div class="zone-box ${z.forbiddenHere ? 'bad' : rec.value < 120 ? 'warn' : 'ok'}">
    <div class="row between wrap gap"><strong>Zone réglementaire</strong><span class="big-num">${rec.value} m <span class="small">max</span></span></div>
    ${z.here.length ? `<p class="small">Au point de décollage :</p><ul class="zone-list">${z.here.map(zoneTxt).join('')}</ul>` : '<p class="small">Au point de décollage : aucune restriction sur la carte (120 m).</p>'}
    ${!compact && z.near.length ? `<p class="small">À moins de ${z.radius} m :</p><ul class="zone-list">${z.near.map(zoneTxt).join('')}</ul>` : ''}
    ${z.forbiddenHere ? `<p class="warn-line">${icon('alert')} Le point est dans une zone « vol interdit ». Si elle vise l’espace public en agglomération, le vol reste possible sur un terrain privé, avec l’accord du propriétaire, sans survoler l’espace public.</p>` : ''}
    <p class="muted small">Hauteur conseillée = la plus basse entre la zone (${z.maxHeight} m) et le relief (${relief ? `${relief.heightLimit} m` : 'non calculé'}). Source : ${esc(z.source || ZONE_SOURCE)}, relevée le ${esc(fmtDate(z.fetchedAt.slice(0, 10)))} à ${esc(fmtTime(z.fetchedAt))}.</p>
  </div>`;
}

function panelPlace(o) {
  const loc = o.location;
  const r = o.relief;
  const results = placeResults ? (placeResults.length
    ? `<div class="results">${placeResults.map((p, k) => `<button class="result" data-action="pick-place" data-idx="${k}"><strong>${esc(p.name)}</strong><span class="muted small">${esc(p.detail)}${p.elevation != null ? ` · ${Math.round(p.elevation)} m` : ''}</span></button>`).join('')}</div>`
    : `<p class="muted">Aucun résultat pour « ${esc(placeQuery || '')} ». Essayez une adresse, un monument ou une commune, ou touchez la carte.</p>`) : '';
  const pend = pendingPoint && pendingPoint.id === o.id ? pendingPoint : null;
  const mapBlock = `<div class="map-wrap">
      <div class="row between wrap gap">
        <div class="seg" role="group" aria-label="Fond de carte">
          <button class="seg-btn ${mapBase() === 'photo' ? 'on' : ''}" data-action="map-base" data-value="photo">Photo aérienne</button>
          <button class="seg-btn ${mapBase() === 'plan' ? 'on' : ''}" data-action="map-base" data-value="plan">Plan</button>
        </div>
        <span class="muted small">Touchez la carte pour placer le décollage. En couleur : zones drones réglementées.</span>
      </div>
      <div id="map-slot" class="map-slot"></div>
      ${pend ? `<div class="pending-bar">
        <span><strong>Nouveau point</strong> <span class="muted small">${pend.lat.toFixed(5)}, ${pend.lon.toFixed(5)}${loc ? ` · à ${distanceM(loc, pend)}\u00a0m du point actuel` : ''}</span></span>
        <span class="row gap"><button class="btn ghost" data-action="map-cancel">Annuler</button><button class="btn primary" data-action="map-confirm">Décoller ici</button></span>
      </div>` : ''}
    </div>`;
  return `<div class="card panel">
    <form class="search-row" data-form="place-search">
      <input id="place-q" type="search" placeholder="Adresse, monument, lieu-dit, commune…" value="${esc(placeQuery ?? (loc ? '' : o.place || ''))}" aria-label="Rechercher un lieu">
      <button class="btn primary" type="submit">${busy === 'search' ? 'Recherche…' : 'Chercher'}</button>
      <button class="btn ghost" type="button" data-action="place-gps">${busy === 'gps' ? 'Position…' : 'Ma position'}</button>
    </form>
    ${results}
    ${mapBlock}
    ${loc ? `<div class="loc">
      <p><strong>${esc(loc.name)}</strong>${loc.detail ? ` <span class="muted">· ${esc(loc.detail)}</span>` : ''}<br><span class="muted small">${loc.lat.toFixed(5)}, ${loc.lon.toFixed(5)}</span></p>
      <div class="stats-grid">
        ${stat('Altitude du sol', r ? `${r.takeoff}\u00a0m` : loc.elevation != null ? `${Math.round(loc.elevation)}\u00a0m` : '—')}
        ${r ? stat(`Relief à ${r.radius}\u00a0m`, `${r.min}–${r.max}\u00a0m`) : ''}
        ${r ? stat('Terrain plus bas de', `${Math.max(0, r.drop)}\u00a0m`, r.drop > 20 ? 'warn' : '') : ''}
        ${r || o.zones ? stat('Limite de hauteur conseillée', `${recommendedHeight(r, o.zones).value}\u00a0m`, recommendedHeight(r, o.zones).value < 120 ? 'warn' : 'ok') : ''}
      </div>
      ${zoneBlock(o.zones, r)}
      ${busy === 'zones' ? '<p class="muted">Vérification de la zone réglementaire…</p>' : ''}
      ${!o.zones && busy !== 'place' && busy !== 'zones' ? `<p class="warn-line">${icon('alert')} Zone réglementaire non vérifiée (pas de réseau ?). <button class="btn ghost small" data-action="zones-refresh">Réessayer</button></p>` : ''}
      ${r ? `<p class="muted small">Les 120\u00a0m se mesurent depuis le sol sous le drone. Si vous décollez d’ici et survolez le point le plus bas (${Math.max(0, r.drop)}\u00a0m plus bas), le relief seul impose ${r.heightLimit}\u00a0m. Relief estimé par satellite, à confirmer sur place.</p>` : busy === 'place' ? '<p class="muted">Calcul du relief…</p>' : ''}
      <div class="row gap wrap">
        <a class="btn ghost" href="${esc(geoportailUrl(loc.lat, loc.lon))}" target="_blank" rel="noopener">${icon('link')} Restrictions drones (Géoportail)</a>
        <a class="btn ghost" href="https://www.google.com/maps/search/?api=1&query=${loc.lat},${loc.lon}" target="_blank" rel="noopener">${icon('link')} Itinéraire</a>
      </div>
    </div>` : '<p class="muted small">Cherchez une adresse ou un site, touchez la carte, ou prenez votre position : l’altitude, le relief, la zone réglementaire et la météo du point sont relevés automatiquement.</p>'}
  </div>`;
}

/** Monte la carte du point de décollage après chaque affichage de l'étape Lieu. */
function attachMap() {
  const slot = view.querySelector('#map-slot');
  const o = currentRouteOuting();
  if (!slot || !o) return;
  const pend = pendingPoint && pendingPoint.id === o.id ? pendingPoint : null;
  mountMap(slot, {
    point: o.location ? { lat: o.location.lat, lon: o.location.lon } : null,
    pending: pend,
    onPick: (lat, lon) => { pendingPoint = { id: o.id, lat, lon }; rerender(); },
  }).catch((e) => {
    console.error('Carte', e);
    slot.innerHTML = `<p class="warn-line">${icon('alert')} Carte indisponible : ${esc(e && e.message ? e.message : String(e))}. La recherche et le GPS restent possibles. <button class="btn ghost small" data-action="map-retry">Réessayer</button></p>`;
  });
}

/** Fixe le point de décollage, puis relève relief, zone et météo. */
function setTakeoff(o, loc) {
  pendingPoint = null;
  placeResults = null;
  busy = 'place';
  update(() => {
    o.location = loc;
    o.zones = null;
    o.relief = null;
    o.siteZones = null;
    if (!o.place) o.place = loc.name;
  });
  loadPlaceData(o);
}

function panelWeather(o) {
  const w = o.weather || {};
  const loc = o.location;
  const hour = Number(o.time ?? 10);
  const hours = o.forecast ? hoursForDay(o.forecast, o.date).filter((h) => h.hour >= 6 && h.hour <= 21) : [];
  const gLevel = windLevel(w.gusts);
  const late = w.sunset && `${String(hour).padStart(2, '0')}:00` >= w.sunset;
  const strip = hours.length ? `<div class="hours" role="list">${hours.map((h) => `<button class="hour ${windLevel(h.gusts)} ${h.hour === hour ? 'on' : ''}" data-action="pick-hour" data-hour="${h.hour}">
      <span class="h">${h.hour}\u00a0h</span><strong>${Math.round(h.gusts ?? 0)}</strong><span class="u">rafales</span><span class="small">${Math.round(h.wind ?? 0)} · ${h.rainProb ?? 0}\u00a0%</span></button>`).join('')}</div>
      <p class="muted small">Touchez une heure pour l’heure prévue du vol. Rafales et vent en km/h, risque de pluie en %.</p>`
    : o.forecast ? '<p class="muted">Pas de prévision pour cette date (Open-Meteo prévoit 16 jours à l’avance).</p>' : '';
  return `<div class="card panel">
    <div class="row gap wrap between">
      <label class="field inline"><span>Heure prévue</span><select data-scope="outing" data-field="time" data-rerender="1">${Array.from({ length: 16 }, (_, k) => k + 6).map((h) => `<option value="${h}" ${h === hour ? 'selected' : ''}>${h}\u00a0h</option>`).join('')}</select></label>
      ${loc ? `<button class="btn primary" data-action="weather-refresh">${busy === 'weather' ? 'Chargement…' : 'Actualiser la météo'}</button>` : `<a class="btn ghost" href="${stepHref(o, 'prep', 'place')}">Choisir d’abord le lieu</a>`}
    </div>
    ${strip}
    <div class="stats-grid">
      ${stat('Vent', w.wind !== '' && w.wind != null ? `${w.wind}\u00a0km/h${w.dir ? ` ${esc(w.dir)}` : ''}` : '—')}
      ${stat('Rafales', w.gusts !== '' && w.gusts != null ? `${w.gusts}\u00a0km/h` : '—', gLevel === 'bad' ? 'bad' : gLevel === 'watch' ? 'warn' : 'ok')}
      ${w.wind120 !== '' && w.wind120 != null ? stat('Vent à 120\u00a0m', `${w.wind120}\u00a0km/h`, windLevel(w.wind120) === 'bad' ? 'bad' : '') : ''}
      ${stat('Pluie', w.rain !== '' && w.rain != null ? `${w.rain}\u00a0mm${w.rainProb !== '' && w.rainProb != null ? ` · ${w.rainProb}\u00a0%` : ''}` : '—', Number(w.rainProb) >= 40 ? 'warn' : '')}
      ${stat('Température', w.temp !== '' && w.temp != null ? `${w.temp}\u00a0°C` : '—', w.temp !== '' && w.temp != null && Number(w.temp) < 8 ? 'warn' : '')}
      ${stat('Soleil', w.sunset ? `${w.sunrise ? `${esc(w.sunrise)} – ` : ''}${esc(w.sunset)}` : '—', late ? 'bad' : '')}
    </div>
    ${gLevel === 'bad' ? `<p class="warn-line">${icon('alert')} Rafales au-delà de ${MAX_GUSTS_KMH}\u00a0km/h : le Mini 5 Pro n’est plus garanti stable.</p>` : ''}
    ${late ? `<p class="warn-line">${icon('alert')} Heure prévue après le coucher du soleil : vol de nuit interdit sans dérogation.</p>` : ''}
    <details class="manual"><summary>Saisie manuelle</summary>
      <div class="wx">
        <label class="wx-cell"><span>Vent km/h</span><input type="number" inputmode="decimal" data-scope="weather" data-field="wind" value="${esc(w.wind ?? '')}"></label>
        <label class="wx-cell"><span>Rafales km/h</span><input type="number" inputmode="decimal" data-scope="weather" data-field="gusts" value="${esc(w.gusts ?? '')}"></label>
        <label class="wx-cell"><span>Pluie mm</span><input type="number" inputmode="decimal" data-scope="weather" data-field="rain" value="${esc(w.rain ?? '')}"></label>
        <label class="wx-cell"><span>Temp. °C</span><input type="number" inputmode="decimal" data-scope="weather" data-field="temp" value="${esc(w.temp ?? '')}"></label>
        <label class="wx-cell"><span>Coucher du soleil</span><input type="time" data-scope="weather" data-field="sunset" value="${esc(w.sunset ?? '')}"></label>
      </div>
    </details>
    ${o.forecast ? `<p class="muted small">Prévisions Open-Meteo du ${esc(new Date(o.forecast.fetchedAt).toLocaleString('fr-FR'))}, gardées pour le terrain hors ligne.</p>` : ''}
  </div>`;
}

function panelGear(o) {
  const t = o.transport || S().settings.defaultTransport || 'voiture';
  const n = S().batteries.filter((b) => !b.retired && (!b.droneId || b.droneId === o.droneId)).length;
  return `<div class="card panel">
    <p class="muted">Comment vous déplacez-vous ? La liste s’adapte.</p>
    <div class="choice three">${TRANSPORTS.map((x) => `<button class="opt-card ${t === x.id ? 'on' : ''}" data-action="transport" data-value="${x.id}" aria-pressed="${t === x.id}"><span class="radio"></span><strong>${x.label}</strong></button>`).join('')}</div>
    <p class="muted small">${n} batterie${n > 1 ? 's' : ''} active${n > 1 ? 's' : ''} dans votre flotte. Les items froid et pluie apparaissent selon la météo prévue.</p>
  </div>`;
}

function panelMission(o) {
  return `<div class="card panel">
    <div class="form two">
      <label class="field"><span>Lieu</span><input data-scope="outing" data-field="place" value="${esc(o.place || '')}"></label>
      <label class="field"><span>Date</span><input type="date" data-scope="outing" data-field="date" data-rerender="1" value="${esc(o.date || '')}"></label>
      <label class="field full"><span>Objectif vidéo</span><input data-scope="outing" data-field="purpose" value="${esc(o.purpose || '')}"></label>
      <label class="field full"><span>Batterie prévue</span><select data-scope="outing" data-field="battery" data-rerender="1">
        <option value="" ${!o.battery ? 'selected' : ''}>À confirmer sur site</option>
        <option value="standard" ${o.battery === 'standard' ? 'selected' : ''}>Standard (reste C0)</option>
        <option value="plus" ${o.battery === 'plus' ? 'selected' : ''}>Plus (perd la classe C0)</option>
      </select></label>
    </div>
    <h3 class="sub">Plans à tourner</h3>
    ${shotList(o, true)}
  </div>`;
}

function panelBattery(o) {
  const lost = classLost(droneById(o.droneId), o);
  return `<section class="card question ${o.battery ? '' : 'pending'}">
    <h3>Quelle batterie est montée ?</h3>
    <div class="choice">
      <button class="opt-card ${o.battery === 'standard' ? 'on' : ''}" data-action="battery" data-value="standard" aria-pressed="${o.battery === 'standard'}">
        <span class="radio"></span><strong>Standard</strong><span class="small">Reste C0 · vol ${esc(o.subcategory || 'A1')}</span>
      </button>
      <button class="opt-card warn ${o.battery === 'plus' ? 'on' : ''}" data-action="battery" data-value="plus" aria-pressed="${o.battery === 'plus'}">
        <span class="radio"></span><strong>Plus</strong><span class="small">Perd la classe C0 · conditions A3</span>
      </button>
    </div>
    ${lost ? `<p class="warn-line">${icon('alert')} Batterie Plus : vol en conditions A3. Aucune personne survolée, 150\u00a0m des zones habitées, formation A1/A3 obligatoire.</p>` : ''}
  </section>`;
}

function panelNow(o) {
  const n = o.siteWeather;
  const w = o.weather || {};
  return `<div class="card panel">
    <div class="row gap wrap between">
      <strong>Conditions sur place</strong>
      <button class="btn primary" data-action="now-refresh">${busy === 'now' ? 'Mesure…' : 'Météo actuelle'}</button>
    </div>
    ${n ? `<div class="stats-grid">
      ${stat('Vent', `${Math.round(n.wind)}\u00a0km/h ${esc(n.dir || '')}`)}
      ${stat('Rafales', `${Math.round(n.gusts)}\u00a0km/h`, windLevel(n.gusts) === 'bad' ? 'bad' : windLevel(n.gusts) === 'watch' ? 'warn' : 'ok')}
      ${stat('Température', `${n.temp}\u00a0°C`, Number(n.temp) < 8 ? 'warn' : '')}
      ${stat('Pluie', `${n.rain}\u00a0mm`, Number(n.rain) > 0 ? 'warn' : '')}
    </div>
    <p class="muted small">Relevé à ${esc(fmtTime(n.at))} (modèle Open-Meteo).${w.sunset ? ` Coucher du soleil ${esc(w.sunset)}.` : ''}</p>
    ${windLevel(n.gusts) === 'bad' ? `<p class="warn-line">${icon('alert')} Rafales trop fortes pour le Mini 5 Pro : reportez le vol.</p>` : ''}`
    : `<p class="muted small">Utilise votre position GPS, ou le lieu choisi en préparation.${w.sunset ? ` Coucher du soleil ${esc(w.sunset)}.` : ''}</p>`}
  </div>
  <div class="card panel">
    <div class="row gap wrap between">
      <strong>Zone à l’endroit exact du décollage</strong>
      <button class="btn primary" data-action="zone-here">${busy === 'zone' ? 'Vérification…' : 'Vérifier ici (GPS)'}</button>
    </div>
    ${o.siteZones && o.location ? `<p class="small">${distanceM(o.location, o.siteZones) <= 50 ? `${icon('check')} Vous êtes au point prévu (à ${distanceM(o.location, o.siteZones)}\u00a0m).` : `${icon('alert')} Vous êtes à ${distanceM(o.location, o.siteZones)}\u00a0m du point prévu en préparation : la zone ci-dessous est celle de votre position réelle.`}</p>` : ''}
    ${o.siteZones ? zoneBlock(o.siteZones, o.relief) : o.zones ? `<p class="muted small">En préparation : ${recommendedHeight(o.relief, o.zones).value}\u00a0m max au lieu choisi. Vérifiez à votre position réelle.</p>` : '<p class="muted small">Interroge la carte officielle des restrictions à votre position.</p>'}
  </div>`;
}

function panelSummary(o) {
  const sum = outingSummary(o);
  const bats = Object.entries(sum.batteryUse).map(([id, k]) => {
    const b = batteryById(id);
    return b ? `<div class="row between"><span>${esc(b.label)}</span><span class="muted">${b.cycles} → ${b.cycles + k} cycles</span></div>` : '';
  }).join('');
  return `<div class="cols">
    <section class="card">
      <div class="stats">
        <div><span class="muted small">Vols</span><strong>${sum.flights}</strong></div>
        <div><span class="muted small">Temps de vol</span><strong>${fmtMinutes(sum.totalMs)}</strong></div>
        <div><span class="muted small">Alertes</span><strong>${sum.alerts}</strong></div>
      </div>
      ${sum.shotsTotal ? `<p class="muted small">Plans tournés : ${sum.shotsDone} sur ${sum.shotsTotal}</p>` : ''}
      <label class="field"><span>Notes de fin de sortie</span><textarea rows="2" data-scope="outing" data-field="notes">${esc(o.notes || '')}</textarea></label>
      <a class="btn ghost small" href="#/carnet/${o.id}">Aperçu du compte rendu</a>
    </section>
    ${bats ? `<section class="card"><h3>Batteries mises à jour à la clôture</h3><div class="stack-s">${bats}</div></section>` : ''}
    <section class="card">
      <div class="row between wrap gap"><h3>Données de vol AirData</h3>${airdataButton(o.id)}</div>
      ${(o.logs || []).length ? logsBlock(o) : '<p class="muted small">Après la synchronisation de DJI Fly avec AirData, importez ici le fichier CSV de chaque vol : durée, hauteur max, batterie et trace s’ajoutent au compte rendu.</p>'}
    </section>
  </div>`;
}

const PANELS = { place: panelPlace, weather: panelWeather, gear: panelGear, mission: panelMission, battery: panelBattery, now: panelNow, summary: panelSummary };

/** Reporte la prévision de l'heure choisie dans la fiche météo de la sortie. */
function applyForecast(o) {
  if (!o.forecast) return;
  const w = weatherAt(o.forecast, o.date, o.time ?? 10);
  if (w) o.weather = { ...(o.weather || {}), ...w, source: 'Open-Meteo' };
}

async function loadPlaceData(o) {
  const loc = o.location;
  busy = 'place';
  rerender();
  const [relief, forecast, zones] = await Promise.allSettled([fetchRelief(loc.lat, loc.lon), fetchForecast(loc.lat, loc.lon), fetchZones(loc.lat, loc.lon)]);
  busy = '';
  update(() => {
    if (relief.status === 'fulfilled' && relief.value) o.relief = relief.value;
    o.zones = zones.status === 'fulfilled' ? zones.value : null;
    if (forecast.status === 'fulfilled') { o.forecast = forecast.value; applyForecast(o); }
  });
  if (relief.status === 'rejected' && forecast.status === 'rejected') toast('Pas de réseau : relief et météo non récupérés', 'warn');
  else if (zones.status === 'rejected') toast('Zone réglementaire non récupérée : vérifiez sur Géoportail', 'warn');
  else toast('Zone, relief et météo récupérés', 'ok');
}

function shotList(o, editable) {
  const shots = o.shots || [];
  return `<div class="tiles shots">
    ${shots.map((sh) => `<div class="tile ${sh.done ? 'done' : 'todo'}">
      <button class="tile-main" data-action="shot" data-shot="${esc(sh.id)}" aria-pressed="${sh.done ? 'true' : 'false'}">
        <span class="tile-top"><span class="tile-state">${sh.done ? icon('check') : ''}</span><span class="tile-status">${sh.done ? 'Tourné' : 'À tourner'}</span></span>
        <span class="tile-label">${esc(sh.label)}</span>
      </button>
      ${editable ? `<div class="tile-tools"><button class="mini" data-action="del-shot" data-shot="${esc(sh.id)}" aria-label="Supprimer le plan">${icon('trash')}</button></div>` : ''}
    </div>`).join('')}
  </div>
  ${editable ? `<button class="btn ghost small" data-action="add-shot">${icon('plus')} Ajouter un plan</button>` : ''}`;
}

function viewFlight(o) {
  const st = S();
  const f = activeFlight(o);
  const flights = o.flights || [];
  const alertMin = Number(st.settings.batteryAlertMin) || 20;
  const header = `<header class="page-head">
      <a class="back" href="${phaseHref(o, 'site')}">${icon('back')} Sur site</a>
      <div class="row between"><p class="eyebrow">Phase 3 sur 4 · ${f ? `vol ${flights.indexOf(f) + 1}` : `${flights.length} vol${flights.length > 1 ? 's' : ''}`}</p>${f ? '<span class="tag live">EN VOL</span>' : ''}</div>
      ${f ? '' : '<h1>En vol</h1>'}
      ${f ? '' : progressBar(o, 'flight')}
    </header>`;
  const remind = `<div class="chips">${FLIGHT_REMINDERS.map((r) => `<span class="chip">${esc(r)}</span>`).join('')}${effectiveSubcat(droneById(o.droneId), o) === 'A3' ? '<span class="chip warn">Conditions A3</span>' : ''}</div>`;
  const journal = (fl) => {
    const evs = [...(fl.events || [])].reverse();
    const lines = [
      ...(fl.landing ? [{ at: fl.landing, text: `Atterrissage${fl.remaining ? ` · batterie à ${fl.remaining} %` : ''}` }] : []),
      ...evs.map((e) => ({ at: e.at, text: eventText(e), alert: EVENT_TYPES.find((t) => t.id === e.type)?.alert })),
      { at: fl.takeoff, text: `Décollage · batterie ${batteryById(fl.batteryId)?.label || '?'}` },
    ];
    return lines.map((l) => `<li class="${l.alert ? 'alert' : ''}"><time>${esc(fmtTime(l.at))}</time><span>${esc(l.text)}</span></li>`).join('');
  };

  if (f) {
    const bat = batteryById(f.batteryId);
    return `${header}
      <div class="flight">
        <div class="chrono" id="chrono" data-takeoff="${esc(f.takeoff)}" data-alert="${alertMin}">${fmtDuration(flightDuration(f))}</div>
        <p class="muted center">Batterie ${esc(bat?.label || '?')} · alerte à ${alertMin}:00</p>
        ${remind}
        <div class="events">${EVENT_TYPES.map((t) => `<button class="ev" data-action="event" data-type="${t.id}">${icon(t.icon)}<span>${esc(t.label)}</span></button>`).join('')}</div>
        <section class="card journal"><h3>Journal du vol</h3><ul>${journal(f)}</ul></section>
      </div>
      <footer class="sticky-foot"><button class="btn primary block big" data-action="land">Atterrissage</button></footer>`;
  }

  const bats = st.batteries.filter((b) => !b.retired && (!b.droneId || b.droneId === o.droneId));
  const used = new Set(flights.map((x) => x.batteryId));
  const suggested = bats.find((b) => !used.has(b.id)) || bats[0];
  const past = flights.map((fl, i) => `<section class="card journal">
      <div class="row between"><h3>Vol ${i + 1}</h3><span class="muted small">${fmtMinutes(flightDuration(fl))}</span></div>
      <ul>${journal(fl)}</ul>
    </section>`).join('');
  return `${header}
    ${remind}
    <section class="card">
      <h3>${flights.length ? 'Vol suivant' : 'Premier vol'}</h3>
      <label class="field"><span>Batterie montée</span><select id="takeoff-battery">${bats.map((b) => `<option value="${esc(b.id)}" ${b === suggested ? 'selected' : ''}>${esc(b.label)}${b.type === 'plus' ? ' (Plus)' : ''} · ${b.cycles} cycles${used.has(b.id) ? ' · déjà utilisée' : ''}</option>`).join('')}</select></label>
      <button class="btn primary block big" data-action="takeoff">Décoller</button>
    </section>
    ${(o.shots || []).length ? `<section class="card"><h3>Plans à tourner</h3>${shotList(o, false)}</section>` : ''}
    ${past}
    ${flights.length ? `<footer class="sticky-foot"><button class="btn ghost block" data-action="advance" data-phase="flight">Terminer les vols et clôturer</button></footer>` : ''}`;
}

function eventText(e) {
  const t = EVENT_TYPES.find((x) => x.id === e.type);
  const base = t ? t.label : e.type === 'incident' ? 'Incident' : e.type;
  if (e.type === 'wind') return `Vent fort signalé${e.note ? ` · ${e.note}` : ''}`;
  if (e.type === 'shot') return `Plan tourné${e.note ? ` : ${e.note}` : ''}`;
  if (e.type === 'note') return e.note || 'Note';
  return `${base}${e.note ? ` · ${e.note}` : ''}`;
}

function viewFleet() {
  const st = S();
  return `<header class="page-head"><h1>Flotte et batteries</h1></header>
    <div class="cols">
    ${st.drones.map((d) => `<section class="card form">
      <h3>${esc(d.model)}</h3>
      <div class="form two">
        <label class="field"><span>Modèle</span><input data-scope="drone" data-id="${esc(d.id)}" data-field="model" value="${esc(d.model)}"></label>
        <label class="field"><span>Classe</span><select data-scope="drone" data-id="${esc(d.id)}" data-field="droneClass">${['C0', 'C1', 'C2', 'C3', 'C4', 'Sans classe'].map((c) => `<option ${c === d.droneClass ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
        <label class="field"><span>Masse (g)</span><input type="number" inputmode="numeric" data-scope="drone" data-id="${esc(d.id)}" data-field="massG" value="${esc(d.massG)}"></label>
        <label class="field"><span>Version du firmware</span><input data-scope="drone" data-id="${esc(d.id)}" data-field="firmware" value="${esc(d.firmware || '')}" placeholder="Ex. 01.00.0300"></label>
      </div>
      <div class="row between wrap">
        <span class="muted small">Firmware vérifié : ${d.firmwareCheckedAt ? esc(fmtLongDate(d.firmwareCheckedAt.slice(0, 10))) : 'jamais'}</span>
        <button class="btn ghost small" data-action="fw-checked" data-id="${esc(d.id)}">${icon('check')} Vérifié aujourd'hui</button>
      </div>
      <label class="opt"><input type="checkbox" data-scope="drone" data-id="${esc(d.id)}" data-field="plusLosesClass" data-rerender="1" ${d.plusLosesClass ? 'checked' : ''}> <span>Perd sa classe avec la batterie Plus (Mini 5 Pro)</span></label>
      <p class="muted small">${Number(d.massG) >= 800 ? 'Plus de 800 g : enregistrement du drone et signalement électronique obligatoires, ajoutés aux checklists.' : 'Moins de 800 g : enregistrement du drone et signalement électronique non obligatoires, masqués.'}</p>
    </section>`).join('')}
    <section class="card">
      <h3>Batteries</h3>
      <div class="table">
        <div class="tr th"><span>Nom</span><span>Type</span><span>Cycles</span><span></span></div>
        ${st.batteries.map((b) => `<div class="tr ${b.retired ? 'retired' : ''}">
          <input aria-label="Nom" data-scope="battery" data-id="${esc(b.id)}" data-field="label" value="${esc(b.label)}">
          <select aria-label="Type" data-scope="battery" data-id="${esc(b.id)}" data-field="type"><option value="standard" ${b.type === 'standard' ? 'selected' : ''}>Standard</option><option value="plus" ${b.type === 'plus' ? 'selected' : ''}>Plus</option></select>
          <input aria-label="Cycles" type="number" inputmode="numeric" data-scope="battery" data-id="${esc(b.id)}" data-field="cycles" value="${esc(b.cycles)}">
          <button class="mini" data-action="retire" data-id="${esc(b.id)}">${b.retired ? 'Réactiver' : 'Retirer'}</button>
        </div>`).join('')}
      </div>
      <button class="btn ghost small" data-action="add-battery">${icon('plus')} Ajouter une batterie</button>
    </section>
    </div>`;
}

function airdataButton(outingId = '') {
  return `<span class="row gap wrap"><a class="btn ghost" href="https://app.airdata.com/" target="_blank" rel="noopener">${icon('link')} Mes vols sur AirData</a><label class="btn ghost file-btn">${icon('upload')} Importer des vols AirData<input type="file" accept=".csv,text/csv" multiple data-action-change="airdata" ${outingId ? `data-outing="${esc(outingId)}"` : ''} hidden></label></span>`;
}

/** Petite carte de la trace du vol (SVG, sans fond). */
function traceSvg(log) {
  const t = log.track || [];
  if (t.length < 2) return '';
  const lats = t.map((p) => p[0]);
  const lons = t.map((p) => p[1]);
  const k = Math.cos((lats[0] * Math.PI) / 180);
  const minX = Math.min(...lons) * k; const maxX = Math.max(...lons) * k;
  const minY = Math.min(...lats); const maxY = Math.max(...lats);
  const span = Math.max(maxX - minX, maxY - minY) || 1e-5;
  const pt = ([la, lo]) => `${(((lo * k - minX) / span) * 100 + 5).toFixed(1)},${((1 - (la - minY) / span) * 100 + 5).toFixed(1)}`;
  return `<svg class="trace" viewBox="0 0 110 110" role="img" aria-label="Trace du vol"><polyline points="${t.map(pt).join(' ')}" /><circle cx="${pt(t[0]).split(',')[0]}" cy="${pt(t[0]).split(',')[1]}" r="3" /></svg>`;
}

/** Détail des vols importés d'AirData, avec contrôle de la hauteur conseillée. */
function logsBlock(o) {
  const logs = o.logs || [];
  if (!logs.length) return '';
  const limit = o.location ? recommendedHeight(o.relief, o.zones).value : 120;
  const bats = S().batteries.filter((b) => !b.retired || logs.some((l) => l.batteryId === b.id));
  return logs.map((l, i) => {
    const over = l.maxHeightM > limit + 1;
    return `<div class="log-row">
      ${traceSvg(l)}
      <div class="log-txt">
        <strong>Vol ${i + 1} · ${esc(fmtTime(l.takeoffAt))} · ${fmtMinutes(l.durationMs)}</strong>
        <span class="small">Hauteur max ${l.maxHeightM}\u00a0m${over ? ` <em class="bad-txt">au-dessus de la limite conseillée (${limit}\u00a0m)</em>` : ''} · distance max ${l.maxDistanceM}\u00a0m · vitesse max ${l.maxSpeedKmh}\u00a0km/h</span>
        <span class="small muted">Batterie ${l.batteryStart ?? '?'} → ${l.batteryEnd ?? '?'}\u00a0%${l.maxBatteryTempC != null ? ` · ${l.maxBatteryTempC}\u00a0°C max` : ''}${l.photos ? ` · ${l.photos} photo${l.photos > 1 ? 's' : ''}` : ''}${l.videoMs ? ` · ${fmtMinutes(l.videoMs)} de vidéo` : ''} · source AirData</span>
        ${l.heightLimitSetM != null ? `<span class="small">Limite réglée dans DJI Fly : ${l.heightLimitSetM}\u00a0m${l.heightLimitSetM > limit ? ` <em class="bad-txt">supérieure à la limite conseillée (${limit}\u00a0m) : à baisser</em>` : ' ✓'}${l.rthHeightM != null ? ` · retour auto à ${l.rthHeightM}\u00a0m` : ''}</span>` : ''}
        <label class="log-bat small">Batterie utilisée <select data-action-change="log-battery" data-outing="${esc(o.id)}" data-log="${esc(l.id)}"><option value="">?</option>${bats.map((b) => `<option value="${esc(b.id)}" ${b.id === l.batteryId ? 'selected' : ''}>${esc(b.label)} · ${b.cycles} cycle${b.cycles > 1 ? 's' : ''}</option>`).join('')}</select>${l.cycleOn ? ' <span class="muted">cycle compté</span>' : ''}</label>
        ${l.messages && l.messages.length ? `<span class="small muted">Messages : ${esc(l.messages.slice(0, 4).join(' · '))}</span>` : ''}
      </div>
    </div>`;
  }).join('');
}

function viewLogbook() {
  const st = S();
  const done = st.outings.filter((o) => o.phase === 'done').sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const totals = done.reduce((acc, o) => {
    const s = outingSummary(o);
    acc.flights += s.flights;
    acc.ms += s.totalMs;
    return acc;
  }, { flights: 0, ms: 0 });
  return `<header class="page-head"><div class="row between wrap gap"><h1>Carnet de vol</h1>${airdataButton()}</div>
      <p class="muted small">Importez les fichiers CSV de vos vols AirData : chacun est rattaché à la sortie du même jour.</p></header>
    <section class="card"><div class="stats">
      <div><span class="muted small">Sorties</span><strong>${done.length}</strong></div>
      <div><span class="muted small">Vols</span><strong>${totals.flights}</strong></div>
      <div><span class="muted small">Temps de vol</span><strong>${fmtMinutes(totals.ms)}</strong></div>
    </div></section>
    <div class="stack">${done.length ? done.map((o) => {
      const s = outingSummary(o);
      return `<a class="card outing-row" href="#/carnet/${o.id}">
        <div class="row between"><strong>${esc(o.place || 'Sans lieu')}</strong><span class="muted small">${esc(fmtDate(o.date))}</span></div>
        <span class="muted small">${s.flights} vol${s.flights > 1 ? 's' : ''} · ${fmtMinutes(s.totalMs)} · ${s.alerts} alerte${s.alerts > 1 ? 's' : ''}</span>
      </a>`;
    }).join('') : emptyState('Aucune sortie clôturée pour l’instant.')}</div>`;
}

function viewReport(o) {
  const st = S();
  const drone = droneById(o.droneId);
  const sum = outingSummary(o);
  const phaseBlock = (phase) => {
    const items = sectionsFor(phase, drone, o, st.customItems).flatMap((s) => s.items);
    const rows = items.map((it) => {
      const c = (o.checks && o.checks[it.id]) || {};
      const status = c.checked ? `✓ ${fmtTime(c.at)}` : c.na ? `N/A${c.reason ? ` : ${c.reason}` : ''}` : '—';
      return `<tr><td>${esc(it.label)}${it.blocking ? ' <em>(bloquant)</em>' : ''}</td><td>${esc(status)}</td></tr>`;
    }).join('');
    return `<h3>${esc(PHASES.find((p) => p.id === phase).label)}</h3><table class="rep">${rows}</table>`;
  };
  const flights = (o.flights || []).map((f, i) => `<h4>Vol ${i + 1} · batterie ${esc(batteryById(f.batteryId)?.label || '?')} · ${esc(fmtTime(f.takeoff))} → ${esc(fmtTime(f.landing))} (${fmtMinutes(flightDuration(f))})${f.remaining ? ` · reste ${esc(f.remaining)} %` : ''}</h4>
      ${(f.events || []).length ? `<ul>${f.events.map((e) => `<li>${esc(fmtTime(e.at))} · ${esc(eventText(e))}</li>`).join('')}</ul>` : '<p class="muted small">Aucun événement.</p>'}`).join('');
  const w = o.weather || {};
  return `<header class="page-head no-print">
      <a class="back" href="${o.phase === 'done' ? '#/carnet' : phaseHref(o, o.phase)}">${icon('back')} ${o.phase === 'done' ? 'Carnet de vol' : 'Retour'}</a>
      <div class="row between wrap"><h1>Compte rendu</h1><button class="btn primary" data-action="print">${icon('print')} Exporter en PDF</button></div>
    </header>
    <article class="card report">
      <h2>${esc(o.place || 'Sans lieu')} · ${esc(fmtLongDate(o.date))}</h2>
      <p>${esc([st.pilot.name, st.pilot.operatorNumber && `exploitant ${st.pilot.operatorNumber}`].filter(Boolean).join(' · '))}</p>
      <p>${esc([drone?.model, drone?.droneClass, `batterie ${o.battery || '?'}`, `vol en ${effectiveSubcat(drone, o)}`].filter(Boolean).join(' · '))}</p>
      ${o.purpose ? `<p>Objectif : ${esc(o.purpose)}</p>` : ''}
      <p>Météo prévue : vent ${esc(w.wind ?? '?')} km/h, rafales ${esc(w.gusts ?? '?')} km/h, pluie ${esc(w.rain ?? '?')} mm${w.temp ? `, ${esc(w.temp)} °C` : ''}${w.sunset ? `, coucher du soleil ${esc(w.sunset)}` : ''}</p>
      <p><strong>${sum.flights} vol${sum.flights > 1 ? 's' : ''} · ${fmtMinutes(sum.totalMs)} · ${sum.alerts} alerte${sum.alerts > 1 ? 's' : ''}</strong>${sum.shotsTotal ? ` · plans tournés ${sum.shotsDone}/${sum.shotsTotal}` : ''}</p>
      ${o.notes ? `<p>Notes : ${esc(o.notes)}</p>` : ''}
      <h3>Vols et événements</h3>
      ${flights || ((o.logs || []).length ? '' : '<p class="muted">Aucun vol enregistré.</p>')}
      ${(o.logs || []).length ? `<h3>Données de vol AirData</h3>${logsBlock(o)}` : ''}
      <p class="no-print">${airdataButton(o.id)}</p>
      ${(o.shots || []).length ? `<h3>Plans</h3><ul>${o.shots.map((s) => `<li>${s.done ? '✓' : '○'} ${esc(s.label)}</li>`).join('')}</ul>` : ''}
      ${['prep', 'site', 'closing'].map(phaseBlock).join('')}
      <p class="muted small">Généré par Drone Checklist le ${esc(new Date().toLocaleString('fr-FR'))}${o.closedAt ? ` · sortie clôturée le ${esc(new Date(o.closedAt).toLocaleString('fr-FR'))}` : ''}.</p>
    </article>`;
}

/** Carte « Synchronisation Dropbox » des réglages. */
function syncCard() {
  const s = syncInfo();
  const when = s.lastSyncAt ? new Date(s.lastSyncAt).toLocaleString('fr-FR') : 'jamais';
  return `<section class="card form" id="sync-card">
    <h3>Synchronisation iPad · iPhone · PC (Dropbox)</h3>
    ${s.connected ? `<p class="sync-state ok">${icon('check')} Connecté à Dropbox. Les appareils connectés se mettent à jour tout seuls.</p>
      <p class="muted small">Dernier échange : ${esc(when)}${s.busy ? ' · synchronisation en cours…' : ''}</p>
      ${s.error ? `<p class="warn-line">${icon('alert')} ${esc(s.error)}</p>` : ''}
      <div class="row gap wrap">
        <button class="btn primary" data-action="sync-now">${s.busy ? 'Synchronisation…' : 'Synchroniser maintenant'}</button>
        <button class="btn ghost" data-action="sync-disconnect">Déconnecter cet appareil</button>
      </div>`
    : `<p class="muted">Connectez Dropbox sur chaque appareil : vos sorties, votre flotte et vos réglages seront les mêmes partout, et se mettent à jour à l’ouverture et après chaque modification.</p>
      <label class="field"><span>Clé de l’app Dropbox (App key)</span><input id="sync-key" value="${esc(s.appKey)}" placeholder="ex. abcd1234efgh567" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
      ${s.error ? `<p class="warn-line">${icon('alert')} ${esc(s.error)}</p>` : ''}
      <button class="btn primary" data-action="sync-connect">Connecter Dropbox</button>
      <p class="muted small">Les données vont dans Dropbox › Applications › (nom de l’app). Le jeton d’accès reste sur cet appareil.</p>`}
  </section>`;
}

function viewSettings() {
  const st = S();
  const p = st.pilot;
  const field = (f, label, type = 'text', ph = '') => `<label class="field"><span>${label}</span><input type="${type}" data-scope="pilot" data-field="${f}" value="${esc(p[f] || '')}" placeholder="${esc(ph)}"></label>`;
  const custom = st.customItems;
  return `<header class="page-head"><h1>Réglages</h1><p class="muted small">Version de l’app : <span id="app-version">${esc(appVersion || '…')}</span> · <button class="linkish" data-action="force-update">Rechercher une mise à jour</button></p></header>
    <div class="cols">
    <section class="card form">
      <h3>Profil pilote</h3>
      ${field('name', 'Nom')}
      ${field('operatorNumber', 'Numéro d’exploitant AlphaTango', 'text', 'FRA…')}
      <div class="form two">
        ${field('operatorRegisteredAt', 'Exploitant enregistré le', 'date')}
        ${field('operatorExpiry', 'Enregistrement valable jusqu’au', 'date')}
      </div>
      ${field('pilotId', 'Numéro de télépilote (attestation A1/A3)', 'text', 'FRA-RP-…')}
      <div class="form two">
        ${field('trainingExpiry', 'Attestation A1/A3 valable jusqu’au', 'date')}
        ${field('insuranceExpiry', 'Assurance RC valable jusqu’au', 'date')}
      </div>
      ${field('insuranceCompany', 'Assureur et numéro de contrat')}
      <a class="btn ghost small" href="#/echeances">${icon('clock')} Voir l’échéancier et les alertes</a>
      <label class="field"><span>Justificatifs (dans Dropbox)</span><input data-scope="pilot" data-field="docsFolder" value="${esc(p.docsFolder || '')}"></label>
      <p class="muted small">${icon('folder')} L’app ne copie pas vos documents officiels : elle indique seulement où les trouver.</p>
      <p class="muted small"><a href="${LINKS.alphatango}" target="_blank" rel="noopener">AlphaTango</a> · <a href="${LINKS.fox}" target="_blank" rel="noopener">Formation Fox AlphaTango</a> · <a href="${LINKS.ministere}" target="_blank" rel="noopener">Règles de la catégorie ouverte</a></p>
    </section>

    ${syncCard()}

    <section class="card form">
      <h3>Sauvegarde vers Dropbox</h3>
      <p class="muted">Les données restent sur cet appareil. Pour les garder en sécurité ou les passer du PC à l’iPhone, exportez un fichier dans votre dossier Dropbox, puis importez-le sur l’autre appareil.</p>
      <p class="muted small">Dernière sauvegarde : ${st.lastBackupAt ? esc(new Date(st.lastBackupAt).toLocaleString('fr-FR')) : 'jamais'}</p>
      <div class="row gap wrap">
        <button class="btn primary" data-action="export">${icon('download')} Exporter une sauvegarde</button>
        <label class="btn ghost file-btn">${icon('upload')} Importer une sauvegarde<input type="file" accept="application/json,.json" data-action-change="import" hidden></label>
      </div>
      <p class="muted small">iPhone et iPad : « Exporter » ouvre le partage, choisissez « Enregistrer dans Fichiers » puis Dropbox. PC : le fichier arrive dans Téléchargements, déplacez-le dans Dropbox.</p>
    </section>

    <section class="card form">
      <h3>Vol</h3>
      <label class="field"><span>Alerte batterie après (minutes)</span><input type="number" inputmode="numeric" data-scope="settings" data-field="batteryAlertMin" value="${esc(st.settings.batteryAlertMin)}"></label>
      <label class="field"><span>Signaler une batterie à partir de (cycles)</span><input type="number" inputmode="numeric" data-scope="settings" data-field="batteryCycleWarn" value="${esc(st.settings.batteryCycleWarn)}"></label>
    </section>

    <section class="card form">
      <h3>Mes items de checklist</h3>
      <p class="muted small">Rangés dans l’étape et la famille choisies. Vous pouvez aussi en ajouter depuis chaque étape de la checklist (bouton en bas de page).</p>
      ${custom.length ? custom.map((c) => `<div class="row between item-custom"><span>${esc(c.label)} <span class="muted small">· ${esc(PHASES.find((p2) => p2.id === c.phase)?.short || c.phase)}${c.section ? ` › ${esc(CHECKLISTS[c.phase]?.find((x) => x.id === c.section)?.title || '')}` : ''}${c.group ? ` › ${esc(c.group)}` : ''}${c.blocking ? ' · bloquant' : ''}</span></span><button class="mini" data-action="del-custom" data-id="${esc(c.id)}" aria-label="Supprimer">${icon('trash')}</button></div>`).join('') : '<p class="muted">Aucun item personnel.</p>'}
      <button class="btn ghost small" data-action="add-custom">${icon('plus')} Ajouter un item</button>
    </section>

    <section class="card form">
      <h3>Données</h3>
      <p class="muted small">Le contenu réglementaire des checklists date de décembre 2026. Les règles évoluent : revérifiez-les sur le site du ministère.</p>
      <button class="btn danger-ghost small" data-action="reset">Effacer toutes les données de cet appareil</button>
    </section>
    </div>`;
}

const STATUS_LABEL = { ok: 'Valide', soon: 'Bientôt', expired: 'Expirée', missing: 'À renseigner' };

function fmtShortDate(isoDay) {
  const [y, m, d] = isoDay.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

function viewDeadlines() {
  const st = S();
  const list = deadlines(st);
  const row = (d) => `<div class="dl ${d.status}">
      <div class="dl-main">
        <strong>${esc(d.label)}</strong>
        ${d.detail ? `<span class="muted small">${esc(d.detail)}</span>` : ''}
        <span class="small">${d.date ? `Valable jusqu’au ${esc(fmtLongDate(d.date))} · ` : ''}${esc(deadlineText(d))} · alerte ${d.warnDays} jours avant</span>
      </div>
      <div class="dl-side">
        <span class="dl-badge ${d.status}">${STATUS_LABEL[d.status]}</span>
        ${d.custom ? `<button class="mini" data-action="del-deadline" data-id="${esc(d.id)}" aria-label="Supprimer">${icon('trash')}</button>` : ''}
      </div>
    </div>`;
  const hasDates = list.some((d) => d.date);
  return `<header class="page-head">
      <a class="back" href="#/reglages">${icon('back')} Réglages</a>
      <h1>Échéancier</h1>
      <p class="muted">Les alertes s’affichent sur l’accueil avant chaque échéance. Pour être prévenu même app fermée, ajoutez les échéances à votre calendrier.</p>
    </header>
    <section class="card dl-list">${list.map(row).join('')}</section>
    <div class="row gap wrap actions-row">
      <button class="btn primary" data-action="ics" ${hasDates ? '' : 'disabled'}>${icon('clock')} Ajouter à mon calendrier</button>
      <button class="btn ghost" data-action="add-deadline">${icon('plus')} Autre échéance</button>
      <a class="btn ghost" href="#/reglages">${icon('pen')} Modifier les dates</a>
    </div>
    <p class="muted small">Le calendrier reçoit un événement à chaque date de fin de validité, avec des alertes 90, 30 et 7 jours avant (45, 30 et 7 pour l’assurance). Après un renouvellement, changez la date dans Réglages et ajoutez de nouveau au calendrier.</p>`;
}

function viewNotFound() {
  return emptyState('Page introuvable.', '<a class="btn primary" href="#/">Accueil</a>');
}

// ---------- Routeur ----------

let chronoTimer = null;
let wakeLock = null;

function route() {
  const parts = (location.hash.replace(/^#\/?/, '') || '').split('/').filter(Boolean);
  const [a, b, c, d] = parts;
  let html;
  let nav = a || 'accueil';
  if (!a) html = viewHome();
  else if (a === 'sorties') html = viewOutings();
  else if (a === 'sortie' && b === 'nouvelle') { html = viewNewOuting(); nav = 'sorties'; }
  else if (a === 'sortie' && b) {
    nav = 'sorties';
    const o = outingById(b);
    if (!o) html = viewNotFound();
    else if (o.phase === 'done') { location.replace(`#/carnet/${o.id}`); return; }
    else {
      const phase = PHASE_IDS.includes(c) ? c : o.phase;
      // Pas d'accès à une étape plus avancée que celle atteinte.
      if (phaseIndex(phase) > phaseIndex(o.phase)) { location.replace(phaseHref(o, o.phase)); return; }
      html = phase === 'flight' ? viewFlight(o) : viewPhase(o, phase, d);
      document.body.dataset.phase = phase;
    }
  } else if (a === 'flotte') html = viewFleet();
  else if (a === 'carnet' && b) { nav = 'carnet'; const o = outingById(b); html = o ? viewReport(o) : viewNotFound(); }
  else if (a === 'carnet') html = viewLogbook();
  else if (a === 'reglages') html = viewSettings();
  else if (a === 'echeances') { html = viewDeadlines(); nav = 'echeances'; }
  else html = viewNotFound();

  const sameRoute = view.dataset.route === location.hash;
  const y = window.scrollY;
  view.innerHTML = html;
  view.dataset.route = location.hash;
  if (sameRoute) window.scrollTo(0, y);
  else window.scrollTo(0, 0);

  if (!(a === 'sortie' && b && b !== 'nouvelle')) delete document.body.dataset.phase;
  document.querySelectorAll('[data-nav]').forEach((el) => el.classList.toggle('active', el.dataset.nav === nav));
  document.body.classList.toggle('has-foot', Boolean(view.querySelector('.sticky-foot')));
  view.classList.toggle('only-todo', onlyTodo);
  setupChrono();
  autoSearchPlace();
  autoZones();
  attachMap();
}

// Sorties créées avant le relevé des zones : on interroge la carte officielle toute seule.
const zonesTried = new Set();
function autoZones() {
  const o = currentRouteOuting();
  if (!location.hash.startsWith('#/sortie/') || !o || !o.location || o.zones || zonesTried.has(o.id) || busy || !navigator.onLine) return;
  zonesTried.add(o.id);
  busy = 'zones'; rerender();
  fetchZones(o.location.lat, o.location.lon).then((z) => {
    busy = '';
    update(() => { o.zones = z; });
    toast(`Zone vérifiée : ${recommendedHeight(o.relief, z).value} m max`, 'ok');
  }).catch(() => { busy = ''; rerender(); });
}

// À la première ouverture de l'étape Lieu, on cherche tout seul le nom saisi à la création.
const autoSearched = new Set();
function autoSearchPlace() {
  const form = view.querySelector('[data-form="place-search"]');
  const o = currentRouteOuting();
  if (!form || !o || o.location || !o.place || autoSearched.has(o.id) || busy) return;
  autoSearched.add(o.id);
  form.requestSubmit();
}

function rerender() {
  route();
}

// ---------- Chrono de vol ----------

function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.35, 0.7].forEach((t) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.3, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.25);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + t);
      o.stop(ctx.currentTime + t + 0.3);
    });
  } catch (e) { /* pas de son disponible */ }
  if (navigator.vibrate) navigator.vibrate([300, 150, 300]);
}

async function keepAwake(on) {
  try {
    if (on && !wakeLock && navigator.wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!on && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch (e) { /* non pris en charge */ }
}

function setupChrono() {
  clearInterval(chronoTimer);
  const el = document.getElementById('chrono');
  keepAwake(Boolean(el));
  if (!el) return;
  const t0 = new Date(el.dataset.takeoff).getTime();
  const alertMs = Number(el.dataset.alert) * 60000;
  const tick = () => {
    const ms = Date.now() - t0;
    el.textContent = fmtDuration(ms);
    const over = ms >= alertMs;
    el.classList.toggle('over', over);
    const id = location.hash.split('/')[2];
    const o = outingById(id);
    const f = o && activeFlight(o);
    if (over && f && !f.alerted) {
      update(() => { f.alerted = true; });
      beep();
      toast('Temps de batterie atteint : pensez à rentrer', 'warn');
    }
  };
  tick();
  chronoTimer = setInterval(tick, 500);
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && document.getElementById('chrono')) keepAwake(true);
});

// ---------- Actions ----------

function currentRouteOuting() {
  const [a, b] = location.hash.replace(/^#\/?/, '').split('/');
  return a === 'sortie' || a === 'carnet' ? outingById(b) : null;
}

const actions = {
  async 'place-gps'() {
    const o = currentRouteOuting();
    busy = 'gps'; rerender();
    try {
      const pos = await gpsPosition();
      const name = (await reverseName(pos.lat, pos.lon)) || 'Ma position';
      busy = '';
      placeResults = null;
      setTakeoff(o, { name, detail: 'Position GPS', lat: pos.lat, lon: pos.lon });
    } catch (e) {
      busy = ''; rerender();
      toast(e.message, 'warn');
    }
  },
  'pick-place'(el) {
    const o = currentRouteOuting();
    const p = placeResults && placeResults[Number(el.dataset.idx)];
    if (!p) return;
    setTakeoff(o, { name: p.name, detail: p.detail, lat: p.lat, lon: p.lon, elevation: p.elevation });
  },
  async 'map-confirm'() {
    const o = currentRouteOuting();
    const p = pendingPoint;
    if (!o || !p) return;
    busy = 'place'; rerender();
    const name = (await reverseName(p.lat, p.lon)) || `Point ${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}`;
    busy = '';
    setTakeoff(o, { name, detail: 'Point choisi sur la carte', lat: p.lat, lon: p.lon });
  },
  'map-retry'() {
    rerender();
  },
  'map-cancel'() {
    pendingPoint = null;
    rerender();
  },
  'map-base'(el) {
    setBase(el.dataset.value);
    rerender();
  },
  async 'weather-refresh'() {
    const o = currentRouteOuting();
    if (!o.location) return;
    busy = 'weather'; rerender();
    try {
      const fc = await fetchForecast(o.location.lat, o.location.lon);
      busy = '';
      update(() => { o.forecast = fc; applyForecast(o); });
      toast('Météo mise à jour', 'ok');
    } catch (e) {
      busy = ''; rerender();
      toast('Pas de réseau : météo non mise à jour', 'warn');
    }
  },
  'pick-hour'(el) {
    const o = currentRouteOuting();
    update(() => { o.time = Number(el.dataset.hour); applyForecast(o); });
  },
  transport(el) {
    const o = currentRouteOuting();
    update((st) => { o.transport = el.dataset.value; st.settings.defaultTransport = el.dataset.value; });
  },
  async 'sync-connect'() {
    const key = view.querySelector('#sync-key');
    if (key) setAppKey(key.value);
    try { await connectDropbox(); } catch (e) { toast(e.message, 'warn'); }
  },
  async 'sync-now'() {
    try {
      const r = await syncNow({ quiet: false });
      toast(r && r.changed ? 'Synchronisé : données mises à jour' : 'Synchronisé', 'ok');
    } catch (e) { toast(e.message, 'warn'); }
  },
  async 'sync-disconnect'() {
    const ok = await ask({ title: 'Déconnecter Dropbox ?', text: 'Cet appareil ne se synchronisera plus. Les données restent sur l’appareil et dans Dropbox.', ok: 'Déconnecter', danger: true });
    if (ok) disconnectDropbox();
  },
  async 'force-update'() {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) await reg.update();
      for (const k of await caches.keys()) await caches.delete(k);
    } catch (e) { /* rien */ }
    location.reload();
  },
  async 'zones-refresh'() {
    const o = currentRouteOuting();
    if (o && o.location) loadPlaceData(o);
  },
  async 'zone-here'() {
    const o = currentRouteOuting();
    busy = 'zone'; rerender();
    try {
      const pos = await gpsPosition();
      const z = await fetchZones(pos.lat, pos.lon);
      busy = '';
      update(() => { o.siteZones = z; });
    } catch (e) {
      busy = ''; rerender();
      toast(e.message.startsWith('Accès') || e.message.startsWith('Position') || e.message.startsWith('GPS') ? e.message : 'Pas de réseau : zone non vérifiée, voir Géoportail', 'warn');
    }
  },
  async 'now-refresh'() {
    const o = currentRouteOuting();
    busy = 'now'; rerender();
    try {
      let pos = null;
      try { pos = await gpsPosition(); } catch (e) { pos = o.location; }
      if (!pos) throw new Error('Position inconnue : activez la localisation ou choisissez le lieu en préparation.');
      const now = await fetchNow(pos.lat, pos.lon);
      busy = '';
      update(() => { o.siteWeather = now; });
    } catch (e) {
      busy = ''; rerender();
      toast(e.message.startsWith('Position') ? e.message : 'Pas de réseau : météo actuelle indisponible', 'warn');
    }
  },
  'only-todo'() {
    onlyTodo = !onlyTodo;
    rerender();
  },
  toggle(el) {
    if (navigator.vibrate) navigator.vibrate(15);
    const o = currentRouteOuting();
    const id = el.dataset.item;
    update(() => {
      o.checks = o.checks || {};
      const c = o.checks[id] || {};
      if (c.checked || c.na) delete o.checks[id];
      else o.checks[id] = { checked: true, at: new Date().toISOString() };
    });
  },
  async na(el) {
    const o = currentRouteOuting();
    const id = el.dataset.item;
    // Point ordinaire : N/A en un geste, sans motif. Point bloquant (réglementaire) : motif demandé.
    if (!el.dataset.blocking) {
      if (navigator.vibrate) navigator.vibrate(15);
      update(() => { o.checks = o.checks || {}; o.checks[id] = { na: true, reason: '', at: new Date().toISOString() }; });
      return;
    }
    const res = await ask({ title: 'Point bloquant non applicable', text: 'Ce point est réglementaire : indiquez pourquoi il ne s’applique pas. Le motif figurera dans le compte rendu.', fields: [{ name: 'reason', label: 'Motif', type: 'textarea', placeholder: 'Ex. : terrain public, pas de propriétaire à prévenir' }] });
    if (!res || !res.reason) return;
    update(() => {
      o.checks = o.checks || {};
      o.checks[id] = { na: true, reason: res.reason, at: new Date().toISOString() };
    });
  },
  battery(el) {
    const o = currentRouteOuting();
    update(() => { o.battery = el.dataset.value; });
  },
  shot(el) {
    const o = currentRouteOuting();
    const s = o.shots.find((x) => x.id === el.dataset.shot);
    update(() => { s.done = !s.done; });
  },
  async 'add-shot'() {
    const o = currentRouteOuting();
    const res = await ask({ title: 'Nouveau plan', fields: [{ name: 'label', label: 'Description du plan', placeholder: 'Ex. : orbite autour du phare' }] });
    if (!res || !res.label) return;
    update(() => { (o.shots = o.shots || []).push({ id: uid(), label: res.label, done: false }); });
  },
  'del-shot'(el) {
    const o = currentRouteOuting();
    update(() => { o.shots = o.shots.filter((s) => s.id !== el.dataset.shot); });
  },
  advance(el) {
    if (el.getAttribute('aria-disabled') === 'true') {
      const first = view.querySelector('.question.pending, .tile.todo.blocking');
      if (!first) {
        // Le point bloquant est dans une autre étape : on y va.
        const o = currentRouteOuting();
        const phase = el.dataset.phase || o.phase;
        const target = phaseSteps(o, phase).find((st) => stepState(o, phase, st).blocking);
        if (target) location.hash = stepHref(o, phase, target.id);
      } else {
        first.scrollIntoView({ behavior: 'smooth', block: 'center' });
        first.classList.add('flash');
        setTimeout(() => first.classList.remove('flash'), 1200);
      }
      toast('Réglez d’abord les points bloquants', 'warn');
      return;
    }
    const o = currentRouteOuting();
    const from = el.dataset.phase;
    const next = PHASE_IDS[PHASE_IDS.indexOf(from) + 1];
    update(() => {
      if (phaseIndex(o.phase) < phaseIndex(next)) o.phase = next;
      o.phaseAt = o.phaseAt || {};
      o.phaseAt[from] = new Date().toISOString();
    });
    location.hash = phaseHref(o, next);
  },
  takeoff() {
    const o = currentRouteOuting();
    const sel = document.getElementById('takeoff-battery');
    const batteryId = sel ? sel.value : '';
    update(() => {
      (o.flights = o.flights || []).push({ id: uid(), batteryId, takeoff: new Date().toISOString(), landing: '', events: [] });
    });
    window.scrollTo(0, 0);
  },
  async event(el) {
    const o = currentRouteOuting();
    const f = activeFlight(o);
    if (!f) return;
    const type = el.dataset.type;
    const at = new Date().toISOString();
    let note = '';
    if (type === 'note') {
      const r = await ask({ title: 'Note', fields: [{ name: 'note', label: 'Note', type: 'textarea' }], ok: 'Ajouter' });
      if (!r || !r.note) return;
      note = r.note;
    } else if (type === 'shot' && (o.shots || []).some((s) => !s.done)) {
      const r = await ask({ title: 'Plan tourné', fields: [{ name: 'shots', label: 'Plans terminés', type: 'checks', options: o.shots.filter((s) => !s.done).map((s) => ({ value: s.id, label: s.label })) }], ok: 'Enregistrer' });
      if (!r) return;
      const picked = o.shots.filter((s) => r.shots.includes(s.id));
      update(() => { picked.forEach((s) => { s.done = true; }); });
      note = picked.map((s) => s.label).join(', ');
    }
    update(() => { f.events.push({ at, type, note }); });
    if (navigator.vibrate) navigator.vibrate(40);
    toast(`${eventText({ type, note })} · ${fmtTime(at)}`);
  },
  async land() {
    const o = currentRouteOuting();
    const f = activeFlight(o);
    if (!f) return;
    const at = new Date().toISOString();
    update(() => { f.landing = at; });
    const r = await ask({ title: 'Atterrissage enregistré', text: `Vol de ${fmtMinutes(flightDuration(f))}.`, fields: [{ name: 'remaining', label: 'Batterie restante (%) facultatif', type: 'number' }], ok: 'Enregistrer', cancel: 'Passer' });
    if (r && r.remaining) update(() => { f.remaining = r.remaining; });
  },
  'close-outing'(el) {
    if (el.getAttribute('aria-disabled') === 'true') {
      toast('Réglez d’abord les points bloquants', 'warn');
      return;
    }
    const o = currentRouteOuting();
    const sum = outingSummary(o);
    update((st) => {
      if (!o.cyclesApplied) {
        st.batteries = applyBatteryCycles(st.batteries, sum.batteryUse);
        o.cyclesApplied = true;
      }
      o.phase = 'done';
      o.closedAt = new Date().toISOString();
    });
    toast('Sortie clôturée et ajoutée au carnet de vol', 'ok');
    location.hash = `#/carnet/${o.id}`;
  },
  print() {
    window.print();
  },
  'fw-checked'(el) {
    update((st) => { st.drones.find((d) => d.id === el.dataset.id).firmwareCheckedAt = new Date().toISOString(); });
  },
  'add-battery'() {
    update((st) => {
      const n = st.batteries.length + 1;
      st.batteries.push({ id: uid(), label: `B${n}`, type: 'standard', cycles: 0, droneId: st.drones[0]?.id });
    });
  },
  retire(el) {
    update((st) => { const b = st.batteries.find((x) => x.id === el.dataset.id); b.retired = !b.retired; });
  },
  async 'add-custom'(el) {
    const slots = customSlots();
    const phaseName = (id) => PHASES.find((p2) => p2.id === id)?.short || id;
    const want = el && el.dataset ? el.dataset : {};
    let pre = slots.findIndex((x) => x.phase === want.phase && x.section === want.section && (!want.group || x.group === want.group));
    if (pre < 0) pre = slots.findIndex((x) => x.section === 'gear');
    const r = await ask({
      title: 'Nouvel item',
      fields: [
        { name: 'label', label: 'Libellé', placeholder: 'Ex. : micro Bluetooth chargé' },
        { name: 'slot', label: 'Où le ranger', type: 'select', value: String(Math.max(pre, 0)), options: slots.map((x, k) => ({ value: String(k), label: `${phaseName(x.phase)} › ${x.title}${x.group ? ` › ${x.group}` : ''}` })) },
        { name: 'newGroup', label: 'Ou dans une nouvelle famille (facultatif)', placeholder: 'Ex. : Électronique et son' },
        { name: 'flags', label: 'Options', type: 'checks', options: [{ value: 'blocking', label: 'Bloquant' }] },
      ],
      ok: 'Ajouter',
    });
    if (!r || !r.label || !r.label.trim()) return;
    const slot = slots[Number(r.slot)] || slots[0];
    const group = (r.newGroup || '').trim() || slot.group;
    update((st) => { st.customItems.push({ id: `custom.${uid()}`, label: r.label.trim(), phase: slot.phase, section: slot.section, ...(group ? { group } : {}), blocking: r.flags.includes('blocking') }); });
    toast(`« ${r.label.trim()} » ajouté${group ? ` dans ${group}` : ''}`, 'ok');
  },
  async ics() {
    const items = deadlines(S()).filter((d) => d.date);
    if (!items.length) return;
    try {
      const ok = await saveFile('drone-checklist-echeances.ics', makeIcs(items), 'text/calendar');
      if (ok) toast('Fichier calendrier prêt : ouvrez-le pour ajouter les alertes', 'ok');
    } catch (e) {
      toast(`Export impossible\u00a0: ${e.message}`, 'warn');
    }
  },
  async 'add-deadline'() {
    const r = await ask({
      title: 'Nouvelle échéance',
      fields: [
        { name: 'label', label: 'Intitulé', placeholder: 'Ex.\u00a0: révision de la radiocommande' },
        { name: 'date', label: 'Date', type: 'date' },
        { name: 'warnDays', label: 'Prévenir combien de jours avant', type: 'number', value: '30' },
      ],
      ok: 'Ajouter',
    });
    if (!r || !r.label || !r.date) return;
    update((st) => { (st.pilot.customDeadlines = st.pilot.customDeadlines || []).push({ id: `dl.${uid()}`, label: r.label, date: r.date, warnDays: Number(r.warnDays) || 30 }); });
  },
  'del-deadline'(el) {
    update((st) => { st.pilot.customDeadlines = (st.pilot.customDeadlines || []).filter((c) => c.id !== el.dataset.id); });
  },
  'del-custom'(el) {
    update((st) => { st.customItems = st.customItems.filter((c) => c.id !== el.dataset.id); });
  },
  async export() {
    try {
      const ok = await exportBackup();
      if (ok) toast('Sauvegarde exportée', 'ok');
    } catch (e) {
      toast(`Export impossible : ${e.message}`, 'warn');
    }
  },
  async reset() {
    const r = await ask({ title: 'Tout effacer ?', text: 'Profil, flotte, sorties et carnet de vol seront effacés de cet appareil. Exportez une sauvegarde avant si besoin.', ok: 'Tout effacer', danger: true });
    if (!r) return;
    resetAll();
    location.hash = '#/';
  },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.tagName === 'INPUT') return;
  const fn = actions[el.dataset.action];
  if (fn) {
    e.preventDefault();
    fn(el, e);
  }
});

// Champs de saisie : enregistrés à chaque modification.
document.addEventListener('change', async (e) => {
  const el = e.target;
  if (el.dataset.actionChange === 'airdata') {
    const files = [...(el.files || [])];
    el.value = '';
    if (files.length) importAirdata(files, el.dataset.outing || '');
    return;
  }
  if (el.dataset.actionChange === 'log-battery') {
    update((st) => {
      const o = st.outings.find((x) => x.id === el.dataset.outing);
      if (o) st.batteries = setLogBattery(st.batteries, o, el.dataset.log, el.value);
    });
    return;
  }
  if (el.dataset.actionChange === 'import') {
    const file = el.files && el.files[0];
    if (!file) return;
    const r = await ask({ title: 'Importer cette sauvegarde ?', text: `Les données de cet appareil seront remplacées par celles de « ${file.name} ».`, ok: 'Importer', danger: true });
    el.value = '';
    if (!r) return;
    try {
      const kind = await importBackup(file);
      toast(kind === 'profile' ? 'Profil pilote mis à jour' : 'Sauvegarde importée', 'ok');
    } catch (err) {
      toast(err.message, 'warn');
    }
    return;
  }
  const scope = el.dataset.scope;
  if (!scope) return;
  const field = el.dataset.field;
  let value = el.type === 'checkbox' ? el.checked : el.value;
  if (el.type === 'number' && value !== '') value = Number(value);
  const set = (obj) => { if (obj) obj[field] = value; };
  const quiet = !el.dataset.rerender;
  const apply = (st) => {
    if (scope === 'pilot') set(st.pilot);
    else if (scope === 'settings') set(st.settings);
    else if (scope === 'drone') set(st.drones.find((d) => d.id === el.dataset.id));
    else if (scope === 'battery') set(st.batteries.find((b) => b.id === el.dataset.id));
    else if (scope === 'outing') {
      const o = currentRouteOuting();
      set(o);
      if (['date', 'time'].includes(field)) applyForecast(o);
    }
    else if (scope === 'weather') { const o = currentRouteOuting(); o.weather = o.weather || {}; set(o.weather); }
  };
  if (quiet && !['weather', 'drone'].includes(scope)) {
    apply(getState());
    touch();
  } else {
    update(apply);
  }
});

document.addEventListener('submit', async (e) => {
  if (e.target.dataset.form === 'place-search') {
    e.preventDefault();
    const q = e.target.querySelector('#place-q').value.trim();
    if (!q) return;
    placeQuery = q;
    busy = 'search'; rerender();
    try {
      placeResults = await searchPlaces(q);
    } catch (err) {
      placeResults = null;
      toast('Pas de réseau : recherche impossible', 'warn');
    }
    busy = ''; rerender();
    return;
  }
  if (e.target.id !== 'new-outing') return;
  e.preventDefault();
  const f = new FormData(e.target);
  const id = uid();
  const shots = String(f.get('shots') || '').split('\n').map((s) => s.trim()).filter(Boolean).map((label) => ({ id: uid(), label, done: false }));
  update((st) => {
    st.outings.push({
      id,
      place: String(f.get('place') || '').trim(),
      date: f.get('date'),
      purpose: String(f.get('purpose') || '').trim(),
      droneId: f.get('droneId'),
      subcategory: f.get('subcategory') || 'A1',
      battery: '',
      shots,
      checks: {},
      weather: {},
      flights: [],
      phase: 'prep',
      transport: st.settings.defaultTransport || 'voiture',
      time: 10,
      createdAt: new Date().toISOString(),
    });
  });
  location.hash = `#/sortie/${id}/prep`;
});

/**
 * Import de vols AirData (un fichier CSV par vol). Chaque vol est rattaché à la sortie
 * du même jour (la plus proche du décollage), ou à la sortie ouverte si on importe
 * depuis son compte rendu ; sinon une sortie « vol importé » est créée dans le carnet.
 */
async function importAirdata(files, forcedOutingId) {
  const logs = [];
  const errors = [];
  for (const f of files) {
    try {
      logs.push({ id: uid(), importedAt: new Date().toISOString(), ...parseAirdata(await f.text(), f.name) });
    } catch (err) {
      errors.push(`${f.name} : ${err.message}`);
    }
  }
  let attached = 0;
  let created = 0;
  let dup = 0;
  const createdIds = [];
  update((st) => {
    for (const log of logs) {
      const all = st.outings.flatMap((o) => o.logs || []);
      if (all.some((x) => sameLog(x, log))) { dup += 1; continue; }
      let o = forcedOutingId ? st.outings.find((x) => x.id === forcedOutingId) : matchOuting(log, st.outings, distanceM);
      if (!o) {
        const day = log.takeoffAt ? localDay(log.takeoffAt) : today();
        o = st.outings.find((x) => createdIds.includes(x.id) && x.date === day);
        if (!o) {
          o = { id: uid(), place: 'Vol importé d’AirData', date: day, purpose: '', droneId: st.drones[0]?.id || '', subcategory: 'A1', battery: '', shots: [], checks: {}, weather: {}, flights: [], logs: [], phase: 'done', imported: true,
            location: { name: 'Décollage relevé par AirData', detail: 'Journal AirData', lat: log.takeoff.lat, lon: log.takeoff.lon }, createdAt: new Date().toISOString(), closedAt: new Date().toISOString() };
          st.outings.push(o);
          createdIds.push(o.id);
          created += 1;
        }
      } else attached += 1;
      (o.logs = o.logs || []).push(log);
      o.logs.sort((x, y) => String(x.takeoffAt).localeCompare(String(y.takeoffAt)));
    }
  });
  const parts = [];
  if (logs.length - dup) parts.push(`${logs.length - dup} vol${logs.length - dup > 1 ? 's' : ''} importé${logs.length - dup > 1 ? 's' : ''}`);
  if (attached) parts.push(`${attached} rattaché${attached > 1 ? 's' : ''} à une sortie`);
  if (created) parts.push(`${created} nouvelle${created > 1 ? 's' : ''} sortie${created > 1 ? 's' : ''} dans le carnet`);
  if (dup) parts.push(`${dup} déjà présent${dup > 1 ? 's' : ''}`);
  if (parts.length) toast(parts.join(' · '), 'ok');
  if (errors.length) toast(`Non importé : ${errors.join(' ; ')}`, 'warn');
}

subscribe(rerender);
onSyncStatus(() => { if (location.hash.startsWith('#/reglages')) rerender(); });
window.addEventListener('hashchange', route);
startAutoSync();
route();
requestPersistence();

// Mode hors ligne : service worker (ignoré si ouvert en file://).
// Mise à jour de l'app : on vérifie au lancement et à chaque retour sur l'app.
// Quand une nouvelle version prend la main, un bandeau propose de recharger.
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((reg) => {
    const check = () => reg.update().catch(() => {});
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
    setInterval(check, 30 * 60 * 1000);
  }).catch((e) => console.warn('Service worker non installé', e));
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) showUpdateBanner();
  });
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data && e.data.version) { appVersion = e.data.version; const el = document.getElementById('app-version'); if (el) el.textContent = appVersion; }
  });
  navigator.serviceWorker.ready.then((reg) => reg.active && reg.active.postMessage('version')).catch(() => {});
}

function showUpdateBanner() {
  if (document.querySelector('.update-banner')) return;
  const b = document.createElement('div');
  b.className = 'update-banner';
  b.setAttribute('role', 'alert');
  b.innerHTML = '<span>Nouvelle version de l’app disponible.</span><button class="btn primary small" type="button">Recharger</button>';
  b.querySelector('button').addEventListener('click', () => location.reload());
  document.body.appendChild(b);
}

// Pour les tests manuels dans la console.
window.__droneChecklist = { getState, CHECKLISTS };
