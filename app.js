// ==================== STATE ====================
let currentView   = 'mois';
let currentDate   = new Date(2026, 4, 6);
let miniCalDate   = new Date(2026, 4, 1);
// checkedCollabs: Set of collab ids whose checkbox is ON.
// collabInteracted: true once any checkbox was manually toggled
let checkedCollabs    = new Set();
let collabInteracted  = false; // false = pristine state, show all

// Active filters
let activeFilterUrgence = '';
let activeFilterClient  = '';

const HOUR_START = 6;
const HOUR_END   = 20;
const HOUR_H     = 60; // px per hour

// IA state
let iaGenerated   = false;
let iaEventIds    = new Set();  // ids of events placed by IA (used for clear-IA)
let iaLastResults = null;       // last run results array (for re-display after toggle)

// ==================== JOURS FÉRIÉS FRANCE 2026-2028 ====================
const JOURS_FERIES = new Set([
  '2026-01-01','2026-04-06','2026-05-01','2026-05-08','2026-05-14',
  '2026-05-25','2026-07-14','2026-08-15','2026-11-01','2026-11-11','2026-12-25',
  '2027-01-01','2027-03-29','2027-04-05','2027-05-01','2027-05-08','2027-05-13',
  '2027-05-24','2027-07-14','2027-08-15','2027-11-01','2027-11-11','2027-12-25',
  '2028-01-01','2028-04-17','2028-05-01','2028-05-08','2028-05-25',
  '2028-06-05','2028-07-14','2028-08-15','2028-11-01','2028-11-11','2028-12-25',
]);

function isWorkday(d) {
  const dow = d.getDay();
  if (dow === 0 || dow === 6) return false;   // sam/dim interdits
  return !JOURS_FERIES.has(dateToStr(d));
}
function advanceToWorkday(d) {
  while (!isWorkday(d)) d.setDate(d.getDate() + 1);
}

// Split a list of worked days into contiguous blocks (separated by weekends/JF).
// Each block becomes one planning event so no event ever spans a non-worked day.
function buildWorkdayBlocks(days) {
  if (!days.length) return [];
  const blocks = [[days[0]]];
  for (let i = 1; i < days.length; i++) {
    const prev = days[i - 1];
    const curr = days[i];
    // If curr is the very next calendar day after prev → same block
    // (consecutive workdays may skip nothing — no gap)
    const diffMs   = curr.getTime() - prev.getTime();
    const diffDays = Math.round(diffMs / 86400000);
    if (diffDays === 1) {
      // Consecutive calendar days → same block
      blocks[blocks.length - 1].push(curr);
    } else {
      // Gap (weekend/JF) → new block
      blocks.push([curr]);
    }
  }
  return blocks;
}

// ==================== INIT ====================
document.addEventListener('DOMContentLoaded', () => {
  renderCollabList();
  renderMiniCal();
  populateClientFilter();
  renderView();
  bindEvents();
  updateIABadge();
  initDarkMode();
  initResponsive();
  populateMobileClientFilter();
});

// ==================== BIND ====================
function bindEvents() {
  // Burger: desktop → opens nav drawer | mobile → closes sidebar
  document.getElementById('burgerBtn').onclick = () => {
    if (window.matchMedia('(max-width:768px)').matches) {
      closeMobileSidebar();
    } else {
      openNavDrawer();
    }
  };

  document.getElementById('miniPrev').onclick = () => { miniCalDate.setMonth(miniCalDate.getMonth()-1); renderMiniCal(); };
  document.getElementById('miniNext').onclick = () => { miniCalDate.setMonth(miniCalDate.getMonth()+1); renderMiniCal(); };
  document.getElementById('btnCreate').onclick = () => openCreateModal('chantier');
  document.getElementById('collabToggle').onclick = () => {
    const list = document.getElementById('collabList');
    list.classList.toggle('hidden');
    document.getElementById('collabChevron').classList.toggle('open');
  };
  document.getElementById('modalClose').onclick   = closeModal;
  document.getElementById('detailClose').onclick  = closeDetailModal;
  document.getElementById('modalOverlay').onclick  = e => { if(e.target.id==='modalOverlay')  closeModal(); };
  document.getElementById('detailOverlay').onclick = e => { if(e.target.id==='detailOverlay') closeDetailModal(); };
  document.getElementById('searchBtn')?.addEventListener('click', toggleSearch);
  document.getElementById('searchClose').onclick = toggleSearch;
  document.getElementById('searchInput').oninput = doSearch;

  // Desktop view pills
  document.querySelectorAll('.sb-vpill').forEach(btn => {
    btn.onclick = () => {
      document.querySelectorAll('.sb-vpill').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentView = btn.dataset.view;
      renderView();
    };
  });
}

// Sync mobile client filter with desktop
function applyMobileFilter() {
  const u = document.getElementById('filterUrgenceMob')?.value;
  const c = document.getElementById('filterClientMob')?.value;
  // Sync to desktop selects
  const dU = document.getElementById('filterUrgence');
  const dC = document.getElementById('filterClient');
  if (u !== undefined && dU) dU.value = u;
  if (c !== undefined && dC) dC.value = c;
  applyFilters();
}

// Populate mobile client filter from desktop options
function populateMobileClientFilter() {
  const src = document.getElementById('filterClient');
  const mob = document.getElementById('filterClientMob');
  if (!src || !mob) return;
  mob.innerHTML = src.innerHTML;
}

// ==================== NAVIGATION ====================
function navigate(dir) {
  const d = currentDate;
  if      (currentView === 'jour')    d.setDate(d.getDate() + dir);
  else if (currentView === 'semaine') d.setDate(d.getDate() + dir * 7);
  else if (currentView === 'mois')    d.setMonth(d.getMonth() + dir);
  else if (currentView === 'annee')   d.setFullYear(d.getFullYear() + dir);
  renderView();
}

// ==================== COLLABS ====================
function renderCollabList() {
  const rows = COLLABORATEURS.map(c => `
    <label class="collab-item">
      <input type="checkbox" class="collab-cb" value="${c.id}" onchange="toggleCollab(${c.id})" />
      <span class="collab-dot" style="background:${c.color}"></span>
      <span class="collab-name">${c.nom}</span>
    </label>`).join('');

  document.getElementById('collabList').innerHTML = `
    <label class="collab-item collab-all">
      <input type="checkbox" id="collabAllCb" onchange="toggleAllCollabs(this.checked)" />
      <span class="collab-dot" style="background:linear-gradient(135deg,#4A90D9,#2ECC71,#E74C3C)"></span>
      <span class="collab-name" style="font-weight:600">Tous</span>
    </label>
    <div class="collab-divider"></div>
    ${rows}`;
}

function toggleAllCollabs(checked) {
  collabInteracted = true;
  if (checked) {
    COLLABORATEURS.forEach(c => checkedCollabs.add(c.id));
    document.querySelectorAll('.collab-cb').forEach(cb => cb.checked = true);
  } else {
    checkedCollabs.clear();
    document.querySelectorAll('.collab-cb').forEach(cb => cb.checked = false);
  }
  renderView();
}

function toggleCollab(id) {
  collabInteracted = true;
  if (checkedCollabs.has(id)) checkedCollabs.delete(id);
  else checkedCollabs.add(id);
  const allCb = document.getElementById('collabAllCb');
  if (allCb) allCb.checked = checkedCollabs.size === COLLABORATEURS.length;
  renderView();
}

// FIX: sync checkbox state from Set (used after validate/clear)
function syncCollabCheckboxes() {
  document.querySelectorAll('.collab-cb').forEach(cb => {
    cb.checked = checkedCollabs.has(parseInt(cb.value));
  });
  const allCb = document.getElementById('collabAllCb');
  if (allCb) allCb.checked = checkedCollabs.size === COLLABORATEURS.length;
}

function getFilteredEvents() {
  // Collab filter
  const anyCbExists = document.querySelector('.collab-cb');
  if (!anyCbExists) return PLANNING_EVENTS;
  const anyChecked = [...document.querySelectorAll('.collab-cb')].some(cb => cb.checked);
  let evs = PLANNING_EVENTS;
  if (anyChecked) {
    evs = evs.filter(ev => ev.collaborateur_id === null || checkedCollabs.has(ev.collaborateur_id));
  } else if (collabInteracted) {
    return [];
  }
  // Urgence + client filters operate on the chantier linked to each event
  if (!activeFilterUrgence && !activeFilterClient) return evs;
  return evs.filter(ev => {
    const c = ev.chantier_id ? CHANTIERS.find(x => x.id === ev.chantier_id) : null;
    if (activeFilterUrgence && c && c.urgence !== activeFilterUrgence) return false;
    if (activeFilterClient  && c && c.client  !== activeFilterClient)  return false;
    return true;
  });
}

function applyFilters() {
  activeFilterUrgence = document.getElementById('filterUrgence')?.value || '';
  activeFilterClient  = document.getElementById('filterClient')?.value  || '';
  renderView();
}

function populateClientFilter() {
  const sel = document.getElementById('filterClient');
  if (!sel) return;
  const clients = [...new Set(CHANTIERS.map(c => c.client).filter(Boolean))].sort();
  sel.innerHTML = '<option value="">Tous clients</option>' +
    clients.map(cl => `<option value="${esc(cl)}">${cl}</option>`).join('');
}

// ==================== MINI CAL ====================
function renderMiniCal() {
  const MONTHS = ['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'];
  const y = miniCalDate.getFullYear(), m = miniCalDate.getMonth();
  document.getElementById('miniMonthLabel').textContent = `${MONTHS[m]} ${y}`;
  const firstDay  = new Date(y, m, 1).getDay();
  const daysCount = new Date(y, m + 1, 0).getDate();
  const TODAY = new Date(2026, 4, 6);
  let html = '';
  for (let i = 0; i < firstDay; i++) html += `<div class="mini-day empty"></div>`;
  for (let d = 1; d <= daysCount; d++) {
    const dt  = new Date(y, m, d);
    const cls = ['mini-day',
      isSameDay(dt, TODAY)        ? 'today'    : '',
      isSameDay(dt, currentDate)  ? 'selected' : '',
    ].filter(Boolean).join(' ');
    html += `<div class="${cls}" onclick="jumpToDate(${y},${m},${d})">${d}</div>`;
  }
  document.getElementById('miniDays').innerHTML = html;
}

function jumpToDate(y, m, d) {
  currentDate = new Date(y, m, d);
  miniCalDate = new Date(y, m, 1);
  renderView(); renderMiniCal();
}

// ==================== RENDER DISPATCH ====================
function renderView() {
  renderMiniCal();
  if      (currentView === 'semaine') renderWeek();
  else if (currentView === 'jour')    renderDay();
  else if (currentView === 'mois')    renderMonth();
  else if (currentView === 'annee')   renderYear();
}

