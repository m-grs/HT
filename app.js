'use strict';

/* ================= HABITS DEFINITION ================= */
const HABITS = [
  { id: 'arbeit',         label: 'Gearbeitet',           emoji: '💼' },
  { id: 'dienstunfaehig', label: 'Dienstunfähig',        emoji: '🤕', negative: true },
  { id: 'erkaeltet',      label: 'Erkältet',             emoji: '🤧', negative: true },
  { id: 'migraene',       label: 'Migräne',              emoji: '🤯', negative: true },
  { id: 'therapie',       label: 'Therapiegespräch gehabt', emoji: '🛋️' },
  { id: 'sport',          label: 'Fitnessstudio',        emoji: '🏋️' },
  { id: 'beachvolleyball',label: 'Beachvolleyball gespielt', emoji: '🏐' },
  { id: 'schritte',       label: '≥ 14.000 Schritte',    emoji: '🚶' },
  { id: 'schlaf',         label: 'Gut geschlafen',       emoji: '😴' },
  { id: 'date',           label: 'Date gehabt',          emoji: '🍷' },
  { id: 'onaniert',       label: 'Onaniert',             emoji: '🖐️', negative: true },
  { id: 'porno',          label: 'Porno geschaut',       emoji: '🔞', negative: true },
  { id: 'sex',            label: 'Sex gehabt',           emoji: '❤️‍🔥' },
  { id: 'freunde',        label: 'Freunde getroffen',    emoji: '🧑‍🤝‍🧑' },
  { id: 'feiern',         label: 'Feiern gegangen',      emoji: '🎉' },
  { id: 'metime',         label: 'Me Time',              emoji: '🧖' },
  { id: 'doener',         label: 'Döner gegessen',       emoji: '🥙' },
  { id: 'urlaub',         label: 'Urlaub',               emoji: '🏖️' },
  { id: 'stress',         label: 'Viel Stress',          emoji: '⚡', negative: true },
];
const HABITS_BY_ID = Object.fromEntries(HABITS.map(h => [h.id, h]));

const CATEGORIES = [
  { name: 'Arbeit & Gesundheit',     ids: ['arbeit', 'dienstunfaehig', 'erkaeltet', 'migraene', 'therapie'] },
  { name: 'Fitness & Körper',        ids: ['sport', 'beachvolleyball', 'schritte', 'schlaf'] },
  { name: 'Beziehung & Intimität',   ids: ['date', 'onaniert', 'porno', 'sex'] },
  { name: 'Soziales & Freizeit',     ids: ['freunde', 'feiern', 'metime', 'doener', 'urlaub'] },
  { name: 'Konsum & Wohlbefinden',   ids: ['stress'] },
];

const STORAGE_KEY = 'ht_state_v1';
const WEEKDAYS_DE = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const WEEKDAYS_FULL = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ================= STATE ================= */
let state = loadState();
let currentDate = fmtDate(new Date());
let currentPeriod = 30;

// bringt jeden Zustand (frisch, alt, importiert) in die aktuelle Struktur – schützt vor Abstürzen durch alte Backups
function normalizeState(s) {
  if (!s || typeof s !== 'object') s = {};
  s.days = (s.days && typeof s.days === 'object') ? s.days : {};
  Object.keys(s.days).forEach(key => {
    const day = s.days[key];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || !day || typeof day !== 'object') { delete s.days[key]; return; }
    day.habits = (day.habits && typeof day.habits === 'object') ? day.habits : {};
    if (typeof day.mood !== 'number' || day.mood < 1 || day.mood > 5) day.mood = null;
    if (typeof day.note !== 'string') day.note = '';
    // Migration: Date-Aktivität war früher ein einzelner Text -> jetzt Mehrfachauswahl (Array)
    if (day.dateDetail && !Array.isArray(day.dateDetail.activities)) {
      const old = day.dateDetail.activity;
      day.dateDetail.activities = old ? [old] : [];
      delete day.dateDetail.activity;
    }
    if (dayIsEmpty(day)) delete s.days[key];
  });
  ['dateActivities', 'people', 'sexPractices', 'meTimeActivities', 'locations'].forEach(k => {
    if (!Array.isArray(s[k])) s[k] = [];
    s[k] = s[k].filter(v => typeof v === 'string' && v);
  });
  if (!Array.isArray(s.collapsedCategories)) s.collapsedCategories = [];
  s.collapsedCategories = s.collapsedCategories.filter(v => typeof v === 'string');
  pruneLibraries(s);
  return s;
}

// entfernt aus den Auswahl-Bibliotheken alle Einträge, die auf keinem Tag tatsächlich verwendet wurden
// (verhindert, dass nie genutzte / vertippte Merkmale dauerhaft in der Übersicht bleiben)
function pruneLibraries(s) {
  const used = { people: new Set(), dateActivities: new Set(), sexPractices: new Set(), meTimeActivities: new Set(), locations: new Set() };
  Object.values(s.days).forEach(day => {
    if (day.dateDetail) {
      if (day.dateDetail.name) used.people.add(day.dateDetail.name);
      (day.dateDetail.activities || []).forEach(a => used.dateActivities.add(a));
    }
    if (day.sexDetail) {
      if (day.sexDetail.name) used.people.add(day.sexDetail.name);
      (day.sexDetail.practices || []).forEach(p => used.sexPractices.add(p));
    }
    if (day.meTimeDetail) (day.meTimeDetail.activities || []).forEach(a => used.meTimeActivities.add(a));
    if (day.urlaubDetail && day.urlaubDetail.location) used.locations.add(day.urlaubDetail.location);
  });
  Object.keys(used).forEach(k => { s[k] = s[k].filter(v => used[k].has(v)); });
}

