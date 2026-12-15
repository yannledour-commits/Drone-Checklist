// Drone Checklist : routeur, écrans et actions.
import { CHECKLISTS, EVENT_TYPES, FLIGHT_REMINDERS, LINKS, PHASES } from './checklists.js';
import {
  applyBatteryCycles, classLost, effectiveSubcat, flightDuration, fmtDuration, fmtMinutes,
  deadlines, deadlineText, isDone, makeIcs, outingSummary, phaseProgress, reminders, sectionsFor,
} from './rules.js';
import { exportBackup, getState, importBackup, persist, requestPersistence, resetAll, saveFile, subscribe, uid, update } from './store.js';
import { ask, esc, fmtDate, fmtLongDate, fmtTime, icon, toast, today } from './ui.js';

const view = document.getElementById('view');
const PHASE_IDS = PHASES.map((p) => p.id);
const MAX_GUSTS_KMH = 38; // Mini 5 Pro : 10,7 m/s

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
  const na = Boolean(c.na && c.reason);
  const state = c.checked ? 'done' : na ? 'na' : 'todo';
  const stateLabel = { done: 'Fait', na: 'Non applicable', todo: 'À faire' }[state];
  return `<div class="tile ${state}${it.blocking ? ' blocking' : ''}">
    <button class="tile-main" data-action="toggle" data-item="${esc(it.id)}" aria-pressed="${c.checked ? 'true' : 'false'}">
      <span class="tile-top">
        <span class="tile-state">${state === 'done' ? icon('check') : state === 'na' ? '<b>N/A</b>' : ''}</span>
        <span class="tile-status">${stateLabel}</span>
        ${it.blocking && state === 'todo' ? '<span class="tag block">Bloquant</span>' : ''}
      </span>
      <span class="tile-label">${esc(it.label)}</span>
      ${na ? `<span class="tile-help">${esc(c.reason)}</span>` : it.help && state === 'todo' ? `<span class="tile-help">${esc(it.help)}</span>` : ''}
      ${c.checked && c.at ? `<span class="tile-help">${esc(fmtTime(c.at))}</span>` : ''}
    </button>
    <div class="tile-tools">
      ${it.link ? `<a class="mini" href="${esc(LINKS[it.link])}" target="_blank" rel="noopener" aria-label="Ouvrir le lien">${icon('link')}</a>` : ''}
      ${state === 'todo' ? `<button class="mini" data-action="na" data-item="${esc(it.id)}" aria-label="Non applicable">N/A</button>` : ''}
    </div>
  </div>`;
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

function phaseHeader(o, phase, backHref, backLabel) {
  const idx = PHASE_IDS.indexOf(phase) + 1;
  const title = PHASES[idx - 1].label;
  return `<header class="page-head">
    <a class="back" href="${backHref}">${icon('back')} ${esc(backLabel)}</a>
    <p class="eyebrow">Étape ${idx} sur 4 · ${esc(fmtDate(o.date))} · ${esc(o.place || 'Lieu à préciser')}</p>
    <h1>${esc(title)}</h1>
    ${progressBar(o, phase)}
  </header>
  ${tally(o, phase)}`;
}

function emptyState(text, actionHtml = '') {
  return `<div class="empty"><p>${esc(text)}</p>${actionHtml}</div>`;
}

// ---------- Écrans ----------