// ==================== WEEK VIEW ====================
function renderWeek() {
  const mon  = getMonday(currentDate);
  const days = Array.from({length: 7}, (_, i) => { const d = new Date(mon); d.setDate(d.getDate() + i); return d; });
  setPeriodLabel(formatDate(days[0]) + ' – ' + formatDate(days[6]));
  const TODAY = new Date(2026, 4, 6);
  const HOURS = range(HOUR_START, HOUR_END);

  let html = `<div class="week-grid">`;
  // header
  html += `<div class="week-header sticky-header"><div class="time-gutter tz-cell"><span class="tz-label">GMT+02</span></div>`;
  days.forEach(d => {
    const today = isSameDay(d, TODAY);
    const jf    = JOURS_FERIES.has(dateToStr(d));
    const jfLabel = jf ? `<span class="jf-label">Férié</span>` : '';
    html += `<div class="day-col-header${today ? ' today' : ''}${jf ? ' jf-header' : ''}">
      <span class="day-abbr">${getDayAbbr(d)}.</span>
      <span class="day-num${today ? ' today-num' : ''}">${d.getDate()}</span>
      ${jfLabel}
    </div>`;
  });
  html += `</div>`;
  // allday
  html += `<div class="allday-row"><div class="time-gutter allday-lbl">journée</div>`;
  days.forEach(() => html += `<div class="allday-cell"></div>`);
  html += `</div>`;
  // time body
  html += `<div class="time-body"><div class="time-labels">`;
  HOURS.forEach(h => html += `<div class="time-label" style="height:${HOUR_H}px">${pad(h)} ${h < 12 ? 'AM' : 'PM'}</div>`);
  html += `</div>`;
  days.forEach(d => {
    const today     = isSameDay(d, TODAY);
    const dateStr   = dateToStr(d);
    const evs       = getEventsForDay(d);
    const cols      = computeEventColumns(evs);
    const isWeekend = d.getDay() === 0 || d.getDay() === 6;
    const isJF      = JOURS_FERIES.has(dateStr);
    html += `<div class="day-col${today ? ' today-col' : ''}${isWeekend ? ' weekend-col' : ''}${isJF ? ' jf-col' : ''}" data-date="${dateStr}">`;
    if (isJF) html += `<div class="jf-overlay">Jour férié</div>`;
    HOURS.forEach(h => html += `<div class="hour-cell" style="height:${HOUR_H}px" data-date="${dateStr}" data-hour="${h}" onclick="handleCellClick('${dateStr}',${h})"></div>`);
    cols.forEach(({ev, col, total}) => html += renderEventBlock(ev, col, total));
    if (today) html += `<div class="now-line" style="top:${getNowTop()}px"><span class="now-dot"></span></div>`;
    html += `</div>`;
  });
  html += `</div></div>`;
  document.getElementById('calendarContainer').innerHTML = html;
  initDragDrop();
}

// ==================== DAY VIEW ====================
function renderDay() {
  const TODAY   = new Date(2026, 4, 6);
  const today   = isSameDay(currentDate, TODAY);
  const isJFDay = JOURS_FERIES.has(dateToStr(currentDate));
  setPeriodLabel(`${getDayAbbr(currentDate)} ${currentDate.getDate()} ${getMonthName(currentDate)}${isJFDay ? ' 🎌 Jour férié' : ''}`);
  const HOURS   = range(HOUR_START, HOUR_END);
  const dateStr = dateToStr(currentDate);
  const evs     = getEventsForDay(currentDate);
  const cols    = computeEventColumns(evs);
  const isWeekend = currentDate.getDay() === 0 || currentDate.getDay() === 6;

  let html = `<div class="week-grid week-grid-day">
    <div class="week-header sticky-header">
      <div class="time-gutter tz-cell"><span class="tz-label">GMT+02</span></div>
      <div class="day-col-header${today ? ' today' : ''}${isJFDay ? ' jf-header' : ''}">
        <span class="day-abbr">${getDayAbbr(currentDate)}.</span>
        <span class="day-num${today ? ' today-num' : ''}">${currentDate.getDate()}</span>
        ${isJFDay ? '<span class="jf-label">Férié</span>' : ''}
      </div>
    </div>
    <div class="allday-row"><div class="time-gutter allday-lbl">journée</div><div class="allday-cell"></div></div>
    <div class="time-body"><div class="time-labels">`;
  HOURS.forEach(h => html += `<div class="time-label" style="height:${HOUR_H}px">${pad(h)} ${h < 12 ? 'AM' : 'PM'}</div>`);
  html += `</div><div class="day-col${today ? ' today-col' : ''}${isWeekend ? ' weekend-col' : ''}${isJFDay ? ' jf-col' : ''} day-col-full" data-date="${dateStr}">`;
  if (isJFDay) html += `<div class="jf-overlay">Jour férié</div>`;
  HOURS.forEach(h => html += `<div class="hour-cell" style="height:${HOUR_H}px" data-date="${dateStr}" data-hour="${h}" onclick="handleCellClick('${dateStr}',${h})"></div>`);
  cols.forEach(({ev, col, total}) => html += renderEventBlock(ev, col, total));
  if (today) html += `<div class="now-line" style="top:${getNowTop()}px"><span class="now-dot"></span></div>`;
  html += `</div></div></div>`;
  document.getElementById('calendarContainer').innerHTML = html;
  initDragDrop();
}

// ==================== MONTH VIEW ====================
function renderMonth() {
  const MONTHS_FR = ['Janvier','Février','Mars','Avril','Mai','Juin','Juillet','Août','Septembre','Octobre','Novembre','Décembre'];
  const TODAY = new Date(2026, 4, 6);
  const y = currentDate.getFullYear(), m = currentDate.getMonth();
  setPeriodLabel(`${MONTHS_FR[m]} ${y}`);
  const first    = new Date(y, m, 1);
  const last     = new Date(y, m + 1, 0);
  const startDay = first.getDay();
  let html = `<div class="month-grid">
    <div class="month-header-row">`;
  ['Dim','Lun','Mar','Mer','Jeu','Ven','Sam'].forEach(d => html += `<div class="month-col-name">${d}</div>`);
  html += `</div><div class="month-cells">`;
  for (let i = 0; i < startDay; i++) html += `<div class="month-cell empty"></div>`;
  for (let d = 1; d <= last.getDate(); d++) {
    const dt = new Date(y, m, d);
    const isToday   = isSameDay(dt, TODAY);
    const isWeekend = dt.getDay() === 0 || dt.getDay() === 6;
    const isJF      = JOURS_FERIES.has(dateToStr(dt));
    const evs = getEventsForDay(dt);
    html += `<div class="month-cell${isToday ? ' today-cell' : ''}${isWeekend ? ' weekend-cell' : ''}${isJF ? ' jf-cell' : ''}" onclick="jumpToDay('${dateToStr(dt)}')">
      <span class="month-day-num${isToday ? ' today-num' : ''}">${d}</span>${isJF ? '<span class="month-jf-badge">Férié</span>' : ''}`;
    evs.slice(0, 3).forEach(ev => {
      const isIA  = iaEventIds.has(ev.id);
      const dos   = ev.chantier_id ? CHANTIERS.find(x => x.id === ev.chantier_id) : null;
      const numRef     = dos ? `#${dos.id} · ${dos.reference}` : ev.title;
      const prodTemps  = dos && dos.temps_fabrication
        ? `${getOuvrageLabel(dos)} · ${dos.temps_fabrication}h`
        : (dos ? getOuvrageLabel(dos) : '');
      const clientLine = dos?.client || ev.client || '';
      html += `<div class="month-event${isIA ? ' ia-event' : ''}"
        style="background:${ev.color}"
        onclick="event.stopPropagation();openEventDetail('${ev.id}')">
        <div class="month-ev-ref">${ev.type==='reservation'?'🔒 ':''}${numRef}</div>
        ${prodTemps  ? `<div class="month-ev-details">${prodTemps}</div>`  : ''}
        ${clientLine ? `<div class="month-ev-details">${clientLine}</div>` : ''}
      </div>`;
    });
    if (evs.length > 3) html += `<div class="month-more">+${evs.length - 3}</div>`;
    html += `</div>`;
  }
  html += `</div></div>`;
  document.getElementById('calendarContainer').innerHTML = html;
}

// ==================== YEAR VIEW ====================
function renderYear() {
  const TODAY = new Date(2026, 4, 6);
  const MONTHS_FR = ['Jan','Fév','Mar','Avr','Mai','Jun','Jul','Aoû','Sep','Oct','Nov','Déc'];
  const y = currentDate.getFullYear();
  setPeriodLabel(String(y));
  let html = `<div class="year-grid">`;
  for (let m = 0; m < 12; m++) {
    const fd = new Date(y, m, 1), sd = fd.getDay(), nd = new Date(y, m + 1, 0).getDate();
    const evCount = getFilteredEvents().filter(ev => {
      const d = new Date(ev.date_start);
      return d.getFullYear() === y && d.getMonth() === m;
    }).length;
    html += `<div class="year-month" onclick="jumpToMonth(${y},${m})">
      <div class="year-month-name">${MONTHS_FR[m]}</div>
      <div class="year-mini-grid">`;
    ['D','L','M','M','J','V','S'].forEach(n => html += `<div class="ymg-name">${n}</div>`);
    for (let i = 0; i < sd; i++) html += `<div></div>`;
    for (let d = 1; d <= nd; d++) {
      const dt = new Date(y, m, d);
      const isWeekend = dt.getDay() === 0 || dt.getDay() === 6;
      html += `<div class="ymg-day${isSameDay(dt, TODAY) ? ' today' : ''}${isWeekend ? ' weekend' : ''}">${d}</div>`;
    }
    html += `</div>`;
    if (evCount) html += `<div class="year-ev-count">${evCount} chantier${evCount > 1 ? 's' : ''}</div>`;
    html += `</div>`;
  }
  html += `</div>`;
  document.getElementById('calendarContainer').innerHTML = html;
}

function jumpToMonth(y, m) {
  currentDate = new Date(y, m, 1); currentView = 'mois';
  document.querySelectorAll('.view-btn').forEach(b => b.classList.toggle('active', b.dataset.view === 'mois'));
  renderView();
}
function jumpToDay(ds) {
  currentDate = new Date(ds); currentView = 'jour';
  document.querySelectorAll('.view-btn').forEach(b => b.classList.toggle('active', b.dataset.view === 'jour'));
  renderView();
}

// ==================== EVENT FILTERING ====================
function getEventsForDay(date) {
  const ds = dateToStr(date);
  return getFilteredEvents().filter(ev => ds >= ev.date_start && ds <= ev.date_end);
}

// ==================== COLUMN LAYOUT (no overlap) ====================
function computeEventColumns(evs) {
  const sorted = [...evs].sort((a, b) => a.heure_start.localeCompare(b.heure_start));
  const result = [], cols = [];
  sorted.forEach(ev => {
    let placed = false;
    for (let c = 0; c < cols.length; c++) {
      const last = cols[c][cols[c].length - 1];
      if (timeToMin(ev.heure_start) >= timeToMin(last.heure_end)) {
        cols[c].push(ev); result.push({ev, col: c, total: 0}); placed = true; break;
      }
    }
    if (!placed) { cols.push([ev]); result.push({ev, col: cols.length - 1, total: 0}); }
  });
  result.forEach(r => r.total = cols.length);
  return result;
}