// ein Tag ohne aktive Habits, Stimmung und Notiz zählt nicht als erfasst und wird entfernt
function dayIsEmpty(day) {
  return !Object.values(day.habits).some(Boolean)
    && day.mood == null
    && !(day.note || '').trim();
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return normalizeState(JSON.parse(raw));
  } catch (e) { /* ignore corrupt data */ }
  return normalizeState({});
}
function saveState() {
  Object.keys(state.days).forEach(key => {
    if (dayIsEmpty(state.days[key])) delete state.days[key];
  });
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}
function getDay(dateStr, create) {
  if (!state.days[dateStr] && create) {
    state.days[dateStr] = { habits: {}, mood: null, note: '' };
  }
  return state.days[dateStr];
}

/* ================= DATE HELPERS ================= */
function fmtDate(d) {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return fmtDate(d);
}
function humanDate(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  return d.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}
function shortDate(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' });
}
function weekdayIndexMon0(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  return (d.getDay() + 6) % 7; // 0=Mo ... 6=So
}

/* ================= TAB NAVIGATION ================= */
document.querySelectorAll('.navbtn').forEach(btn => {
  btn.addEventListener('click', () => {
    switchTab(btn.dataset.tab);
    // beim Wechsel auf "Erfassen" immer auf den heutigen Tag zurückspringen
    if (btn.dataset.tab === 'erfassen') setCurrentDate(fmtDate(new Date()));
  });
});
function switchTab(name) {
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('.navbtn').forEach(b => b.classList.remove('active'));
  document.getElementById('tab-' + name).classList.add('active');
  document.querySelector(`.navbtn[data-tab="${name}"]`).classList.add('active');
  if (name === 'auswertung') renderAuswertung();
  if (name === 'verlauf') renderVerlauf();
}

/* ================= ERFASSEN TAB ================= */
const habitListEl = document.getElementById('habit-list');
const currentDateLabel = document.getElementById('current-date-label');
const noteField = document.getElementById('note-field');
const toastEl = document.getElementById('save-toast');
let toastTimer = null;

function showToast() {
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1200);
}

const DETAIL_HABITS = {
  date: { detailKey: 'dateDetail', open: () => openDateModal() },
  sex: { detailKey: 'sexDetail', open: () => openSexModal() },
  metime: { detailKey: 'meTimeDetail', open: () => openMeTimeModal() },
  urlaub: { detailKey: 'urlaubDetail', open: () => openUrlaubModal() },
};
function defaultDetailFor(id) {
  if (id === 'date') return { activities: [], type: null, name: '' };
  if (id === 'metime') return { activities: [] };
  if (id === 'urlaub') return { location: '' };
  return { name: '', practices: [], rating: null };
}

function renderHabitList() {
  habitListEl.innerHTML = CATEGORIES.map(cat => {
    const collapsed = state.collapsedCategories.includes(cat.name);
    const rows = cat.ids.map(id => {
      const h = HABITS_BY_ID[id];
      const editable = DETAIL_HABITS[h.id] ? ' data-editable' : '';
      return `
        <div class="habit-row">
          <div class="habit-label"${editable}>
            <span class="habit-emoji">${h.emoji}</span><span>${escapeHtml(h.label)}</span>
          </div>
          <button type="button" class="switch" role="switch" aria-checked="false" aria-label="${escapeHtml(h.label)}" data-id="${h.id}"></button>
        </div>
        ${DETAIL_HABITS[h.id] ? `<div class="habit-sub" id="habit-sub-${h.id}"></div>` : ''}
      `;
    }).join('');
    return `
      <div class="habit-cat${collapsed ? ' collapsed' : ''}" data-cat="${escapeHtml(cat.name)}">
        <button type="button" class="cat-header" aria-expanded="${!collapsed}">
          <span class="cat-name">${escapeHtml(cat.name)}</span>
          <span class="cat-summary"></span>
          <span class="cat-chevron">▾</span>
        </button>
        <div class="cat-body">${rows}</div>
      </div>
    `;
  }).join('');

  habitListEl.querySelectorAll('.cat-header').forEach(hdr => {
    hdr.addEventListener('click', () => {
      const catEl = hdr.closest('.habit-cat');
      const collapsed = catEl.classList.toggle('collapsed');
      hdr.setAttribute('aria-expanded', String(!collapsed));
      const set = new Set(state.collapsedCategories);
      if (collapsed) set.add(catEl.dataset.cat); else set.delete(catEl.dataset.cat);
      state.collapsedCategories = [...set];
      saveState();
    });
  });
  habitListEl.querySelectorAll('.switch').forEach(sw => {
    sw.addEventListener('click', () => toggleHabit(sw.dataset.id));
  });
  habitListEl.querySelectorAll('.habit-label[data-editable]').forEach(lbl => {
    const id = lbl.nextElementSibling.dataset.id;
    lbl.addEventListener('click', () => {
      const day = getDay(currentDate, false);
      if (day && day.habits[id]) DETAIL_HABITS[id].open();
    });
  });
}

function toggleHabit(id) {
  const day = getDay(currentDate, true);
  day.habits[id] = !day.habits[id];
  if (DETAIL_HABITS[id] && day.habits[id]) {
    ensureDetail(id);
    saveState();
    renderErfassenValues();
    DETAIL_HABITS[id].open();
    return;
  }
  // beim Ausschalten bleiben die Details erhalten – sie zählen erst wieder, wenn der Habit aktiv ist
  saveState();
  renderErfassenValues();
  showToast();
}

function ensureDetail(id) {
  const day = getDay(currentDate, true);
  const key = DETAIL_HABITS[id].detailKey;
  day[key] = day[key] || defaultDetailFor(id);
  return day[key];
}

function describeDateDetail(active, detail) {
  if (!active || !detail) return '';
  const typeLabel = detail.type === 'erstes' ? 'Erstes Date' : detail.type === 'folge' ? 'Folgedate' : '';
  return [detail.name, (detail.activities || []).join(', ') || null, typeLabel].filter(Boolean).join(' · ');
}
function describeSexDetail(active, detail) {
  if (!active || !detail) return '';
  const parts = [detail.name, (detail.practices || []).join(', ') || null];
  if (detail.rating) parts.push('★'.repeat(detail.rating));
  return parts.filter(Boolean).join(' · ');
}
function describeMeTimeDetail(active, detail) {
  if (!active || !detail) return '';
  return (detail.activities || []).join(', ');
}
function describeUrlaubDetail(active, detail) {
  if (!active || !detail) return '';
  return detail.location || '';
}