function viewHome() {
  const st = S();
  const o = currentOuting();
  const drone = st.drones[0];
  const rem = reminders(st);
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
  const done = st.outings.filter((o) => o.phase === 'done').sort((a, b) => (b.date || '').localeCompare(a.date || ''));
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

function viewPrep(o) {
  const st = S();
  const drone = droneById(o.droneId);
  const sections = sectionsFor('prep', drone, o, st.customItems);
  const w = o.weather || {};
  const gustsHigh = Number(w.gusts) > MAX_GUSTS_KMH || Number(w.wind) > MAX_GUSTS_KMH;
  const weatherExtra = `<div class="wx">
      <label class="wx-cell"><span>Vent km/h</span><input type="number" inputmode="decimal" data-scope="weather" data-field="wind" value="${esc(w.wind ?? '')}"></label>
      <label class="wx-cell ${gustsHigh ? 'bad' : ''}"><span>Rafales km/h</span><input type="number" inputmode="decimal" data-scope="weather" data-field="gusts" value="${esc(w.gusts ?? '')}"></label>
      <label class="wx-cell"><span>Pluie mm</span><input type="number" inputmode="decimal" data-scope="weather" data-field="rain" value="${esc(w.rain ?? '')}"></label>
      <label class="wx-cell"><span>Temp. °C</span><input type="number" inputmode="decimal" data-scope="weather" data-field="temp" value="${esc(w.temp ?? '')}"></label>
      <label class="wx-cell"><span>Coucher du soleil</span><input type="time" data-scope="weather" data-field="sunset" value="${esc(w.sunset ?? '')}"></label>
    </div>
    ${gustsHigh ? `<p class="warn-line">${icon('alert')} Au-delà de ${MAX_GUSTS_KMH} km/h, le Mini 5 Pro n’est plus garanti stable.</p>` : ''}
    ${w.sunset ? `<p class="muted small">Coucher du soleil ${esc(w.sunset)} · vol de nuit interdit sans dérogation.</p>` : ''}`;

  const mission = `<section class="card">
      <h3>Mission et plans à tourner</h3>
      <div class="form two">
        <label class="field"><span>Lieu</span><input data-scope="outing" data-field="place" value="${esc(o.place || '')}"></label>
        <label class="field"><span>Date</span><input type="date" data-scope="outing" data-field="date" value="${esc(o.date || '')}"></label>
        <label class="field full"><span>Objectif vidéo</span><input data-scope="outing" data-field="purpose" value="${esc(o.purpose || '')}"></label>
        <label class="field full"><span>Batterie prévue</span><select data-scope="outing" data-field="battery" data-rerender="1">
          <option value="" ${!o.battery ? 'selected' : ''}>À confirmer sur site</option>
          <option value="standard" ${o.battery === 'standard' ? 'selected' : ''}>Standard (reste C0)</option>
          <option value="plus" ${o.battery === 'plus' ? 'selected' : ''}>Plus (perd la classe C0)</option>
        </select></label>
      </div>
      ${shotList(o, true)}
    </section>`;

  const body = sections.map((s) => sectionTiles(o, s, s.weather ? weatherExtra : '')).join('');
  return `${phaseHeader(o, 'prep', '#/', 'Accueil')}
    <div class="tile-page">${body}</div>
    <h2 class="sec">Détails de la sortie</h2>
    <div class="cols">${mission}</div>
    ${phaseFooter(o, 'prep', 'Passer à « Sur site »')}`;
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

function phaseFooter(o, phase, nextLabel) {
  const prog = phaseProgress(phase, droneById(o.droneId), o, S().customItems);
  const n = prog.blockingCount;
  const msg = n === 0
    ? `<p class="foot-msg ok">Tous les points bloquants sont réglés.</p>`
    : `<p class="foot-msg bad">${n} point${n > 1 ? 's' : ''} bloquant${n > 1 ? 's' : ''} restant${n > 1 ? 's' : ''}${phase === 'site' && !o.battery ? ' (dont la question batterie)' : ''}</p>`;
  return `<footer class="sticky-foot">
    ${msg}
    <button class="btn ${n ? 'disabled' : 'primary'} block" data-action="advance" data-phase="${phase}" ${n ? 'aria-disabled="true"' : ''}>${esc(nextLabel)}</button>
  </footer>`;
}

function viewSite(o) {
  const st = S();
  const drone = droneById(o.droneId);
  const lost = classLost(drone, o);
  const sections = sectionsFor('site', drone, o, st.customItems);
  const batteryQ = `<section class="card question ${o.battery ? '' : 'pending'}">
      <h3>Quelle batterie est montée ?</h3>
      <div class="choice">
        <button class="opt-card ${o.battery === 'standard' ? 'on' : ''}" data-action="battery" data-value="standard" aria-pressed="${o.battery === 'standard'}">
          <span class="radio"></span><strong>Standard</strong><span class="small">Reste C0 · vol ${esc(o.subcategory || 'A1')}</span>
        </button>
        <button class="opt-card warn ${o.battery === 'plus' ? 'on' : ''}" data-action="battery" data-value="plus" aria-pressed="${o.battery === 'plus'}">
          <span class="radio"></span><strong>Plus</strong><span class="small">Perd la classe C0 · conditions A3</span>
        </button>
      </div>
      ${lost ? `<p class="warn-line">${icon('alert')} Batterie Plus : vol en conditions A3. Aucune personne survolée, 150 m des zones habitées, formation A1/A3 obligatoire.</p>` : ''}
    </section>`;
  return `${phaseHeader(o, 'site', phaseHref(o, 'prep'), 'Préparation')}
    ${batteryQ}
    <div class="tile-page">${sections.map((s) => sectionTiles(o, s)).join('')}</div>
    ${phaseFooter(o, 'site', 'Prêt à décoller')}`;
}

function viewFlight(o) {
  const st = S();
  const f = activeFlight(o);
  const flights = o.flights || [];
  const alertMin = Number(st.settings.batteryAlertMin) || 20;
  const header = `<header class="page-head">
      <a class="back" href="${phaseHref(o, 'site')}">${icon('back')} Sur site</a>
      <div class="row between"><p class="eyebrow">Étape 3 sur 4 · ${f ? `vol ${flights.indexOf(f) + 1}` : `${flights.length} vol${flights.length > 1 ? 's' : ''}`}</p>${f ? '<span class="tag live">EN VOL</span>' : ''}</div>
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

function viewClosing(o) {
  const st = S();
  const drone = droneById(o.droneId);
  const sum = outingSummary(o);
  const sections = sectionsFor('closing', drone, o, st.customItems);
  const prog = phaseProgress('closing', drone, o, st.customItems);
  const bats = Object.entries(sum.batteryUse).map(([id, n]) => {
    const b = batteryById(id);
    return b ? `<div class="row between"><span>${esc(b.label)}</span><span class="muted">${b.cycles} → ${b.cycles + n} cycles</span></div>` : '';
  }).join('');
  const n = prog.blockingCount;
  return `${phaseHeader(o, 'closing', '#/', 'Accueil')}
    <div class="tile-page">${sections.map((s) => sectionTiles(o, s)).join('')}</div>
    <div class="cols">
      <section class="card">
        <h3>Bilan</h3>
        <div class="stats">
          <div><span class="muted small">Vols</span><strong>${sum.flights}</strong></div>
          <div><span class="muted small">Temps de vol</span><strong>${fmtMinutes(sum.totalMs)}</strong></div>
          <div><span class="muted small">Alertes</span><strong>${sum.alerts}</strong></div>
        </div>
        ${sum.shotsTotal ? `<p class="muted small">Plans tournés : ${sum.shotsDone} sur ${sum.shotsTotal}</p>` : ''}
        <label class="field"><span>Notes de fin de sortie</span><textarea rows="2" data-scope="outing" data-field="notes">${esc(o.notes || '')}</textarea></label>
      </section>
      ${bats ? `<section class="card"><h3>Batteries mises à jour à la clôture</h3><div class="stack-s">${bats}</div></section>` : ''}
    </div>
    <footer class="sticky-foot">
      ${n ? `<p class="foot-msg bad">${n} point${n > 1 ? 's' : ''} bloquant${n > 1 ? 's' : ''} restant${n > 1 ? 's' : ''}</p>` : ''}
      <div class="row gap">
        <a class="btn ghost grow" href="#/carnet/${o.id}">Aperçu du compte rendu</a>
        <button class="btn ${n ? 'disabled' : 'success'} grow" data-action="close-outing" ${n ? 'aria-disabled="true"' : ''}>Clôturer</button>
      </div>
    </footer>`;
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

function viewLogbook() {
  const st = S();
  const done = st.outings.filter((o) => o.phase === 'done').sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const totals = done.reduce((acc, o) => {
    const s = outingSummary(o);
    acc.flights += s.flights;
    acc.ms += s.totalMs;
    return acc;
  }, { flights: 0, ms: 0 });
  return `<header class="page-head"><h1>Carnet de vol</h1></header>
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
      const status = c.checked ? `✓ ${fmtTime(c.at)}` : c.na && c.reason ? `N/A : ${c.reason}` : '—';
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
      ${flights || '<p class="muted">Aucun vol enregistré.</p>'}
      ${(o.shots || []).length ? `<h3>Plans</h3><ul>${o.shots.map((s) => `<li>${s.done ? '✓' : '○'} ${esc(s.label)}</li>`).join('')}</ul>` : ''}
      ${['prep', 'site', 'closing'].map(phaseBlock).join('')}
      <p class="muted small">Généré par Drone Checklist le ${esc(new Date().toLocaleString('fr-FR'))}${o.closedAt ? ` · sortie clôturée le ${esc(new Date(o.closedAt).toLocaleString('fr-FR'))}` : ''}.</p>
    </article>`;
}

function viewSettings() {
  const st = S();
  const p = st.pilot;
  const field = (f, label, type = 'text', ph = '') => `<label class="field"><span>${label}</span><input type="${type}" data-scope="pilot" data-field="${f}" value="${esc(p[f] || '')}" placeholder="${esc(ph)}"></label>`;
  const custom = st.customItems;
  return `<header class="page-head"><h1>Réglages</h1></header>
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
      <p class="muted small">Ajoutés au jeu par défaut, dans la phase choisie.</p>
      ${custom.length ? custom.map((c) => `<div class="row between item-custom"><span>${esc(c.label)} <span class="muted small">· ${esc(PHASES.find((p2) => p2.id === c.phase)?.short || c.phase)}${c.blocking ? ' · bloquant' : ''}</span></span><button class="mini" data-action="del-custom" data-id="${esc(c.id)}" aria-label="Supprimer">${icon('trash')}</button></div>`).join('') : '<p class="muted">Aucun item personnel.</p>'}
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
  const [a, b, c] = parts;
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
      html = { prep: viewPrep, site: viewSite, flight: viewFlight, closing: viewClosing }[phase](o);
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

  document.querySelectorAll('[data-nav]').forEach((el) => el.classList.toggle('active', el.dataset.nav === nav));
  document.body.classList.toggle('has-foot', Boolean(view.querySelector('.sticky-foot')));
  view.classList.toggle('only-todo', onlyTodo);
  setupChrono();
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
      if (c.checked || (c.na && c.reason)) delete o.checks[id];
      else o.checks[id] = { checked: true, at: new Date().toISOString() };
    });
  },
  async na(el) {
    const o = currentRouteOuting();
    const id = el.dataset.item;
    const res = await ask({ title: 'Non applicable', text: 'Indiquez pourquoi ce point ne s’applique pas. Le motif figurera dans le compte rendu.', fields: [{ name: 'reason', label: 'Motif', type: 'textarea', placeholder: 'Ex. : terrain public, pas de propriétaire à prévenir' }] });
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
      if (first) {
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
  async 'add-custom'() {
    const r = await ask({
      title: 'Nouvel item',
      fields: [
        { name: 'label', label: 'Libellé', placeholder: 'Ex. : prévenir le club voisin' },
        { name: 'phase', label: 'Phase', type: 'select', value: 'prep', options: [{ value: 'prep', label: 'Préparation' }, { value: 'site', label: 'Sur site, avant décollage' }, { value: 'closing', label: 'Clôture' }] },
        { name: 'flags', label: 'Options', type: 'checks', options: [{ value: 'blocking', label: 'Bloquant' }] },
      ],
      ok: 'Ajouter',
    });
    if (!r || !r.label) return;
    const phase = ['prep', 'site', 'closing'].includes(r.phase) ? r.phase : 'prep';
    update((st) => { st.customItems.push({ id: `custom.${uid()}`, label: r.label, phase, blocking: r.flags.includes('blocking') }); });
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
    else if (scope === 'outing') set(currentRouteOuting());
    else if (scope === 'weather') { const o = currentRouteOuting(); o.weather = o.weather || {}; set(o.weather); }
  };
  if (quiet && !['weather', 'drone'].includes(scope)) {
    apply(getState());
    persist();
  } else {
    update(apply);
  }
});

document.addEventListener('submit', (e) => {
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
      createdAt: new Date().toISOString(),
    });
  });
  location.hash = `#/sortie/${id}/prep`;
});

subscribe(rerender);
window.addEventListener('hashchange', route);
route();
requestPersistence();

// Mode hors ligne : service worker (ignoré si ouvert en file://).
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('Service worker non installé', e));
}

// Pour les tests manuels dans la console.
window.__droneChecklist = { getState, CHECKLISTS };