// ==================== RENDER EVENT ====================
function renderEventBlock(ev, col, total) {
  const [sh, sm] = ev.heure_start.split(':').map(Number);
  const [eh, em] = ev.heure_end.split(':').map(Number);
  const top    = ((sh - HOUR_START) + sm / 60) * HOUR_H;
  const height = Math.max(((eh - sh) + (em - sm) / 60) * HOUR_H, 28);
  const pct    = 100 / total;
  const left   = `calc(${col * pct}% + 3px)`;
  const width  = `calc(${pct}% - 6px)`;
  const collab   = COLLABORATEURS.find(c => c.id === ev.collaborateur_id);
  const isRes    = ev.type === 'reservation';
  const isIA     = iaEventIds.has(ev.id);
  const dossier  = ev.chantier_id ? CHANTIERS.find(c => c.id === ev.chantier_id) : null;
  const urgence  = dossier?.urgence || '';
  const statut   = dossier?.statut || '';
  const statutDef= STATUTS_DEF[statut];
  const urgDot   = urgence === 'urgent' ? '🔴' : urgence === 'haute' ? '🟠' : '';
  const phaseColor = statutDef ? PHASES[statutDef.phase]?.color || ev.color : ev.color;

  // Rich content lines
  const numRef   = dossier ? `#${dossier.id} · ${dossier.reference}` : ev.title;
  const ouvrage  = dossier ? getOuvrageLabel(dossier) : '';
  const tempsH   = dossier?.temps_fabrication ? `${dossier.temps_fabrication}h` : '';
  const clientL  = dossier?.client || ev.client || '';
  const collabN  = collab ? collab.nom : '';   // ← nom collaborateur (pas la référence)

  // Height-based detail level
  const tall = height >= 64;
  const spacious = height >= 96;

  return `<div class="cal-event${isRes?' is-reservation':''}${isIA?' is-ia':''}${urgence==='urgent'?' ev-urgent':''}"
    data-ev-id="${ev.id}"
    style="top:${top}px;height:${height}px;left:${left};width:${width};background:${ev.color}15;border-left:3px solid ${ev.color};color:${ev.color}"
    draggable="true"
    ondragstart="onEventDragStart(event,'${ev.id}')"
    onclick="openEventDetail('${ev.id}')"
    title="${numRef}${ouvrage?' · '+ouvrage:''}${clientL?' · '+clientL:''}">
    <div class="ev-title">${urgDot?urgDot+' ':''}${isIA?'🤖 ':''}${isRes?'🔒 ':''}${numRef}</div>
    ${tall && ouvrage ? `<div class="ev-line ev-ouvrage">${ouvrage}${tempsH?' · '+tempsH:''}</div>` : ''}
    ${tall ? `<div class="ev-line ev-meta">${clientL}${collabN?' · '+collabN:''}</div>` : ''}
    ${statut && !isRes ? `<div class="ev-statut-bar" style="background:${phaseColor}"></div>` : ''}
  </div>`;
}

function handleCellClick(dateStr, hour) { openCreateModal('chantier', dateStr, hour); }

// ==================== NOW LINE ====================
function getNowTop() {
  const now = new Date();
  return ((now.getHours() - HOUR_START) + now.getMinutes() / 60) * HOUR_H;
}

// ==================== DRAG & DROP ====================
// FIX: when dragging a multi-day event, only update date_start/date_end to the dropped day
// but preserve the START and END dates relative distance if single day → keep single day
function onEventDragStart(e, evId) {
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', evId);
  const ev = PLANNING_EVENTS.find(x => x.id === evId);
  if (!ev) return;
  const ghost = document.getElementById('dragGhost');
  ghost.textContent = ev.title;
  ghost.style.background = ev.color;
  ghost.style.display = 'block';
  e.dataTransfer.setDragImage(ghost, 60, 20);
  setTimeout(() => ghost.style.display = 'none', 0);
}