function setMood(value) {
  const day = getDay(currentDate, true);
  day.mood = (day.mood === value) ? null : value;
  saveState();
  renderErfassenValues();
  showToast();
}

document.getElementById('mood-row').addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (btn) setMood(Number(btn.dataset.m));
});

let noteTimer = null;
let notePending = false;
noteField.addEventListener('input', () => {
  notePending = true;
  clearTimeout(noteTimer);
  noteTimer = setTimeout(flushNote, 500);
});
// speichert eine noch ausstehende Notiz sofort – muss vor jedem Wechsel von currentDate laufen
function flushNote() {
  if (!notePending) return;
  notePending = false;
  clearTimeout(noteTimer);
  const day = getDay(currentDate, true);
  day.note = noteField.value;
  saveState();
  showToast();
}

function renderErfassenValues() {
  const day = getDay(currentDate, false) || { habits: {}, mood: null, note: '' };
  currentDateLabel.textContent = humanDate(currentDate);
  habitListEl.querySelectorAll('.switch').forEach(sw => {
    const on = !!day.habits[sw.dataset.id];
    sw.classList.toggle('on', on);
    sw.setAttribute('aria-checked', String(on));
  });
  document.querySelectorAll('#mood-row button').forEach(b => {
    b.classList.toggle('active', Number(b.dataset.m) === day.mood);
  });
  noteField.value = day.note || '';

  const dateSubEl = document.getElementById('habit-sub-date');
  if (dateSubEl) dateSubEl.textContent = describeDateDetail(day.habits.date, day.dateDetail);

  const sexSubEl = document.getElementById('habit-sub-sex');
  if (sexSubEl) sexSubEl.textContent = describeSexDetail(day.habits.sex, day.sexDetail);

  const meTimeSubEl = document.getElementById('habit-sub-metime');
  if (meTimeSubEl) meTimeSubEl.textContent = describeMeTimeDetail(day.habits.metime, day.meTimeDetail);

  const urlaubSubEl = document.getElementById('habit-sub-urlaub');
  if (urlaubSubEl) urlaubSubEl.textContent = describeUrlaubDetail(day.habits.urlaub, day.urlaubDetail);

  // Zusammenfassung (aktive Emojis) für eingeklappte Kategorien aktualisieren
  habitListEl.querySelectorAll('.habit-cat').forEach(catEl => {
    const cat = CATEGORIES.find(c => c.name === catEl.dataset.cat);
    const sumEl = catEl.querySelector('.cat-summary');
    if (cat && sumEl) {
      sumEl.textContent = cat.ids.filter(id => day.habits[id]).map(id => HABITS_BY_ID[id].emoji).join(' ');
    }
  });

  const today = fmtDate(new Date());
  const yesterday = addDays(today, -1);
  document.querySelectorAll('.date-switch .dbtn').forEach(b => {
    const d = b.dataset.d;
    b.classList.toggle('active', (d === 'today' && currentDate === today) || (d === 'yesterday' && currentDate === yesterday));
  });
}

// wechselt den erfassten Tag, speichert vorher eine offene Notiz und rendert neu
function setCurrentDate(dateStr) {
  flushNote();
  currentDate = dateStr;
  renderErfassenValues();
}

document.querySelectorAll('.date-switch .dbtn').forEach(btn => {
  btn.addEventListener('click', () => {
    const today = fmtDate(new Date());
    setCurrentDate(btn.dataset.d === 'yesterday' ? addDays(today, -1) : today);
  });
});

function jumpToDate(dateStr) {
  switchTab('erfassen');
  setCurrentDate(dateStr);
}

/* ================= CHIP PICKER HELPER ================= */
function renderChips(container, library, isActive) {
  container.innerHTML = library.map(item =>
    `<button class="activity-chip${isActive(item) ? ' active' : ''}" data-val="${escapeHtml(item)}">${escapeHtml(item)}</button>`
  ).join('') || '<p class="dim small">Noch nichts gespeichert – unten die erste Angabe eintragen.</p>';
}
function wireNewEntryInput(inputEl, onCommit) {
  const commit = () => {
    const val = inputEl.value.trim();
    if (!val) return;
    onCommit(val);
    inputEl.value = '';
  };
  inputEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } });
  inputEl.addEventListener('blur', commit);
}

// verdrahtet eine Chip-Liste + Neueingabe-Feld mit einem Detail-Feld
// getLibrary/getDetail sind Getter, damit sie nach einem Backup-Import nicht auf den alten Zustand zeigen
function wireChipPicker(listEl, inputEl, getLibrary, getDetail, field, multi, rerender) {
  listEl.addEventListener('click', (e) => {
    const chip = e.target.closest('.activity-chip');
    if (!chip) return;
    const detail = getDetail();
    const val = chip.dataset.val;
    if (multi) {
      const idx = detail[field].indexOf(val);
      if (idx === -1) detail[field].push(val); else detail[field].splice(idx, 1);
    } else {
      detail[field] = detail[field] === val ? '' : val;
    }
    saveState();
    rerender();
  });
  wireNewEntryInput(inputEl, (val) => {
    const lib = getLibrary();
    if (!lib.includes(val)) lib.push(val);
    const detail = getDetail();
    if (multi) { if (!detail[field].includes(val)) detail[field].push(val); }
    else detail[field] = val;
    saveState();
    rerender();
  });
}

/* ================= DATE DETAIL MODAL ================= */
const dateModal = document.getElementById('date-modal');
const activityListEl = document.getElementById('activity-list');
const activityNewInput = document.getElementById('activity-new-input');
const datePersonListEl = document.getElementById('date-person-list');
const datePersonNewInput = document.getElementById('date-person-new-input');

function openDateModal() {
  ensureDetail('date');
  renderDateModal();
  dateModal.hidden = false;
}
function closeDateModal() {
  dateModal.hidden = true;
  renderErfassenValues();
}
function renderDateModal() {
  const detail = ensureDetail('date');
  document.querySelectorAll('#date-modal .type-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.type === detail.type);
  });
  renderChips(datePersonListEl, state.people, p => p === detail.name);
  renderChips(activityListEl, state.dateActivities, a => detail.activities.includes(a));
}

document.querySelectorAll('#date-modal .type-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const detail = ensureDetail('date');
    detail.type = detail.type === btn.dataset.type ? null : btn.dataset.type;
    saveState();
    renderDateModal();
  });
});

wireChipPicker(datePersonListEl, datePersonNewInput, () => state.people, () => ensureDetail('date'), 'name', false, renderDateModal);
wireChipPicker(activityListEl, activityNewInput, () => state.dateActivities, () => ensureDetail('date'), 'activities', true, renderDateModal);

document.getElementById('date-modal-close').addEventListener('click', closeDateModal);
document.getElementById('date-modal-done').addEventListener('click', closeDateModal);

/* ================= SEX DETAIL MODAL ================= */
const sexModal = document.getElementById('sex-modal');
const sexPersonListEl = document.getElementById('sex-person-list');
const sexPersonNewInput = document.getElementById('sex-person-new-input');
const sexPracticeListEl = document.getElementById('sex-practice-list');
const sexPracticeNewInput = document.getElementById('sex-practice-new-input');

function openSexModal() {
  ensureDetail('sex');
  renderSexModal();
  sexModal.hidden = false;
}
function closeSexModal() {
  sexModal.hidden = true;
  renderErfassenValues();
}
function renderSexModal() {
  const detail = ensureDetail('sex');
  renderChips(sexPersonListEl, state.people, p => p === detail.name);
  renderChips(sexPracticeListEl, state.sexPractices, p => detail.practices.includes(p));
  document.querySelectorAll('#sex-star-row button').forEach(b => {
    b.classList.toggle('active', Number(b.dataset.star) <= (detail.rating || 0));
  });
}

wireChipPicker(sexPersonListEl, sexPersonNewInput, () => state.people, () => ensureDetail('sex'), 'name', false, renderSexModal);
wireChipPicker(sexPracticeListEl, sexPracticeNewInput, () => state.sexPractices, () => ensureDetail('sex'), 'practices', true, renderSexModal);

document.getElementById('sex-star-row').addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  const detail = ensureDetail('sex');
  const val = Number(btn.dataset.star);
  detail.rating = detail.rating === val ? null : val;
  saveState();
  renderSexModal();
});

document.getElementById('sex-modal-close').addEventListener('click', closeSexModal);
document.getElementById('sex-modal-done').addEventListener('click', closeSexModal);

/* ================= ME TIME MODAL ================= */
const meTimeModal = document.getElementById('metime-modal');
const meTimeActivityListEl = document.getElementById('metime-activity-list');
const meTimeActivityNewInput = document.getElementById('metime-activity-new-input');

function openMeTimeModal() {
  ensureDetail('metime');
  renderMeTimeModal();
  meTimeModal.hidden = false;
}
function closeMeTimeModal() {
  meTimeModal.hidden = true;
  renderErfassenValues();
}
function renderMeTimeModal() {
  const detail = ensureDetail('metime');
  renderChips(meTimeActivityListEl, state.meTimeActivities, a => detail.activities.includes(a));
}

wireChipPicker(meTimeActivityListEl, meTimeActivityNewInput, () => state.meTimeActivities, () => ensureDetail('metime'), 'activities', true, renderMeTimeModal);

document.getElementById('metime-modal-close').addEventListener('click', closeMeTimeModal);
document.getElementById('metime-modal-done').addEventListener('click', closeMeTimeModal);

/* ================= URLAUB MODAL ================= */
const urlaubModal = document.getElementById('urlaub-modal');
const urlaubLocationListEl = document.getElementById('urlaub-location-list');
const urlaubLocationNewInput = document.getElementById('urlaub-location-new-input');

function openUrlaubModal() {
  ensureDetail('urlaub');
  renderUrlaubModal();
  urlaubModal.hidden = false;
}
function closeUrlaubModal() {
  urlaubModal.hidden = true;
  renderErfassenValues();
}
function renderUrlaubModal() {
  const detail = ensureDetail('urlaub');
  renderChips(urlaubLocationListEl, state.locations, l => l === detail.location);
}

wireChipPicker(urlaubLocationListEl, urlaubLocationNewInput, () => state.locations, () => ensureDetail('urlaub'), 'location', false, renderUrlaubModal);

document.getElementById('urlaub-modal-close').addEventListener('click', closeUrlaubModal);
document.getElementById('urlaub-modal-done').addEventListener('click', closeUrlaubModal);

/* ================= AUSWERTUNG TAB ================= */
document.querySelectorAll('#period-switch button').forEach(btn => {
  btn.addEventListener('click', () => {
    currentPeriod = btn.dataset.p === 'all' ? 'all' : Number(btn.dataset.p);
    renderAuswertung();
  });
});

function allDatesSorted() {
  return Object.keys(state.days).sort();
}

function datesInPeriod(period) {
  const all = allDatesSorted();
  if (period === 'all') return all;
  const cutoff = addDays(fmtDate(new Date()), -(period - 1));
  return all.filter(d => d >= cutoff);
}