function initDragDrop() {
  document.querySelectorAll('.day-col').forEach(col => {
    col.addEventListener('dragover', e => { e.preventDefault(); col.classList.add('drag-over'); });
    col.addEventListener('dragleave', e => {
      // Only remove if not entering a child
      if (!col.contains(e.relatedTarget)) col.classList.remove('drag-over');
    });
    col.addEventListener('drop', e => {
      e.preventDefault(); col.classList.remove('drag-over');
      const evId = e.dataTransfer.getData('text/plain');
      const ev   = PLANNING_EVENTS.find(x => x.id === evId);
      if (!ev) return;
      const dateStr = col.dataset.date; if (!dateStr) return;

      // Compute hour from Y pos
      const rect      = col.getBoundingClientRect();
      const scrollTop = col.closest('.time-body')?.scrollTop || 0;
      const relY      = e.clientY - rect.top + scrollTop;
      const totalMins = (relY / HOUR_H) * 60 + HOUR_START * 60;
      const snapMins  = Math.round(totalMins / 15) * 15;
      const newStartH = Math.max(HOUR_START, Math.min(18, Math.floor(snapMins / 60)));
      const newStartM = snapMins % 60;

      // Preserve duration
      const [sh, sm] = ev.heure_start.split(':').map(Number);
      const [eh, em] = ev.heure_end.split(':').map(Number);
      const dur = (eh - sh) * 60 + (em - sm);

      // FIX: compute date span. If event spanned multiple days, compute span in days
      const origStart = new Date(ev.date_start);
      const origEnd   = new Date(ev.date_end);
      const spanDays  = Math.round((origEnd - origStart) / 86400000);

      // New start = dropped date
      const newStart = new Date(dateStr);
      const newEnd   = new Date(newStart);
      newEnd.setDate(newEnd.getDate() + spanDays);

      ev.date_start  = dateToStr(newStart);
      ev.date_end    = dateToStr(newEnd);

      const s   = newStartH * 60 + newStartM;
      const end = s + dur;
      ev.heure_start = `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
      ev.heure_end   = `${pad(Math.floor(end / 60))}:${pad(end % 60)}`;

      // Also update linked chantier dates
      const c = CHANTIERS.find(x => x.id === ev.chantier_id);
      if (c) { c.planifie_le = ev.date_start; c.fin_production = ev.date_end; }

      renderView();
      showToast(`📅 ${ev.title} → ${formatDate(newStart)}`);
    });
  });
}

// ==================== SEARCH ====================
function toggleSearch() {
  const bar = document.getElementById('searchBar');
  bar.classList.toggle('open');
  if (bar.classList.contains('open')) document.getElementById('searchInput').focus();
  else { document.getElementById('searchInput').value = ''; document.getElementById('searchResults').innerHTML = ''; }
}
function doSearch() {
  const q   = document.getElementById('searchInput').value.toLowerCase().trim();
  const res = document.getElementById('searchResults');
  if (!q) { res.innerHTML = ''; return; }
  const matches = CHANTIERS.filter(c =>
    String(c.id).includes(q) || c.reference.toLowerCase().includes(q) ||
    c.client.toLowerCase().includes(q) || c.statut.toLowerCase().includes(q)
  ).slice(0, 8);
  if (!matches.length) { res.innerHTML = '<div class="no-results">Aucun résultat</div>'; return; }
  res.innerHTML = matches.map(c => `
    <div class="search-result-item" onclick="openChantierDetail(${c.id})">
      <span class="sr-num">#${c.id}</span>
      <span class="sr-ref">${c.reference}</span>
      <span class="sr-client">${c.client || '—'}</span>
      ${statutBadge(c.statut)}
    </div>`).join('');
}

// ==================== MODALS ====================
function openCreateModal(type, dateStr, hour) {
  document.getElementById('modalTitle').textContent = type === 'chantier' ? '📋 Nouveau dossier' : '🔒 Nouvelle réservation';
  document.getElementById('modalBody').innerHTML = type === 'chantier'
    ? buildChantierForm(dateStr, hour)
    : buildReservationForm(dateStr, hour);
  document.getElementById('modalOverlay').classList.add('open');
  document.getElementById('modal').classList.add('open');
}
function closeModal() {
  document.getElementById('modalOverlay').classList.remove('open');
  document.getElementById('modal').classList.remove('open');
}
function closeDetailModal() {
  document.getElementById('detailOverlay').classList.remove('open');
  document.getElementById('detailModal').classList.remove('open');
}

// -------------------- CREATE CHANTIER --------------------
function buildChantierForm(dateStr, hour) {
  const collabOpts = COLLABORATEURS.map(c => `<option value="${c.id}">${c.nom}</option>`).join('');
  const ouvragOpts = Object.keys(TEMPS_FABRICATION).map(k => `<option value="${k}">${k}</option>`).join('');
  const d  = dateStr || '';
  const hs = hour ? pad(hour) + ':00' : '07:00';
  const he = hour ? pad(Math.min(hour + 2, 18)) + ':00' : '15:30';
  return `
  <div class="form-grid form-compact">
    <div class="form-group full-width">
      <label>Référence *</label>
      <input type="text" id="f_reference" placeholder="Ex: SERR-AF 26/05001" />
    </div>
    <div class="form-group">
      <label>Client</label>
      <select id="f_client"><option value="">— Sélectionner —</option>${CLIENTS.map(c=>`<option>${c}</option>`).join('')}</select>
    </div>
    <div class="form-group">
      <label>Urgence</label>
      <select id="f_urgence">
        <option value="normale">🟢 Normale</option>
        <option value="haute">🟠 Haute</option>
        <option value="urgent">🔴 Urgent</option>
      </select>
    </div>
    <div class="form-group">
      <label>Collaborateur</label>
      <select id="f_collab" onchange="onCollabChangeCreate()"><option value="">— Sélectionner —</option>${collabOpts}</select>
    </div>
    <div class="form-group">
      <label>Type d'ouvrage</label>
      <select id="f_ouvrage" onchange="onOuvrageChange()"><option value="">— Sélectionner —</option>${ouvragOpts}</select>
    </div>
    <div class="form-group">
      <label>Temps fab. (h)</label>
      <input type="number" id="f_temps" placeholder="Auto" oninput="autoCalcEnd()" />
    </div>
    <div class="form-group">
      <label>Livraison souhaitée</label>
      <input type="date" id="f_date_livraison" />
    </div>
    <div class="form-group">
      <label>Début planification</label>
      <input type="date" id="f_date_start" value="${d}" onchange="autoCalcEnd()" />
    </div>
    <div class="form-group">
      <label>Fin planification</label>
      <input type="date" id="f_date_end" value="${d}" />
    </div>
    <div class="ia-compat-box" id="iaCompatBox" style="display:none"><span id="iaCompatMsg"></span></div>
  </div>
  <input type="hidden" id="f_heure_start" value="${hs}" />
  <input type="hidden" id="f_heure_end"   value="${he}" />
  <input type="hidden" id="f_date_commande" value="${d}" />
  <input type="hidden" id="f_commentaire"   value="" />
  <div class="form-actions-row">
    <button class="form-btn form-btn-cancel" onclick="closeModal()">✕ Annuler</button>
    <div class="form-btn-group">
      <button class="form-btn form-btn-reserve" onclick="saveChantier('reserve')">📅 Réserver</button>
      <button class="form-btn form-btn-queue"   onclick="saveChantier('queue')">⚡ File IA</button>
      <button class="form-btn form-btn-create"  onclick="saveChantier('create')">✓ Créer</button>
    </div>
  </div>`;
}

function onOuvrageChange() {
  const ouvrage = document.getElementById('f_ouvrage').value;
  const tf = TEMPS_FABRICATION[ouvrage];
  if (tf) { document.getElementById('f_temps').value = tf.heures; autoCalcEnd(); checkCollabCompat(); }
}
function onCollabChangeCreate() { checkCollabCompat(); }
function checkCollabCompat() {
  const collabId = parseInt(document.getElementById('f_collab').value);
  const ouvrage  = document.getElementById('f_ouvrage').value;
  const box = document.getElementById('iaCompatBox');
  if (!collabId || !ouvrage) { box.style.display = 'none'; return; }
  const collab = COLLABORATEURS.find(c => c.id === collabId);
  const tf = TEMPS_FABRICATION[ouvrage];
  if (!collab || !tf) { box.style.display = 'none'; return; }
  const ok = tf.skills.some(s => collab.skills.includes(s));
  box.style.display = 'block';
  box.className = 'ia-compat-box ' + (ok ? 'compat-ok' : 'compat-warn');
  document.getElementById('iaCompatMsg').textContent = ok
    ? `✓ ${collab.nom} est compétent pour cet ouvrage`
    : `⚠ ${collab.nom} n'a pas les compétences requises (${tf.skills.join(', ')})`;
}
function autoCalcEnd() {
  const ds = document.getElementById('f_date_start').value;
  const t  = parseFloat(document.getElementById('f_temps').value) || 0;
  if (!ds || !t) return;
  let d = new Date(ds), remainH = t;
  advanceToWorkday(d);
  while (remainH > 0) {
    const dow  = d.getDay();
    const dayH = dow === 5 ? 7.3 : 7.8;
    remainH -= Math.min(remainH, dayH);
    if (remainH > 0) { d.setDate(d.getDate() + 1); advanceToWorkday(d); }
  }
  document.getElementById('f_date_end').value = dateToStr(d);
}

function saveChantier(mode = 'create') {
  // mode: 'create' | 'queue' | 'reserve'
  const ref = document.getElementById('f_reference').value.trim();
  if (!ref) { showToast('⚠ La référence est obligatoire', true); return; }
  const newId    = Math.max(...CHANTIERS.map(c => c.id), 0) + 1;
  const collabId = parseInt(document.getElementById('f_collab').value) || null;
  const collab   = COLLABORATEURS.find(c => c.id === collabId);
  const ds = document.getElementById('f_date_start').value;
  const de = document.getElementById('f_date_end').value;
  const hs = document.getElementById('f_heure_start').value;
  const he = document.getElementById('f_heure_end').value;

  const addToQueue   = mode === 'queue';
  const isReservation = mode === 'reserve';

  CHANTIERS.push({
    id: newId, reference: ref,
    urgence: document.getElementById('f_urgence')?.value || 'normale',
    client: document.getElementById('f_client').value,
    date_commande: document.getElementById('f_date_commande').value,
    commentaire: document.getElementById('f_commentaire')?.value || '',
    statut: isReservation ? 'Planifié' : (ds && collabId ? 'Planifié' : "A l'étude"),
    charge_affaire: 'Aucun', fabrique_par: collab ? collab.nom : 'Aucun',
    collaborateur_id_prefere: collabId || null,
    traitement: 'Aucun', coloris_ral: '', montant: '', cout_matiere: '',
    cout_traitement: '', cout_logistique: '',
    temps_fabrication: document.getElementById('f_temps').value,
    nb_colis: '', type_erreur: 'Aucune', descriptif: '',
    date_livraison: document.getElementById('f_date_livraison').value,
    planifie_le: ds, fin_production: de,
    en_attente_planning: addToQueue && !ds,
    est_reservation: isReservation
  });

  // Créer événement(s) planning
  const evClient = document.getElementById('f_client')?.value || '';
  const evColor  = collab ? collab.color : '#6366f1';

  if (isReservation) {
    // Réservation : place toujours un événement — utilise la date courante si aucune date saisie
    const startDate = ds ? new Date(ds) : new Date(currentDate);
    const endDate   = de ? new Date(de) : new Date(startDate);
    PLANNING_EVENTS.push({
      id: 'ev' + nextEvId++, chantier_id: newId, title: ref,
      client: evClient, collaborateur_id: collabId,
      date_start: dateToStr(startDate), date_end: dateToStr(endDate),
      heure_start: hs || '07:00', heure_end: he || '15:30',
      color: evColor, type: 'reservation'
    });
    if (collabId && !checkedCollabs.has(collabId)) { checkedCollabs.add(collabId); syncCollabCheckboxes(); }
  } else if (ds && collabId) {
    // Dossier manuel avec dates : blocs jours ouvrés
    const startDate = new Date(ds);
    const endDate   = new Date(de || ds);
    const workedDays = [];
    let cur = new Date(startDate);
    advanceToWorkday(cur);
    while (cur <= endDate) {
      if (isWorkday(cur)) workedDays.push(new Date(cur));
      cur = new Date(cur); cur.setDate(cur.getDate() + 1);
    }
    if (!workedDays.length) { const safe = new Date(startDate); advanceToWorkday(safe); workedDays.push(safe); }
    const blocks = buildWorkdayBlocks(workedDays);
    blocks.forEach(block => {
      PLANNING_EVENTS.push({
        id: 'ev' + nextEvId++, chantier_id: newId, title: ref,
        client: evClient, collaborateur_id: collabId,
        date_start: dateToStr(block[0]), date_end: dateToStr(block[block.length-1]),
        heure_start: hs || '07:00', heure_end: he || '15:30',
        color: evColor, type: 'chantier'
      });
    });
    if (!checkedCollabs.has(collabId)) { checkedCollabs.add(collabId); syncCollabCheckboxes(); }
  }

  closeModal(); renderView();
  updateIABadge(); renderSBQueueList(); renderSBAvailList();
  if (document.getElementById('iaPanel').classList.contains('visible')) {
    renderQueueList?.(); renderAvailableList?.();
  }

  const msgs = {
    create: `✓ Dossier #${newId} créé`,
    queue:  `✓ Dossier #${newId} ajouté à la file d'attente IA`,
    reserve:`✓ Dossier #${newId} réservé`
  };
  showToast(msgs[mode] || msgs.create);
}

// -------------------- CREATE RÉSERVATION --------------------
function buildReservationForm(dateStr, hour) {
  const collabOpts = COLLABORATEURS.map(c => `<option value="${c.id}">${c.nom}</option>`).join('');
  const d  = dateStr || '';
  const hs = hour ? pad(hour) + ':00' : '07:00';
  return `
  <div class="form-grid">
    <div class="form-group full-width"><label>Titre *</label><input type="text" id="f_title" placeholder="Ex: RÉSERVATION – ALDI Valenciennes" /></div>
    <div class="form-group"><label>Client</label><select id="f_client"><option value="">— Sélectionner —</option>${CLIENTS.map(c => `<option>${c}</option>`).join('')}</select></div>
    <div class="form-group"><label>Collaborateur assigné</label><select id="f_collab"><option value="">— Sélectionner —</option>${collabOpts}</select></div>
    <div class="form-group"><label>Date début *</label><input type="date" id="f_date_start" value="${d}" /></div>
    <div class="form-group"><label>Date fin</label><input type="date" id="f_date_end" value="${d}" /></div>
    <div class="form-group"><label>Heure début</label><input type="time" id="f_heure_start" value="${hs}" /></div>
    <div class="form-group"><label>Heure fin</label><input type="time" id="f_heure_end" value="17:00" /></div>
    <div class="form-group full-width"><label>Commentaire</label><textarea id="f_commentaire" rows="2" placeholder="Motif de la réservation…"></textarea></div>
  </div>
  <div class="form-actions">
    <button class="btn-secondary" onclick="closeModal()">Annuler</button>
    <button class="btn-reserver" onclick="saveReservation()">Créer la réservation</button>
  </div>`;
}

function saveReservation() {
  const title = document.getElementById('f_title').value.trim();
  if (!title) { showToast('⚠ Le titre est obligatoire', true); return; }
  const collabId = parseInt(document.getElementById('f_collab').value) || null;
  const collab   = COLLABORATEURS.find(c => c.id === collabId);
  PLANNING_EVENTS.push({
    id: 'ev' + nextEvId++, chantier_id: null, title,
    client: document.getElementById('f_client').value,
    collaborateur_id: collabId,
    date_start:  document.getElementById('f_date_start').value,
    date_end:    document.getElementById('f_date_end').value || document.getElementById('f_date_start').value,
    heure_start: document.getElementById('f_heure_start').value,
    heure_end:   document.getElementById('f_heure_end').value,
    color: collab ? collab.color : '#6366f1', type: 'reservation'
  });
  if (collabId && !checkedCollabs.has(collabId)) {
    checkedCollabs.add(collabId);
    syncCollabCheckboxes();
  }
  closeModal(); renderView();
  showToast('✓ Réservation créée');
}

// ==================== DETAIL MODALS ====================
function openEventDetail(evId) {
  const ev = PLANNING_EVENTS.find(e => e.id === evId);
  if (!ev) return;
  if (ev.type === 'chantier' && ev.chantier_id) openChantierDetail(ev.chantier_id, evId);
  else openReservationDetail(ev);
}
function openChantierDetail(id, evId) {
  const c = CHANTIERS.find(x => x.id === id); if (!c) return;
  const isIA = evId && iaEventIds.has(evId);
  document.getElementById('detailTitle').innerHTML = `<span class="detail-num">#${c.id}</span> ${c.reference}${isIA ? ' <span class="ia-badge">🤖 IA</span>' : ''}`;
  document.getElementById('detailBody').innerHTML  = buildChantierDetail(c, evId);
  document.getElementById('detailOverlay').classList.add('open');
  document.getElementById('detailModal').classList.add('open');
}

function buildChantierDetail(c, evId) {
  const isIA = evId && iaEventIds.has(evId);
  // Find linked event: try by evId first, then any event for this chantier
  const linkedEv = (evId ? PLANNING_EVENTS.find(e => e.id === evId) : null)
                 || PLANNING_EVENTS.find(e => e.chantier_id === c.id);
  const collabId = linkedEv ? linkedEv.collaborateur_id : null;
  const collab   = collabId ? COLLABORATEURS.find(x => x.id === collabId) : null;
  const collabOpts = COLLABORATEURS.map(x =>
    `<option value="${x.id}"${x.id === collabId ? ' selected' : ''}>${x.nom}</option>`
  ).join('');

  return `
  <div class="detail-tabs">
    <button class="tab-btn active" onclick="switchTab('infos',this)">Informations</button>
    <button class="tab-btn" onclick="switchTab('planning',this)">Planning</button>
    <button class="tab-btn" onclick="switchTab('financier',this)">Financier</button>
    <button class="tab-btn" onclick="switchTab('historique',this)">Historique</button>
  </div>

  <div class="tab-content active" id="tab-infos">
    <div class="form-grid form-grid-3">
      <div class="form-group full-width"><label>Référence</label><input type="text" id="d_reference" value="${esc(c.reference)}" /></div>
      <div class="form-group"><label>Client</label><select id="d_client">${CLIENTS.map(cl => `<option${c.client === cl ? ' selected' : ''}>${cl}</option>`).join('')}</select></div>
      <div class="form-group"><label>Statut</label><select id="d_statut">${STATUTS.map(s => `<option${c.statut === s ? ' selected' : ''}>${s}</option>`).join('')}</select></div>
      <div class="form-group"><label>Urgence</label>
        <select id="d_urgence">
          <option value="normale"${(c.urgence||'normale')==='normale'?' selected':''}>🟢 Normale</option>
          <option value="haute"${c.urgence==='haute'?' selected':''}>🟠 Haute</option>
          <option value="urgent"${c.urgence==='urgent'?' selected':''}>🔴 Urgent</option>
        </select>
      </div>
      <div class="form-group"><label>Type d'erreur</label><select id="d_type_erreur">${TYPE_ERREUR.map(s => `<option${c.type_erreur === s ? ' selected' : ''}>${s}</option>`).join('')}</select></div>
      <div class="form-group"><label>Chargé d'affaire</label><select id="d_charge_affaire">${CHARGES_AFFAIRE.map(x => `<option${c.charge_affaire === x ? ' selected' : ''}>${x}</option>`).join('')}</select></div>
      <div class="form-group">
        <label>Collaborateur assigné</label>
        ${evId || linkedEv
          ? `<select id="d_collab_ev" onchange="updateEventCollab('${linkedEv?.id||evId}',this.value)">${collabOpts}</select>`
          : `<input type="text" value="${collab ? collab.nom : '— Non assigné —'}" readonly />`
        }
        ${collab ? `<div class="collab-hint"><span class="collab-dot" style="background:${collab.color};display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:4px"></span>${collab.nom} · ${collab.skills.join(', ')}</div>` : ''}
      </div>
      <div class="form-group"><label>Fabriqué par</label><select id="d_fabrique_par">${FABRIQUES_PAR.map(x => `<option${c.fabrique_par === x ? ' selected' : ''}>${x}</option>`).join('')}</select></div>
      <div class="form-group"><label>Traitement</label><select id="d_traitement">${TRAITEMENTS.map(x => `<option${c.traitement === x ? ' selected' : ''}>${x}</option>`).join('')}</select></div>
      <div class="form-group"><label>Coloris RAL</label><input type="text" id="d_coloris_ral" value="${esc(c.coloris_ral)}" placeholder="Ex: RAL 7016" /></div>
      <div class="form-group"><label>Temps de fab. (h)</label><input type="number" id="d_temps" value="${c.temps_fabrication}" /></div>
      <div class="form-group"><label>Nombre de colis</label><input type="number" id="d_nb_colis" value="${c.nb_colis}" /></div>
      <div class="form-group full-width"><label>Descriptif</label><textarea id="d_descriptif" rows="3">${esc(c.descriptif)}</textarea></div>
    </div>
    <div class="form-actions">
      ${evId ? `<button class="btn-danger" onclick="deleteEventFromDetail('${evId}')">Supprimer l'événement</button>` : ''}
      <div style="flex:1"></div>
      <button class="btn-secondary" onclick="closeDetailModal()">Fermer</button>
      <button class="btn-primary" onclick="updateChantier(${c.id},'${evId||''}')">Mettre à jour</button>
    </div>
  </div>

  <div class="tab-content" id="tab-planning">
    <div class="workday-note">📅 Les dates sont automatiquement ajustées aux jours ouvrés (lun–ven, hors jours fériés) lors de la mise à jour.</div>
    <div class="form-grid form-grid-3">
      <div class="form-group"><label>Date de commande</label><input type="date" id="d_date_commande" value="${c.date_commande}" /></div>
      <div class="form-group"><label>Date livraison souhaitée</label><input type="date" id="d_date_livraison" value="${c.date_livraison}" /></div>
      <div class="form-group"><label>Planifié le (début)</label><input type="date" id="d_planifie_le" value="${c.planifie_le}" onchange="autoAdjustPlanifDate(this)" /></div>
      <div class="form-group"><label>Fin de production</label><input type="date" id="d_fin_production" value="${c.fin_production}" onchange="autoAdjustPlanifDate(this)" /></div>
    </div>
    <div class="form-actions">
      <button class="btn-secondary" onclick="closeDetailModal()">Fermer</button>
      <button class="btn-primary" onclick="updateChantier(${c.id},'${evId||''}')">Mettre à jour</button>
    </div>
  </div>

  <div class="tab-content" id="tab-financier">
    <div class="form-grid form-grid-3">
      <div class="form-group"><label>Montant (€)</label><input type="number" id="d_montant" value="${c.montant}" /></div>
      <div class="form-group"><label>Coût matière (€)</label><input type="number" id="d_cout_matiere" value="${c.cout_matiere}" /></div>
      <div class="form-group"><label>Coût traitement (€)</label><input type="number" id="d_cout_traitement" value="${c.cout_traitement}" /></div>
      <div class="form-group"><label>Coût logistique (€)</label><input type="number" id="d_cout_logistique" value="${c.cout_logistique}" /></div>
    </div>
    <div class="form-actions">
      <button class="btn-secondary" onclick="closeDetailModal()">Fermer</button>
      <button class="btn-primary" onclick="updateChantier(${c.id},'${evId||''}')">Mettre à jour</button>
    </div>
  </div>

  <div class="tab-content" id="tab-historique">
    <div class="historique-list">
      ${HISTORIQUE_EXEMPLE.map(h => {
        const def = STATUTS_DEF[h.statut] || { color:'#6b7280', bg:'#f3f4f6' };
        return `<div class="historique-item">
          <div class="histo-dot" style="background:${def.color}"></div>
          <div>
            <div class="histo-statut">${statutBadge(h.statut)}</div>
            <div class="histo-date">Le ${h.date} à ${h.heure}</div>
          </div>
        </div>`;
      }).join('')}
    </div>
  </div>`;
}

// FIX: update event collaborateur from detail modal (live)
function updateEventCollab(evId, newCollabId) {
  const ev     = PLANNING_EVENTS.find(e => e.id === evId); if (!ev) return;
  const collab = COLLABORATEURS.find(c => c.id === parseInt(newCollabId)); if (!collab) return;
  const chantierId = ev.chantier_id;
  // Update all events linked to this chantier (multi-bloc IA)
  PLANNING_EVENTS.forEach(e => {
    if (chantierId ? e.chantier_id === chantierId : e.id === evId) {
      e.collaborateur_id = collab.id;
      e.color = collab.color;
    }
  });
  // Persist the preference on the chantier so IA respects it
  const c = chantierId ? CHANTIERS.find(x => x.id === chantierId) : null;
  if (c) { c.collaborateur_id_prefere = collab.id; c.fabrique_par = collab.nom; }
  renderView();
}

function openReservationDetail(ev) {
  const collab = COLLABORATEURS.find(c => c.id === ev.collaborateur_id);
  const collabOpts = COLLABORATEURS.map(c =>
    `<option value="${c.id}"${c.id===ev.collaborateur_id?' selected':''}>${c.nom}</option>`
  ).join('');
  document.getElementById('detailTitle').innerHTML = `🔒 ${ev.title}`;
  document.getElementById('detailBody').innerHTML = `
  <div class="form-grid">
    <div class="form-group"><label>Client</label><input id="res_client" value="${ev.client||''}" /></div>
    <div class="form-group"><label>Collaborateur</label>
      <select id="res_collab"><option value="">— Sélectionner —</option>${collabOpts}</select>
    </div>
    <div class="form-group"><label>Du</label><input type="date" id="res_start" value="${ev.date_start}" /></div>
    <div class="form-group"><label>Au</label><input type="date" id="res_end" value="${ev.date_end}" /></div>
    <div class="form-group"><label>Heure début</label><input type="time" id="res_hs" value="${ev.heure_start}" /></div>
    <div class="form-group"><label>Heure fin</label><input type="time" id="res_he" value="${ev.heure_end}" /></div>
  </div>
  <div class="form-actions res-actions">
    <button class="btn-danger" onclick="deleteEvent('${ev.id}')">Supprimer</button>
    <div style="display:flex;gap:8px">
      <button class="btn-secondary" onclick="closeDetailModal()">Fermer</button>
      <button class="btn-secondary" onclick="planifierReservation('${ev.id}')">📅 Planifier…</button>
      <button class="btn-primary" onclick="updateReservation('${ev.id}')">✓ Modifier</button>
    </div>
  </div>`;
  document.getElementById('detailOverlay').classList.add('open');
  document.getElementById('detailModal').classList.add('open');
}

function updateReservation(evId) {
  const ev = PLANNING_EVENTS.find(e=>e.id===evId); if(!ev) return;
  ev.client       = document.getElementById('res_client')?.value || ev.client;
  ev.collaborateur_id = parseInt(document.getElementById('res_collab')?.value) || ev.collaborateur_id;
  ev.date_start   = document.getElementById('res_start')?.value || ev.date_start;
  ev.date_end     = document.getElementById('res_end')?.value   || ev.date_end;
  ev.heure_start  = document.getElementById('res_hs')?.value    || ev.heure_start;
  ev.heure_end    = document.getElementById('res_he')?.value    || ev.heure_end;
  const collab = COLLABORATEURS.find(c=>c.id===ev.collaborateur_id);
  if(collab) ev.color = collab.color;
  closeDetailModal(); renderView();
  showToast('✓ Réservation mise à jour');
}

function planifierReservation(evId) {
  // Convertit une réservation en dossier planifié → ouvre la fiche dossier pour compléter
  const ev = PLANNING_EVENTS.find(e=>e.id===evId); if(!ev) return;
  const dos = ev.chantier_id ? CHANTIERS.find(c=>c.id===ev.chantier_id) : null;
  if(dos){ ev.type='chantier'; dos.statut='Planifié'; dos.planifie_le=ev.date_start; }
  closeDetailModal(); renderView();
  if(dos) setTimeout(()=>openChantierDetail(dos.id), 100);
  showToast('✓ Réservation convertie en dossier planifié');
}

function switchTab(tab, btn) {
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));
  document.getElementById('tab-' + tab).classList.add('active');
}

// Auto-adjust a date field to next workday if user picks WE/JF
function autoAdjustPlanifDate(input) {
  if (!input.value) return;
  const d = new Date(input.value);
  advanceToWorkday(d);
  const adjusted = dateToStr(d);
  if (adjusted !== input.value) {
    input.value = adjusted;
    input.style.borderColor = 'var(--orange)';
    setTimeout(() => input.style.borderColor = '', 1500);
    showToast('📅 Date ajustée au prochain jour ouvré', false);
  }
}

// FIX: updateChantier also updates the linked planning event dates
function updateChantier(id, evId) {
  const c = CHANTIERS.find(x => x.id === id); if (!c) return;
  c.reference      = document.getElementById('d_reference').value;
  c.client         = document.getElementById('d_client').value;
  c.statut         = document.getElementById('d_statut').value;
  c.urgence        = document.getElementById('d_urgence')?.value || c.urgence || 'normale';
  c.type_erreur    = document.getElementById('d_type_erreur').value;
  c.charge_affaire = document.getElementById('d_charge_affaire').value;
  c.fabrique_par   = document.getElementById('d_fabrique_par').value;
  c.traitement     = document.getElementById('d_traitement').value;
  c.coloris_ral    = document.getElementById('d_coloris_ral').value;
  c.descriptif     = document.getElementById('d_descriptif').value;
  c.temps_fabrication = document.getElementById('d_temps').value;
  c.nb_colis       = document.getElementById('d_nb_colis').value;

  if (document.getElementById('d_date_commande')) {
    c.date_commande  = document.getElementById('d_date_commande').value;
    c.date_livraison = document.getElementById('d_date_livraison').value;
    // FIX: also update linked planning event when dates change
    const newStart = document.getElementById('d_planifie_le').value;
    const newEnd   = document.getElementById('d_fin_production').value;
    if (newStart !== c.planifie_le || newEnd !== c.fin_production) {
      c.planifie_le    = newStart;
      c.fin_production = newEnd;
      // Update the planning event
      if (evId) {
        const ev = PLANNING_EVENTS.find(e => e.id === evId);
        if (ev && newStart) { ev.date_start = newStart; ev.date_end = newEnd || newStart; }
      } else {
        // Find any event linked to this chantier
        const ev = PLANNING_EVENTS.find(e => e.chantier_id === id);
        if (ev && newStart) { ev.date_start = newStart; ev.date_end = newEnd || newStart; }
      }
    }
  }
  if (document.getElementById('d_montant')) {
    c.montant         = document.getElementById('d_montant').value;
    c.cout_matiere    = document.getElementById('d_cout_matiere').value;
    c.cout_traitement = document.getElementById('d_cout_traitement').value;
    c.cout_logistique = document.getElementById('d_cout_logistique').value;
  }
  closeDetailModal(); renderView();
  showToast('✓ Chantier mis à jour');
}

function deleteEvent(evId) {
  const ev = PLANNING_EVENTS.find(e => e.id === evId);
  const chantierId = ev ? ev.chantier_id : null;

  if (chantierId) {
    // Supprimer TOUS les blocs liés à ce dossier (multi-semaines IA)
    const linkedIds = PLANNING_EVENTS
      .filter(e => e.chantier_id === chantierId)
      .map(e => e.id);
    const count = linkedIds.length;
    PLANNING_EVENTS = PLANNING_EVENTS.filter(e => e.chantier_id !== chantierId);
    linkedIds.forEach(id => iaEventIds.delete(id));
    // Réinitialiser les dates du chantier
    const c = CHANTIERS.find(x => x.id === chantierId);
    if (c) {
      c.planifie_le = ''; c.fin_production = '';
      c.statut = "A l'étude"; c.fabrique_par = 'Aucun';
      delete c._iaScheduled;
    }
    closeDetailModal(); renderView();
    showToast(`${count > 1 ? count + ' blocs supprimés' : 'Événement supprimé'}`);
  } else {
    // Réservation ou événement sans chantier lié
    PLANNING_EVENTS = PLANNING_EVENTS.filter(e => e.id !== evId);
    iaEventIds.delete(evId);
    closeDetailModal(); renderView();
    showToast('Événement supprimé');
  }
}
function deleteEventFromDetail(evId) { deleteEvent(evId); }

// ==================== CLEAR PLANNING ====================
function clearMyPlanning() {
  if (!confirm('Supprimer tous les événements créés manuellement ?')) return;
  PLANNING_EVENTS = PLANNING_EVENTS.filter(ev => iaEventIds.has(ev.id));
  renderView(); showToast('Planning manuel effacé');
}

function clearIAPlanning() {
  if (!confirm('Supprimer tous les événements générés par l\'IA ?')) return;
  PLANNING_EVENTS.filter(ev => iaEventIds.has(ev.id)).forEach(ev => {
    const c = CHANTIERS.find(x => x.id === ev.chantier_id);
    if (c) { c.planifie_le = ''; c.fin_production = ''; c.statut = "A l'étude"; c.fabrique_par = 'Aucun'; delete c._iaScheduled; }
  });
  PLANNING_EVENTS = PLANNING_EVENTS.filter(ev => !iaEventIds.has(ev.id));
  iaEventIds.clear();
  iaGenerated   = false;
  iaLastResults = null;
  checkedCollabs.clear();
  collabInteracted = false;
  syncCollabCheckboxes();
  renderView();
  buildIAPanelContent();
  showToast('Planning IA effacé');
}

function clearAllPlanning() {
  if (!confirm('Supprimer TOUS les événements du planning ?')) return;
  PLANNING_EVENTS.forEach(ev => {
    const c = CHANTIERS.find(x => x.id === ev.chantier_id);
    if (c) { c.planifie_le = ''; c.fin_production = ''; c.statut = "A l'étude"; c.fabrique_par = 'Aucun'; delete c._iaScheduled; }
  });
  PLANNING_EVENTS = [];
  iaEventIds.clear();
  iaGenerated   = false;
  iaLastResults = null;
  checkedCollabs.clear();
  collabInteracted = false;
  syncCollabCheckboxes();
  renderView();
  buildIAPanelContent();
  showToast('Planning entièrement effacé');
}

function toggleDarkMode() {
  document.body.classList.toggle('dark');
  localStorage.setItem('darkMode', document.body.classList.contains('dark') ? '1' : '0');
}
function initDarkMode() {
  if (localStorage.getItem('darkMode') === '1') document.body.classList.add('dark');
}

// On mobile: open IA panel (slide from top) + show queue
function openMobileIAPanel() {
  // Open the IA body in the sidebar + open the panel
  const body = document.getElementById('iaBody');
  const chev = document.getElementById('iaChevron');
  if (body) body.classList.remove('hidden');
  if (chev) chev.classList.add('open');
  renderSBQueueList();
  // Also trigger the top IA panel (with the generation UI)
  openIAPlanningPanel();
}
// On mobile: open sidebar and scroll to collab section
function openSidebarAtCollabs() {
  toggleMobileSidebar();
  // Expand collab list if not already open
  setTimeout(() => {
    const list = document.getElementById('collabList');
    const chev = document.getElementById('collabChevron');
    if (list && list.classList.contains('hidden')) {
      list.classList.remove('hidden');
      if (chev) chev.classList.add('open');
    }
    // Scroll sidebar to collab section
    const toggle = document.getElementById('collabToggle');
    if (toggle) toggle.scrollIntoView({ behavior:'smooth', block:'center' });
  }, 300);
}

function openNavDrawer() {
  document.getElementById('navDrawer').classList.add('open');
  document.getElementById('navOverlay').classList.add('open');
}
function closeNavDrawer() {
  document.getElementById('navDrawer')?.classList.remove('open');
  document.getElementById('navOverlay')?.classList.remove('open');
}

// ---- MOBILE SIDEBAR ----
function toggleMobileSidebar() {
  const sb = document.getElementById('sidebar');
  const ov = document.getElementById('mobileSidebarOverlay');
  const isOpen = sb.classList.contains('mobile-open');
  if (isOpen) { closeMobileSidebar(); }
  else {
    sb.classList.add('mobile-open');
    if (ov) { ov.style.display='block'; requestAnimationFrame(()=>ov.classList.add('open')); }
  }
}
function closeMobileSidebar() {
  document.getElementById('sidebar')?.classList.remove('mobile-open');
  const ov = document.getElementById('mobileSidebarOverlay');
  if (ov) {
    ov.classList.remove('open');
    setTimeout(()=>{ ov.style.display='none'; }, 250);
  }
}
function setMobileView(btn) {
  document.querySelectorAll('.mob-vpill').forEach(b=>b.classList.remove('active'));
  btn.classList.add('active');
  // Also sync desktop pills
  document.querySelectorAll('.sb-vpill').forEach(b=>{
    b.classList.toggle('active', b.dataset.view===btn.dataset.view);
  });
  currentView = btn.dataset.view;
  renderView();
}

// ---- RESPONSIVE INIT ----
function initResponsive() {
  const mq = window.matchMedia('(max-width:768px)');
  function apply(e) {
    if (!e.matches) closeMobileSidebar(); // close on desktop resize
  }
  mq.addEventListener('change', apply);
  apply(mq);
}
function toggleNavGroup(el) {
  const sub  = el.nextElementSibling;
  const chev = el.querySelector('.nav-group-chev');
  sub.classList.toggle('hidden');
  chev.style.transform = sub.classList.contains('hidden') ? 'rotate(-90deg)' : 'rotate(0deg)';
}
function openDashboard() {
  window.open('dashboard.html', '_blank');
}

// ==================== IA PANEL (slide from top) ====================
function openIAPlanningPanel() {
  document.getElementById('iaPanel').classList.add('visible');
  showIAPanel();
}
function closeIAPlanningPanel() {
  document.getElementById('iaPanel').classList.remove('visible');
}
function toggleIAPanel() {
  const body = document.getElementById('iaBody');
  const chev = document.getElementById('iaChevron');
  body.classList.toggle('hidden');
  chev.classList.toggle('open');
  if(!body.classList.contains('hidden')) {
    renderSBQueueList();
    renderSBAvailList();
  }
}

// ==================== SIDEBAR IA TABS ====================
let sbIATab = 'queue'; // 'queue' | 'avail'

function switchIATab(tab) {
  sbIATab = tab;
  document.getElementById('tabQueue').classList.toggle('active', tab==='queue');
  document.getElementById('tabAvail').classList.toggle('active', tab==='avail');
  document.getElementById('sbQueueList').classList.toggle('hidden', tab!=='queue');
  document.getElementById('sbAvailList').classList.toggle('hidden', tab!=='avail');
}

function onIASearch() {
  renderSBQueueList();
  renderSBAvailList();
}

function updateIABadge() {
  const n = CHANTIERS.filter(c=>c.en_attente_planning).length;
  const badge = document.getElementById('iaQueueBadge');
  if(badge){ badge.textContent=n; badge.style.display=n>0?'inline-flex':'none'; }
  const mobBadge = document.getElementById('mobileIABadge');
  if(mobBadge){ mobBadge.textContent=n||''; mobBadge.style.display=n>0?'flex':'none'; }
}

function renderSBQueueList() {
  const q = (document.getElementById('iaSearchInput')?.value||'').toLowerCase();
  // Sort by id desc (most recently created = highest id)
  const all = CHANTIERS.filter(c=>c.en_attente_planning)
    .sort((a,b)=>b.id-a.id);
  const list = all.filter(c=>!q||c.reference.toLowerCase().includes(q)||String(c.id).includes(q)||(c.client||'').toLowerCase().includes(q));

  const el = document.getElementById('sbQueueList'); if(!el) return;

  // Update badges
  const badge = document.getElementById('iaQueueBadge');
  if(badge){ badge.textContent=all.length; badge.style.display=all.length>0?'inline-flex':'none'; }

  const urgIcon = u=>u==='urgent'?'🔴':u==='haute'?'🟠':'🟢';

  if(!all.length){
    el.innerHTML='<div class="sb-ia-empty">Aucun dossier en attente.<br>Créez un dossier et cliquez "File d\'attente IA".</div>';
    return;
  }
  el.innerHTML = list.map(c=>`
    <div class="sb-ia-item">
      <span class="sb-ia-urg">${urgIcon(c.urgence)}</span>
      <div class="sb-ia-info" onclick="openChantierDetail(${c.id})" style="cursor:pointer;flex:1;min-width:0">
        <div class="sb-ia-ref">#${c.id} ${c.reference.length>22?c.reference.slice(0,22)+'…':c.reference}</div>
        <div class="sb-ia-sub">${c.client||'—'}${c.temps_fabrication?' · '+c.temps_fabrication+'h':''}</div>
      </div>
      <button class="sb-ia-open" onclick="openChantierDetail(${c.id})" title="Ouvrir le dossier">
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
      </button>
      <button class="sb-ia-rm" onclick="removeFromQueue(${c.id})" title="Retirer">✕</button>
    </div>`).join('');
}

function renderSBAvailList() {
  const q = (document.getElementById('iaSearchInput')?.value||'').toLowerCase();
  const list = CHANTIERS.filter(c=>{
    const def=STATUTS_DEF[c.statut];
    return (def?def.planifiable:c.statut==="A l'étude") && !c.planifie_le && !c.en_attente_planning;
  }).filter(c=>!q||c.reference.toLowerCase().includes(q)||String(c.id).includes(q)||(c.client||'').toLowerCase().includes(q))
    .sort((a,b)=>{
      const uo={urgent:0,haute:1,normale:2};
      const d=(uo[a.urgence]??2)-(uo[b.urgence]??2);
      if(d!==0)return d;
      const da=a.date_livraison?new Date(a.date_livraison):new Date(9999,0,1);
      const db=b.date_livraison?new Date(b.date_livraison):new Date(9999,0,1);
      return da-db;
    });
  const el = document.getElementById('sbAvailList'); if(!el) return;
  const urgIcon = u=>u==='urgent'?'🔴':u==='haute'?'🟠':'🟢';
  if(!list.length){ el.innerHTML='<div class="sb-ia-empty">Aucun dossier disponible.</div>'; return; }
  el.innerHTML = `<div class="sb-avail-addall"><button onclick="addAllToQueue()">Tout ajouter →</button></div>`+
    list.map(c=>`
    <div class="sb-ia-item sb-ia-item-avail" onclick="addToQueue(${c.id})">
      <span class="sb-ia-urg">${urgIcon(c.urgence)}</span>
      <div class="sb-ia-info">
        <div class="sb-ia-ref">#${c.id} ${c.reference.length>22?c.reference.slice(0,22)+'…':c.reference}</div>
        <div class="sb-ia-sub">${c.client||'—'}${c.temps_fabrication?' · '+c.temps_fabrication+'h':''}</div>
      </div>
      <button class="sb-ia-add" onclick="event.stopPropagation();addToQueue(${c.id})" title="Ajouter">+</button>
    </div>`).join('');
}

// ==================== IA PANEL ====================
function showIAPanel() {
  document.getElementById('iaPanel').classList.add('visible');
  if (iaGenerated && iaLastResults) renderIAResults(iaLastResults);
  else buildIAPanelContent();
}
function hideIAPanel() {
  document.getElementById('iaPanel').classList.remove('visible');
}

function buildIAPanelContent() {
  document.getElementById('iaSuggestions').innerHTML = `
    <div class="ia-single-col">
      <div class="ia-queue-panel">
        <div class="ia-queue-header">
          <span class="ia-queue-title">⚡ Dossiers en attente de planification</span>
          <span class="ia-queue-count" id="queueCount">0 dossier</span>
        </div>
        <input type="text" class="ia-queue-search" id="queueSearch" placeholder="Rechercher dans la file…" oninput="renderQueueList()" />
        <div class="ia-queue-list" id="queueList"></div>
        <div class="ia-queue-actions">
          <button class="btn-ia-generate" id="btnIAGenerate" onclick="runIAPlanning()">🤖 Générer le planning IA</button>
          <button class="btn-ia-clear-all" onclick="clearAllPlanning()">🗑 Tout effacer</button>
        </div>
      </div>
    </div>`;
  renderQueueList();
}

function getAvailableDossiers() {
  const q = (document.getElementById('availableSearch')?.value || '').toLowerCase();
  return CHANTIERS.filter(c => {
    const def = STATUTS_DEF[c.statut];
    const planifiable = def ? def.planifiable : c.statut === "A l'étude";
    return planifiable && !c.planifie_le && !c.en_attente_planning;
  }).filter(c =>
    !q || c.reference.toLowerCase().includes(q) || String(c.id).includes(q) || (c.client||'').toLowerCase().includes(q)
  ).sort((a,b) => {
    const uo = {urgent:0,haute:1,normale:2};
    const diff = (uo[a.urgence]??2)-(uo[b.urgence]??2);
    if(diff!==0) return diff;
    const da = a.date_livraison?new Date(a.date_livraison):new Date(9999,0,1);
    const db = b.date_livraison?new Date(b.date_livraison):new Date(9999,0,1);
    return da-db;
  });
}

function renderQueueList() {
  const q = (document.getElementById('queueSearch')?.value || '').toLowerCase();
  const all = CHANTIERS.filter(c => c.en_attente_planning);
  const list = all.filter(c =>
    !q || c.reference.toLowerCase().includes(q) || String(c.id).includes(q) || (c.client||'').toLowerCase().includes(q)
  );
  const el = document.getElementById('queueCount');
  if(el) el.textContent = `${all.length} dossier${all.length>1?'s':''}`;
  const ul = document.getElementById('queueList');
  if(!ul) return;
  if(!all.length) { ul.innerHTML = '<div class="ia-empty-msg">File vide — ajoutez des dossiers depuis la liste à droite ou via "Mettre en attente" lors de la création.</div>'; return; }
  const urgIcon = u => u==='urgent'?'🔴':u==='haute'?'🟠':'🟢';
  ul.innerHTML = list.map(c => `
    <div class="ia-queue-item">
      <span class="ia-dossier-urgence">${urgIcon(c.urgence)}</span>
      <div class="ia-queue-item-info">
        <span class="ia-queue-ref">#${c.id} ${c.reference.length>30?c.reference.slice(0,30)+'…':c.reference}</span>
        <span class="ia-queue-client">${c.client||'—'} ${c.date_livraison?'· 📅 '+formatDateShort(c.date_livraison):''}</span>
      </div>
      <span class="ia-queue-h">${c.temps_fabrication?c.temps_fabrication+'h':'?'}</span>
      <button class="ia-queue-remove" onclick="removeFromQueue(${c.id})" title="Retirer de la file">✕</button>
    </div>`).join('');
}

function renderAvailableList() {
  const list = getAvailableDossiers();
  const el = document.getElementById('availableCount');
  if(el) el.textContent = `${list.length} disponible${list.length>1?'s':''}`;
  const ul = document.getElementById('availableList');
  if(!ul) return;
  if(!list.length) { ul.innerHTML = '<div class="ia-empty-msg">Aucun dossier disponible</div>'; return; }
  const urgIcon = u => u==='urgent'?'🔴':u==='haute'?'🟠':'🟢';
  ul.innerHTML = list.map(c => `
    <div class="ia-available-item" onclick="addToQueue(${c.id})">
      <span class="ia-dossier-urgence">${urgIcon(c.urgence)}</span>
      <div class="ia-queue-item-info">
        <span class="ia-queue-ref">#${c.id} ${c.reference.length>28?c.reference.slice(0,28)+'…':c.reference}</span>
        <span class="ia-queue-client">${c.client||'—'} ${c.date_livraison?'· 📅 '+formatDateShort(c.date_livraison):''}</span>
      </div>
      <span class="ia-queue-h">${c.temps_fabrication?c.temps_fabrication+'h':'?'}</span>
      <button class="ia-queue-add" title="Ajouter à la file" onclick="event.stopPropagation();addToQueue(${c.id})">+</button>
    </div>`).join('');
}

function addToQueue(id) {
  const c = CHANTIERS.find(x=>x.id===id); if(!c) return;
  c.en_attente_planning = true;
  renderSBQueueList(); renderSBAvailList(); updateIABadge();
  // Also sync main IA panel if open
  if(document.getElementById('iaSuggestions').children.length) { renderQueueList?.(); renderAvailableList?.(); }
}
function removeFromQueue(id) {
  const c = CHANTIERS.find(x=>x.id===id); if(!c) return;
  c.en_attente_planning = false;
  renderSBQueueList(); renderSBAvailList(); updateIABadge();
  if(document.getElementById('iaSuggestions').children.length) { renderQueueList?.(); renderAvailableList?.(); }
}
function addAllToQueue() {
  CHANTIERS.filter(c=>{
    const def=STATUTS_DEF[c.statut];
    return (def?def.planifiable:c.statut==="A l'étude") && !c.planifie_le && !c.en_attente_planning;
  }).forEach(c=>c.en_attente_planning=true);
  renderSBQueueList(); renderSBAvailList(); updateIABadge();
}

// ==================== IA PLANNING ENGINE ====================
function runIAPlanning() {
  const btn = document.getElementById('btnIAGenerate');
  if (btn) { btn.textContent = '⏳ Calcul…'; btn.disabled = true; }

  // Remove previous IA events before re-generating
  if (iaEventIds.size > 0) {
    PLANNING_EVENTS = PLANNING_EVENTS.filter(ev => !iaEventIds.has(ev.id));
    CHANTIERS.forEach(c => {
      if (c._iaScheduled) { c.planifie_le = ''; c.fin_production = ''; c.statut = "A l'étude"; c.fabrique_par = 'Aucun'; delete c._iaScheduled; }
    });
    iaEventIds.clear();
  }

  // Use dossiers from the queue (en_attente_planning = true)
  const queueIds = new Set(CHANTIERS.filter(c => c.en_attente_planning).map(c => c.id));

  const toSchedule = CHANTIERS.filter(c => {
    const def = STATUTS_DEF[c.statut];
    const planifiable = def ? def.planifiable : c.statut === "A l'étude";
    return !c.planifie_le && planifiable && (queueIds.size === 0 || queueIds.has(c.id));
  });

  if (!toSchedule.length) {
    document.getElementById('iaSuggestions').innerHTML = `
      <div class="ia-intro">
        <p>✓ Tous les chantiers sont déjà planifiés.</p>
        <div class="ia-actions-row">
          <button class="btn-ia-clear" onclick="clearIAPlanning()">🗑 Effacer planning IA</button>
          <button class="btn-ia-clear-all" onclick="clearAllPlanning()">🗑 Tout effacer</button>
        </div>
      </div>`;
    if (btn) btn.disabled = false;
    return;
  }

  const START_DATE = new Date(2026, 4, 6);
  const DAILY_H_NORMAL = 7.8;
  const DAILY_H_FRIDAY = 7.3;  // vendredi -30 min ménage

  // Init cursors: next available workday per collab
  const collabCursors = {};
  COLLABORATEURS.forEach(c => {
    const d = new Date(START_DATE);
    advanceToWorkday(d);
    collabCursors[c.id] = d;
  });

  // Account for existing non-IA events
  PLANNING_EVENTS.forEach(ev => {
    if (!ev.collaborateur_id || iaEventIds.has(ev.id)) return;
    const cursor = collabCursors[ev.collaborateur_id];
    if (!cursor) return;
    const endDate = new Date(ev.date_end);
    if (endDate >= cursor) {
      const next = new Date(endDate);
      next.setDate(next.getDate() + 1);
      advanceToWorkday(next);
      collabCursors[ev.collaborateur_id] = next;
    }
  });

  // Sort: urgency first, then RAL grouping (same RAL together), then delivery date
  // RAL grouping: group dossiers with same non-empty coloris_ral together to optimize
  // laquage sessions (fewer trips to laqueur = cost savings)
  const ralGroups = {};
  toSchedule.forEach(c => {
    const ral = (c.coloris_ral || '').trim().toUpperCase();
    if (ral) { if (!ralGroups[ral]) ralGroups[ral] = []; ralGroups[ral].push(c.id); }
  });
  // Tag dossiers with their RAL group size for sort priority
  toSchedule.forEach(c => {
    const ral = (c.coloris_ral || '').trim().toUpperCase();
    c._ralGroupSize = ral ? (ralGroups[ral]?.length || 1) : 0;
    c._ral = ral;
  });

  const urgOrder = { urgent: 0, haute: 1, normale: 2 };
  const sorted = [...toSchedule].sort((a, b) => {
    // 1. Urgence
    const uDiff = (urgOrder[a.urgence]??2) - (urgOrder[b.urgence]??2);
    if (uDiff !== 0) return uDiff;
    // 2. RAL grouping — same RAL together (sort by RAL string, so they cluster)
    if (a._ral && b._ral && a._ral !== b._ral) return a._ral.localeCompare(b._ral);
    if (a._ral && !b._ral) return -1;
    if (!a._ral && b._ral) return 1;
    // 3. Date livraison
    const da = a.date_livraison ? new Date(a.date_livraison) : new Date(9999, 0, 1);
    const db = b.date_livraison ? new Date(b.date_livraison) : new Date(9999, 0, 1);
    return da - db;
  });

  const results = [];

  sorted.forEach(chantier => {
    const heures    = parseFloat(chantier.temps_fabrication) || 8;
    const reqSkills = detectRequiredSkills(chantier);

    // ── PRIORITÉ : collaborateur déjà assigné lors de la création ──
    let bestCollab = null;
    if (chantier.collaborateur_id_prefere) {
      const pref = COLLABORATEURS.find(c => c.id === chantier.collaborateur_id_prefere);
      if (pref) bestCollab = pref;
    }

    // Sinon : choisir le plus disponible parmi les éligibles par compétence
    if (!bestCollab) {
      let eligible = COLLABORATEURS.filter(c =>
        reqSkills.length === 0 || reqSkills.some(s => c.skills.includes(s))
      );
      if (!eligible.length) eligible = COLLABORATEURS.filter(c => c.skills.includes('Serrurerie'));
      if (!eligible.length) eligible = [COLLABORATEURS[0]];

      bestCollab = eligible[0];
      eligible.forEach(c => {
        if (collabCursors[c.id] < collabCursors[bestCollab.id]) bestCollab = c;
      });
    }

    // -------------------------------------------------------
    // FIXED SCHEDULING LOOP
    // Walk day by day, skip weekends AND jours fériés.
    // Accumulate worked hours. Track every worked day so we
    // can build individual per-day events (no calendar-span holes).
    // -------------------------------------------------------
    const workedDays = [];   // list of Date objects actually worked
    let cur     = new Date(collabCursors[bestCollab.id]);
    advanceToWorkday(cur);   // guaranteed start on a workday
    let remainH = heures;

    while (remainH > 0) {
      // Skip non-workdays (sat, sun, jours fériés)
      if (!isWorkday(cur)) {
        cur = new Date(cur); cur.setDate(cur.getDate() + 1);
        continue;
      }
      const dow  = cur.getDay();
      const dayH = dow === 5 ? DAILY_H_FRIDAY : DAILY_H_NORMAL;
      remainH   -= Math.min(remainH, dayH);
      workedDays.push(new Date(cur));
      // Move to next calendar day (isWorkday check at top of loop)
      cur = new Date(cur); cur.setDate(cur.getDate() + 1);
    }

    if (!workedDays.length) {
      // Safety fallback — should never happen
      workedDays.push(new Date(collabCursors[bestCollab.id]));
    }

    const dateStart = workedDays[0];
    const dateEnd   = workedDays[workedDays.length - 1];
    const evStart   = dateToStr(dateStart);
    const evEnd     = dateToStr(dateEnd);
    const newEvId   = 'ia' + nextEvId++;

    // Create a SINGLE event from first to last worked day.
    // The rendering engine shows it on every day in [date_start, date_end].
    // BUT: weekend days in that range would be shown too — to avoid this,
    // we create one event per CONTIGUOUS block of workdays instead.
    const blocks = buildWorkdayBlocks(workedDays);

    blocks.forEach((block, bi) => {
      const bid = bi === 0 ? newEvId : 'ia' + nextEvId++;
      PLANNING_EVENTS.push({
        id:  bid,
        chantier_id: chantier.id,
        title: chantier.reference,
        client: chantier.client,
        collaborateur_id: bestCollab.id,
        date_start: dateToStr(block[0]),
        date_end:   dateToStr(block[block.length - 1]),
        heure_start: '07:00',
        heure_end:   '15:30',
        color: bestCollab.color,
        type: 'chantier'
      });
      iaEventIds.add(bid);
    });

    // Advance cursor past the last worked day
    const nextCursor = new Date(dateEnd);
    nextCursor.setDate(nextCursor.getDate() + 1);
    advanceToWorkday(nextCursor);
    collabCursors[bestCollab.id] = nextCursor;

    chantier.planifie_le    = evStart;
    chantier.fin_production = evEnd;
    chantier.statut         = 'Planifié';
    chantier.fabrique_par   = bestCollab.nom;
    chantier._iaScheduled   = true;

    results.push({ chantier, collab: bestCollab, evId: newEvId, evStart, evEnd, heures, reqSkills });
  });

  iaGenerated   = true;
  iaLastResults = results;
  renderView();
  renderIAResults(results);
  if (btn) { btn.textContent = '🔄 Regénérer'; btn.disabled = false; }
}

// ---- Render results table with inline collab selector ----
function renderIAResults(results) {
  const collabOpts = id => COLLABORATEURS.map(c =>
    `<option value="${c.id}"${c.id === id ? ' selected' : ''}>${c.nom}</option>`
  ).join('');

  const rows = results.map((r, i) => {
    const ev = PLANNING_EVENTS.find(e => e.id === r.evId);
    const curCollabId = ev ? ev.collaborateur_id : r.collab.id;
    const curCollab   = COLLABORATEURS.find(c => c.id === curCollabId) || r.collab;
    const skillOk = r.reqSkills.length === 0 || r.reqSkills.some(s => curCollab.skills.includes(s));
    return `<div class="ia-table-row" id="ia-row-${i}">
      <span class="ia-row-ref">#${r.chantier.id} <span title="${r.chantier.reference}">${r.chantier.reference.length > 22 ? r.chantier.reference.slice(0, 22) + '…' : r.chantier.reference}</span></span>
      <span class="ia-row-collab-sel">
        <span class="collab-dot-inline" id="ia-dot-${i}" style="background:${curCollab.color}"></span>
        <select class="ia-collab-select" data-ev-id="${r.evId}" data-row="${i}" onchange="changeIACollab(this,${i})">
          ${collabOpts(curCollabId)}
        </select>
      </span>
      <span class="ia-dates">${formatDateShort(r.evStart)}&nbsp;→&nbsp;${formatDateShort(r.evEnd)}</span>
      <span class="ia-h-badge">${r.heures}h</span>
      <span class="${skillOk ? 'skill-ok' : 'skill-warn'}" id="ia-skill-${i}" title="${r.reqSkills.join(', ') || '—'}">${skillOk ? '✓' : '⚠'}</span>
    </div>`;
  }).join('');

  document.getElementById('iaSuggestions').innerHTML = `
    <div class="ia-actions-row ia-top-actions">
      <button class="btn-ia-generate" id="btnIAGenerate" onclick="runIAPlanning()">🔄 Regénérer</button>
      <button class="btn-ia-clear" onclick="clearIAPlanning()">🗑 Effacer planning IA</button>
      <button class="btn-ia-clear-all" onclick="clearAllPlanning()">🗑 Tout effacer</button>
    </div>
    <div class="ia-results-table">
      <div class="ia-table-head">
        <span>Dossier</span><span>Collaborateur</span><span>Période</span><span>Durée</span><span>OK</span>
      </div>
      <div class="ia-table-rows-scroll">
        ${rows}
      </div>
    </div>
    <div class="ia-validate-bar">
      <p class="ia-validate-note">📋 Ajustez les collaborateurs si besoin, puis validez.</p>
      <div class="ia-validate-btns">
        <button class="btn-ia-cancel-plan" onclick="clearIAPlanning()">✕ Annuler</button>
        <button class="btn-ia-validate" onclick="validateIAPlanning()">✓ Valider le planning IA</button>
      </div>
    </div>`;
}

// Change collab directly from IA table row — update ALL events for this chantier
function changeIACollab(select, rowIdx) {
  const evId        = select.dataset.evId;
  const newCollabId = parseInt(select.value);
  const collab      = COLLABORATEURS.find(c => c.id === newCollabId);
  if (!collab) return;

  // The primary evId is the first block; find the chantier_id to update all blocks
  const primaryEv = PLANNING_EVENTS.find(e => e.id === evId);
  const chantierId = primaryEv ? primaryEv.chantier_id : null;

  // Update all IA events for this chantier
  PLANNING_EVENTS.forEach(ev => {
    if (!iaEventIds.has(ev.id)) return;
    if (chantierId && ev.chantier_id !== chantierId) return;
    if (!chantierId && ev.id !== evId) return;
    ev.collaborateur_id = newCollabId;
    ev.color = collab.color;
  });

  // Update dot
  const dot = document.getElementById('ia-dot-' + rowIdx);
  if (dot) dot.style.background = collab.color;

  // Update skill indicator
  if (iaLastResults && iaLastResults[rowIdx]) {
    const r       = iaLastResults[rowIdx];
    const skillOk = r.reqSkills.length === 0 || r.reqSkills.some(s => collab.skills.includes(s));
    const skillEl = document.getElementById('ia-skill-' + rowIdx);
    if (skillEl) { skillEl.className = skillOk ? 'skill-ok' : 'skill-warn'; skillEl.textContent = skillOk ? '✓' : '⚠'; }
  }
  renderView();
}

// FIX: Validate locks in + auto-checks collabs in sidebar (linked to collab filter)
function validateIAPlanning() {
  if (!iaLastResults) return;
  const usedCollabIds = new Set();
  iaLastResults.forEach(r => {
    const ev = PLANNING_EVENTS.find(e => e.id === r.evId);
    if (ev && ev.collaborateur_id) usedCollabIds.add(ev.collaborateur_id);
  });
  // Update checkedCollabs Set AND checkboxes
  usedCollabIds.forEach(id => checkedCollabs.add(id));
  syncCollabCheckboxes();

  document.getElementById('iaSuggestions').innerHTML = `
    <div class="ia-validated-msg">
      <span>✅ Planning validé — ${iaLastResults.length} chantier${iaLastResults.length > 1 ? 's' : ''} planifié${iaLastResults.length > 1 ? 's' : ''}</span>
      <div class="ia-actions-row" style="margin-top:8px">
        <button class="btn-ia-generate" id="btnIAGenerate" onclick="runIAPlanning()">🔄 Regénérer</button>
        <button class="btn-ia-clear" onclick="clearIAPlanning()">🗑 Effacer planning IA</button>
        <button class="btn-ia-clear-all" onclick="clearAllPlanning()">🗑 Tout effacer</button>
      </div>
    </div>`;
  renderView();
  showToast(`✅ Planning IA validé — ${iaLastResults.length} chantier${iaLastResults.length > 1 ? 's' : ''} planifié${iaLastResults.length > 1 ? 's' : ''}`);
}

// Détecte le type d'ouvrage depuis le descriptif ou les données IA
function getOuvrageLabel(dos) {
  if (!dos) return '';
  // Try from descriptif
  if (dos.descriptif) {
    for (const key of Object.keys(TEMPS_FABRICATION)) {
      if (dos.descriptif.toLowerCase().includes(key.toLowerCase().split(' ')[0])) return key;
    }
    const d = dos.descriptif.trim();
    if (d) return d.length > 26 ? d.slice(0, 26) + '…' : d;
  }
  // Try from reference
  if (dos.reference) {
    const r = dos.reference.trim();
    return r.length > 26 ? r.slice(0, 26) + '…' : r;
  }
  return '';
}

function detectRequiredSkills(chantier) {
  const desc = ((chantier.descriptif || '') + ' ' + (chantier.reference || '')).toLowerCase();
  for (const [key, val] of Object.entries(TEMPS_FABRICATION)) {
    const kw = key.toLowerCase().split(' ')[0];
    if (desc.includes(kw)) return val.skills;
  }
  return ['Serrurerie'];
}
function formatDateShort(ds) {
  if (!ds) return '—';
  const d = new Date(ds);
  return `${d.getDate()}/${d.getMonth() + 1}`;
}

// ==================== UTILS ====================
function setPeriodLabel(t) {
  const el = document.getElementById('periodLabel');
  if(el) el.textContent = t;
}
function range(a, b) { const r = []; for (let i = a; i < b; i++) r.push(i); return r; }
function pad(n) { return n < 10 ? '0' + n : String(n); }
function dateToStr(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function isSameDay(a, b) { return a.getDate() === b.getDate() && a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear(); }
function timeToMin(t) { const [h, m] = t.split(':').map(Number); return h * 60 + m; }
function getMonday(d) { const day = d.getDay(); return new Date(d.getFullYear(), d.getMonth(), d.getDate() - day + (day === 0 ? -6 : 1)); }
function getDayAbbr(d) { return ['Dim','Lun','Mar','Mer','Jeu','Ven','Sam'][d.getDay()]; }
function getMonthName(d) { return ['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'][d.getMonth()]; }
function formatDate(d) { return `${d.getDate()} ${['jan','fév','mar','avr','mai','jun','juil','aoû','sep','oct','nov','déc'][d.getMonth()]}`; }
function statutBadge(statut) {
  const def = STATUTS_DEF[statut] || { color:'#6b7280', bg:'#f3f4f6', label_court: statut };
  return `<span class="statut-badge-rich" style="color:${def.color};background:${def.bg}">${def.label_court||statut}</span>`;
}

function slugify(s) { return s.toLowerCase().replace(/[^a-z0-9]/g, '-'); }
function esc(s) { return (s || '').replace(/"/g, '&quot;').replace(/</g, '&lt;'); }

function showToast(msg, warn = false) {
  const t = document.createElement('div');
  t.className = 'toast' + (warn ? ' toast-warn' : '');
  t.textContent = msg;
  document.body.appendChild(t);
  requestAnimationFrame(() => requestAnimationFrame(() => t.classList.add('show')));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 2800);
}