function renderAuswertung() {
  document.querySelectorAll('#period-switch button').forEach(b => {
    b.classList.toggle('active', (b.dataset.p === 'all' ? 'all' : Number(b.dataset.p)) === currentPeriod);
  });

  const dates = datesInPeriod(currentPeriod);
  const periodInfo = document.getElementById('period-info');
  periodInfo.textContent = dates.length
    ? `${dates.length} erfasste Tag(e) im gewählten Zeitraum`
    : 'Noch keine Daten in diesem Zeitraum.';

  renderMoodChart(dates);
  renderHabitStats(dates);
  renderWeekdaySelect();
  renderWeekdayChart();
  renderInsights(dates);
}

function renderMoodChart(dates) {
  const el = document.getElementById('mood-chart');
  const pts = dates.filter(d => state.days[d].mood != null);
  if (pts.length < 2) {
    el.innerHTML = '<p class="dim small">Zu wenige Stimmungs-Einträge für einen Verlauf.</p>';
    return;
  }
  const w = 300, h = 110, padX = 8, padY = 12;
  const stepX = (w - padX * 2) / (pts.length - 1);
  const y = v => h - padY - ((v - 1) / 4) * (h - padY * 2);
  let path = '';
  pts.forEach((d, i) => {
    const x = padX + i * stepX;
    const yy = y(state.days[d].mood);
    path += (i === 0 ? 'M' : 'L') + x.toFixed(1) + ',' + yy.toFixed(1) + ' ';
  });
  const dots = pts.map((d, i) => {
    const x = padX + i * stepX, yy = y(state.days[d].mood);
    return `<circle cx="${x.toFixed(1)}" cy="${yy.toFixed(1)}" r="2.6" fill="var(--accent)"></circle>`;
  }).join('');
  el.innerHTML = `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
    <path d="${path}" fill="none" stroke="var(--accent)" stroke-width="2"></path>${dots}
  </svg>`;
}

function computeStreaks(habitId) {
  const dates = allDatesSorted();
  if (!dates.length) return { current: 0, best: 0 };
  const wantTrue = !HABITS_BY_ID[habitId].negative;
  // an unlogged day never counts toward a streak (positive or negative) — no entry means no proof either way
  const matches = (dateStr) => {
    const entry = state.days[dateStr];
    return entry ? !!entry.habits[habitId] === wantTrue : false;
  };
  const first = dates[0], today = fmtDate(new Date());
  let best = 0, run = 0;
  let d = first;
  while (d <= today) {
    if (matches(d)) { run++; best = Math.max(best, run); } else { run = 0; }
    d = addDays(d, 1);
  }
  // current streak: walk backward from today, bounded by the first ever logged day
  let current = 0;
  let cursor = today;
  while (cursor >= first) {
    if (!matches(cursor)) break;
    current++;
    cursor = addDays(cursor, -1);
  }
  return { current, best };
}

function renderHabitStats(dates) {
  const el = document.getElementById('habit-stats');
  if (!dates.length) { el.innerHTML = '<p class="dim small">Noch keine Daten.</p>'; return; }
  el.innerHTML = '';
  CATEGORIES.forEach(cat => {
    const catHeader = document.createElement('div');
    catHeader.className = 'habit-category';
    catHeader.textContent = cat.name;
    el.appendChild(catHeader);
    cat.ids.forEach(id => {
      const h = HABITS_BY_ID[id];
      const trueCount = dates.filter(d => state.days[d].habits[h.id]).length;
      const pct = Math.round((trueCount / dates.length) * 100);
      const { current, best } = computeStreaks(h.id);
      const streakLabel = h.negative
        ? `Aktuell ${current} Tag(e) ohne diese Aktivität · Beste Serie ohne: ${best} Tag(e)`
        : `Aktuelle Serie: ${current} Tag(e) · Beste Serie: ${best} Tag(e)`;
      const row = document.createElement('div');
      row.className = 'stat-row';
      row.innerHTML = `
        <div class="stat-top"><span>${h.emoji} ${h.label}</span><span>${pct}% (${trueCount}/${dates.length})</span></div>
        <div class="stat-bar-bg"><div class="stat-bar-fg${h.negative ? ' negative' : ''}" style="width:${pct}%"></div></div>
        <div class="stat-streaks">${streakLabel}</div>
      `;
      el.appendChild(row);
    });
  });
}

function renderWeekdaySelect() {
  const sel = document.getElementById('weekday-habit-select');
  if (sel.options.length) return;
  HABITS.forEach(h => {
    const opt = document.createElement('option');
    opt.value = h.id; opt.textContent = h.emoji + ' ' + h.label;
    sel.appendChild(opt);
  });
  sel.addEventListener('change', renderWeekdayChart);
}

function renderWeekdayChart() {
  const sel = document.getElementById('weekday-habit-select');
  const habitId = sel.value || HABITS[0].id;
  const dates = datesInPeriod(currentPeriod);
  const counts = Array(7).fill(0), trues = Array(7).fill(0);
  dates.forEach(d => {
    const wd = weekdayIndexMon0(d);
    counts[wd]++;
    if (state.days[d].habits[habitId]) trues[wd]++;
  });
  const el = document.getElementById('weekday-chart');
  if (!dates.length) { el.innerHTML = '<p class="dim small">Noch keine Daten.</p>'; return; }
  const w = 280, h = 100, barW = 28, gap = (w - barW * 7) / 8;
  let bars = '';
  for (let i = 0; i < 7; i++) {
    const pct = counts[i] ? trues[i] / counts[i] : 0;
    const barH = Math.max(2, pct * (h - 20));
    const x = gap + i * (barW + gap);
    const y = h - 16 - barH;
    bars += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW}" height="${barH.toFixed(1)}" rx="4" fill="var(--accent)"></rect>`;
    bars += `<text x="${(x + barW / 2).toFixed(1)}" y="${h - 4}" font-size="9" fill="var(--text-dim)" text-anchor="middle">${WEEKDAYS_DE[i]}</text>`;
  }
  el.innerHTML = `<svg viewBox="0 0 ${w} ${h}">${bars}</svg>`;
}

function lowDataHint(n) {
  return n < 5 ? ` (wenig Daten, n=${n})` : '';
}

function habitMoodInsights(dates) {
  const out = [];
  HABITS.forEach(h => {
    const withMood = dates.filter(d => state.days[d].mood != null);
    const trueGroup = withMood.filter(d => state.days[d].habits[h.id]);
    const falseGroup = withMood.filter(d => !state.days[d].habits[h.id]);
    const minN = Math.min(trueGroup.length, falseGroup.length);
    if (minN < 1) return;
    const avg = arr => arr.reduce((s, d) => s + state.days[d].mood, 0) / arr.length;
    const a = avg(trueGroup), b = avg(falseGroup);
    const diff = a - b;
    if (Math.abs(diff) >= 0.4) {
      out.push({
        strength: Math.abs(diff),
        text: `🙂 An Tagen mit „${h.label}" lag deine Stimmung im Schnitt bei ${a.toFixed(1)}, sonst bei ${b.toFixed(1)} (${diff > 0 ? '+' : ''}${diff.toFixed(1)})${lowDataHint(minN)}.`
      });
    }
  });
  return out;
}

function habitHabitInsights(dates) {
  const pairInsight = (A, B) => {
    const withA = dates.filter(d => state.days[d].habits[A.id]);
    const withoutA = dates.filter(d => !state.days[d].habits[A.id]);
    const minN = Math.min(withA.length, withoutA.length);
    if (minN < 1) return null;
    const pB_A = withA.filter(d => state.days[d].habits[B.id]).length / withA.length;
    const pB_notA = withoutA.filter(d => state.days[d].habits[B.id]).length / withoutA.length;
    const diff = (pB_A - pB_notA) * 100;
    if (diff < 25) return null;
    return {
      strength: diff / 100,
      text: `🔗 An Tagen mit „${A.label}" kam „${B.label}" ${Math.round(pB_A * 100)}% der Zeit vor, sonst nur ${Math.round(pB_notA * 100)}%${lowDataHint(minN)}.`
    };
  };
  // pro Habit-Paar nur die stärkere Richtung behalten, sonst erscheint fast jeder Zusammenhang doppelt
  const out = [];
  for (let i = 0; i < HABITS.length; i++) {
    for (let j = i + 1; j < HABITS.length; j++) {
      const candidates = [pairInsight(HABITS[i], HABITS[j]), pairInsight(HABITS[j], HABITS[i])].filter(Boolean);
      if (candidates.length) out.push(candidates.sort((a, b) => b.strength - a.strength)[0]);
    }
  }
  return out;
}

function weekdayMoodInsights(dates) {
  const groups = Array.from({ length: 7 }, () => []);
  dates.forEach(d => {
    const mood = state.days[d].mood;
    if (mood != null) groups[weekdayIndexMon0(d)].push(mood);
  });
  const stats = groups.map((g, i) => g.length ? { i, avg: g.reduce((s, v) => s + v, 0) / g.length, n: g.length } : null).filter(Boolean);
  if (stats.length < 2) return [];
  stats.sort((a, b) => b.avg - a.avg);
  const best = stats[0], worst = stats[stats.length - 1];
  const diff = best.avg - worst.avg;
  if (diff < 0.5) return [];
  return [{
    strength: diff,
    text: `📅 Am ${WEEKDAYS_FULL[best.i]} ist deine Stimmung im Schnitt am besten (${best.avg.toFixed(1)}), am ${WEEKDAYS_FULL[worst.i]} am schlechtesten (${worst.avg.toFixed(1)})${lowDataHint(Math.min(best.n, worst.n))}.`
  }];
}

function weekdayHabitInsights(dates) {
  const out = [];
  if (!dates.length) return out;
  HABITS.forEach(h => {
    const counts = Array(7).fill(0), trues = Array(7).fill(0);
    dates.forEach(d => {
      const wd = weekdayIndexMon0(d);
      counts[wd]++;
      if (state.days[d].habits[h.id]) trues[wd]++;
    });
    const overallRate = dates.filter(d => state.days[d].habits[h.id]).length / dates.length;
    let best = null;
    for (let i = 0; i < 7; i++) {
      if (!counts[i]) continue;
      const rate = trues[i] / counts[i];
      if (!best || rate > best.rate) best = { i, rate, n: counts[i] };
    }
    if (!best || best.rate <= 0) return;
    const diffPP = (best.rate - overallRate) * 100;
    if (diffPP >= 30) {
      out.push({
        strength: diffPP / 100,
        text: `📅 „${h.label}" kommt am häufigsten am ${WEEKDAYS_FULL[best.i]} vor (${Math.round(best.rate * 100)}% vs. ${Math.round(overallRate * 100)}% im Schnitt)${lowDataHint(best.n)}.`
      });
    }
  });
  return out;
}

function streakInsights() {
  const out = [];
  HABITS.forEach(h => {
    const { current, best } = computeStreaks(h.id);
    if (current >= 2) {
      out.push({
        strength: current / 10,
        text: h.negative
          ? `🔥 ${current} Tage ohne „${h.label}" in Folge.`
          : `🔥 Aktuelle Serie bei „${h.label}": ${current} Tage in Folge.`
      });
    } else if (best >= 3) {
      out.push({
        strength: best / 20,
        text: h.negative
          ? `🔥 Beste bisherige Serie ohne „${h.label}": ${best} Tage in Folge.`
          : `🔥 Beste bisherige Serie bei „${h.label}": ${best} Tage in Folge.`
      });
    }
  });
  return out;
}

function moodTrendInsights(dates) {
  const withMood = dates.filter(d => state.days[d].mood != null).sort();
  if (withMood.length < 2) return [];
  const mid = Math.ceil(withMood.length / 2);
  const firstHalf = withMood.slice(0, mid);
  const secondHalf = withMood.slice(mid);
  if (!firstHalf.length || !secondHalf.length) return [];
  const avg = arr => arr.reduce((s, d) => s + state.days[d].mood, 0) / arr.length;
  const a = avg(firstHalf), b = avg(secondHalf);
  const diff = b - a;
  if (Math.abs(diff) < 0.5) return [];
  const dir = diff > 0 ? 'gestiegen' : 'gesunken';
  return [{
    strength: Math.abs(diff),
    text: `📈 Deine Stimmung ist im Verlauf des Zeitraums im Schnitt um ${Math.abs(diff).toFixed(1)} Punkte ${dir} (${a.toFixed(1)} → ${b.toFixed(1)})${lowDataHint(Math.min(firstHalf.length, secondHalf.length))}.`
  }];
}

function sexInsights(dates) {
  const out = [];
  const entries = dates.filter(d => state.days[d].habits.sex && state.days[d].sexDetail);
  if (!entries.length) return out;

  const withRatingAndMood = entries.filter(d => state.days[d].sexDetail.rating && state.days[d].mood != null);
  const highGroup = withRatingAndMood.filter(d => state.days[d].sexDetail.rating >= 4);
  const lowGroup = withRatingAndMood.filter(d => state.days[d].sexDetail.rating <= 3);
  const minN = Math.min(highGroup.length, lowGroup.length);
  if (minN >= 1) {
    const avg = arr => arr.reduce((s, d) => s + state.days[d].mood, 0) / arr.length;
    const a = avg(highGroup), b = avg(lowGroup);
    const diff = a - b;
    if (Math.abs(diff) >= 0.4) {
      out.push({
        strength: Math.abs(diff),
        text: `💞 An Tagen mit einer Sex-Bewertung von 4+ Sternen lag deine Stimmung im Schnitt bei ${a.toFixed(1)}, bei niedrigerer Bewertung bei ${b.toFixed(1)}${lowDataHint(minN)}.`
      });
    }
  }

  const nameCounts = {};
  entries.forEach(d => { const n = state.days[d].sexDetail.name; if (n) nameCounts[n] = (nameCounts[n] || 0) + 1; });
  const nameTop = Object.entries(nameCounts).sort((a, b) => b[1] - a[1])[0];
  if (nameTop && nameTop[1] >= 2) {
    out.push({ strength: nameTop[1] / 10, text: `💞 Am häufigsten Sex mit ${escapeHtml(nameTop[0])} (${nameTop[1]}x im Zeitraum).` });
  }

  const practiceCounts = {};
  entries.forEach(d => (state.days[d].sexDetail.practices || []).forEach(p => { practiceCounts[p] = (practiceCounts[p] || 0) + 1; }));
  const practiceTop = Object.entries(practiceCounts).sort((a, b) => b[1] - a[1])[0];
  if (practiceTop && practiceTop[1] >= 2) {
    out.push({ strength: practiceTop[1] / 10, text: `💞 Häufigste Praktik: ${escapeHtml(practiceTop[0])} (${practiceTop[1]}x).` });
  }

  const rated = entries.filter(d => state.days[d].sexDetail.rating);
  if (rated.length >= 2) {
    const avgRating = rated.reduce((s, d) => s + state.days[d].sexDetail.rating, 0) / rated.length;
    out.push({ strength: 0.3, text: `💞 Durchschnittliche Bewertung: ${avgRating.toFixed(1)} von 5 Sternen (${rated.length}x bewertet).` });
  }

  return out;
}

function dateInsights(dates) {
  const out = [];
  const entries = dates.filter(d => state.days[d].habits.date && state.days[d].dateDetail);
  if (!entries.length) return out;

  const nameCounts = {};
  entries.forEach(d => { const n = state.days[d].dateDetail.name; if (n) nameCounts[n] = (nameCounts[n] || 0) + 1; });
  const nameTop = Object.entries(nameCounts).sort((a, b) => b[1] - a[1])[0];
  if (nameTop && nameTop[1] >= 2) {
    out.push({ strength: nameTop[1] / 10, text: `🍷 Die meisten Dates hattest du mit ${escapeHtml(nameTop[0])} (${nameTop[1]}x im Zeitraum).` });
  }

  const activityCounts = {};
  entries.forEach(d => (state.days[d].dateDetail.activities || []).forEach(a => { activityCounts[a] = (activityCounts[a] || 0) + 1; }));
  const activityTop = Object.entries(activityCounts).sort((a, b) => b[1] - a[1])[0];
  if (activityTop && activityTop[1] >= 2) {
    out.push({ strength: activityTop[1] / 10, text: `🍷 Beliebteste Date-Aktivität: ${escapeHtml(activityTop[0])} (${activityTop[1]}x).` });
  }

  return out;
}

function renderInsights(dates) {
  const el = document.getElementById('insights');
  const insights = [
    ...habitMoodInsights(dates),
    ...habitHabitInsights(dates),
    ...weekdayMoodInsights(dates),
    ...weekdayHabitInsights(dates),
    ...streakInsights(),
    ...moodTrendInsights(dates),
    ...sexInsights(dates),
    ...dateInsights(dates),
  ];

  insights.sort((a, b) => b.strength - a.strength);
  const top = insights.slice(0, 12);
  if (!top.length) {
    el.innerHTML = '<p class="insight-empty">Noch nicht genug Daten für auffällige Zusammenhänge. Trag ein paar Tage mehr ein.</p>';
    return;
  }
  el.innerHTML = top.map(i => `<div class="insight">${i.text}</div>`).join('');
}

/* ================= VERLAUF TAB ================= */
const verlaufDatePicker = document.getElementById('verlauf-date-picker');
verlaufDatePicker.min = '2000-01-01';
verlaufDatePicker.addEventListener('change', () => {
  const v = verlaufDatePicker.value;
  if (!v) return;
  const today = fmtDate(new Date());
  if (v > today) { alert('Zukünftige Tage lassen sich nicht dokumentieren.'); verlaufDatePicker.value = ''; return; }
  if (v < verlaufDatePicker.min) { verlaufDatePicker.value = ''; return; }
  verlaufDatePicker.value = '';
  jumpToDate(v);
});

function renderVerlauf() {
  verlaufDatePicker.max = fmtDate(new Date());
  const el = document.getElementById('verlauf-list');
  const dates = allDatesSorted().reverse();
  if (!dates.length) { el.innerHTML = '<p class="dim small">Noch keine Einträge.</p>'; return; }
  const moodEmojis = { 1: '😞', 2: '😐', 3: '🙂', 4: '😄', 5: '🤩' };
  el.innerHTML = dates.map(d => {
    const day = state.days[d];
    const emojis = HABITS.filter(h => day.habits[h.id]).map(h => h.emoji).join('');
    const mood = day.mood ? moodEmojis[day.mood] : '';
    const dateText = describeDateDetail(day.habits.date, day.dateDetail);
    const sexText = describeSexDetail(day.habits.sex, day.sexDetail);
    const meTimeText = describeMeTimeDetail(day.habits.metime, day.meTimeDetail);
    const urlaubText = describeUrlaubDetail(day.habits.urlaub, day.urlaubDetail);
    const detailLines = [dateText, sexText, meTimeText, urlaubText && ('🏖️ ' + urlaubText)].filter(Boolean)
      .map(t => `<div class="habit-sub" style="margin-left:0;">${escapeHtml(t)}</div>`).join('');
    return `<div class="verlauf-row" data-date="${d}">
      <div>
        <div class="verlauf-date">${shortDate(d)} · ${new Date(d + 'T00:00:00').toLocaleDateString('de-DE', { weekday: 'short' })}</div>
        <div class="verlauf-emojis">${mood} ${emojis}</div>
        ${detailLines}
      </div>
      <button class="verlauf-del" data-del="${d}">🗑</button>
    </div>`;
  }).join('');
  el.querySelectorAll('.verlauf-row').forEach(row => {
    row.addEventListener('click', (e) => {
      if (e.target.closest('.verlauf-del')) return;
      jumpToDate(row.dataset.date);
    });
  });
  el.querySelectorAll('.verlauf-del').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (confirm(`Eintrag vom ${shortDate(btn.dataset.del)} löschen?`)) {
        delete state.days[btn.dataset.del];
        saveState();
        renderVerlauf();
      }
    });
  });
}

/* ================= EINSTELLUNGEN TAB ================= */
document.getElementById('btn-export').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `habit-backup-${fmtDate(new Date())}.json`;
  a.click();
  URL.revokeObjectURL(url);
});

function toCsvField(value) {
  const s = value == null ? '' : String(value);
  return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function buildCsv() {
  const header = [
    'Datum', 'Wochentag', 'Stimmung', 'Notiz',
    ...HABITS.map(h => h.label),
    'Date_Name', 'Date_Aktivitaet', 'Date_Typ',
    'Sex_Name', 'Sex_Praktiken', 'Sex_Bewertung',
    'MeTime_Aktivitaeten',
    'Urlaub_Ort',
  ];
  const rows = allDatesSorted().map(d => {
    const day = state.days[d];
    // Details nur exportieren, wenn der zugehörige Habit aktiv ist (abgeschaltete Habits behalten ihre Details intern)
    const dd = day.habits.date ? day.dateDetail : null;
    const sd = day.habits.sex ? day.sexDetail : null;
    const md = day.habits.metime ? day.meTimeDetail : null;
    const ud = day.habits.urlaub ? day.urlaubDetail : null;
    const typeLabel = dd && dd.type === 'erstes' ? 'Erstes Date' : dd && dd.type === 'folge' ? 'Folgedate' : '';
    return [
      d,
      WEEKDAYS_FULL[weekdayIndexMon0(d)],
      day.mood != null ? day.mood : '',
      day.note || '',
      ...HABITS.map(h => day.habits[h.id] ? 1 : 0),
      dd ? dd.name || '' : '',
      dd ? (dd.activities || []).join(', ') : '',
      typeLabel,
      sd ? sd.name || '' : '',
      sd ? (sd.practices || []).join(', ') : '',
      sd && sd.rating ? sd.rating : '',
      md ? (md.activities || []).join(', ') : '',
      ud ? ud.location || '' : '',
    ];
  });
  const lines = [header, ...rows].map(row => row.map(toCsvField).join(';'));
  return '\uFEFF' + lines.join('\r\n'); // BOM, damit Excel die Umlaute korrekt liest
}

document.getElementById('btn-export-csv').addEventListener('click', () => {
  const blob = new Blob([buildCsv()], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `habit-export-${fmtDate(new Date())}.csv`;
  a.click();
  URL.revokeObjectURL(url);
});

document.getElementById('import-file').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const imported = JSON.parse(reader.result);
      if (!imported || typeof imported !== 'object' || typeof imported.days !== 'object') throw new Error('invalid');
      if (confirm('Backup importieren? Vorhandene Daten werden überschrieben.')) {
        state = normalizeState(imported);
        saveState();
        renderAll();
        switchTab('verlauf');
      }
    } catch (err) {
      alert('Diese Datei konnte nicht gelesen werden.');
    }
    e.target.value = '';
  };
  reader.readAsText(file);
});

document.getElementById('btn-wipe').addEventListener('click', () => {
  if (confirm('Wirklich ALLE Daten unwiderruflich löschen?')) {
    if (confirm('Bist du sicher? Dies kann nicht rückgängig gemacht werden.')) {
      localStorage.removeItem(STORAGE_KEY);
      state = loadState();
      setCurrentDate(fmtDate(new Date()));
      renderAll();
    }
  }
});

/* ================= INIT ================= */
function renderAll() {
  renderHabitList();
  renderErfassenValues();
  renderAuswertung();
  renderVerlauf();
}

renderAll();

// bittet iOS/Browser, den lokalen Speicher nicht automatisch zu räumen (Schutz vor Datenverlust)
if (navigator.storage && navigator.storage.persist) {
  navigator.storage.persist().catch(() => {});
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
}
