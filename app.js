'use strict';

/* ================= HABITS DEFINITION ================= */
const HABITS = [
  { id: 'arbeit',         label: 'Gearbeitet',           emoji: '💼' },
  { id: 'dienstunfaehig', label: 'Dienstunfähig',        emoji: '🤕', negative: true },
  { id: 'erkaeltet',      label: 'Erkältet',             emoji: '🤧', negative: true },
  { id: 'migraene',       label: 'Migräne',              emoji: '🤯', negative: true },
  { id: 'therapie',       label: 'Therapiegespräch gehabt', emoji: '🛋️' },
  { id: 'sport',          label: 'Fitnessstudio',        emoji: '🏋️' },
  { id: 'fitboxing',      label: 'Fitboxing',            emoji: '🥊' },
  { id: 'sauna',          label: 'Sauna',                emoji: '♨️' },
  { id: 'beachvolleyball',label: 'Beachvolleyball gespielt', emoji: '🏐' },
  { id: 'schritte',       label: '≥ 14.000 Schritte',    emoji: '🚶' },
  { id: 'schlaf',         label: 'Letzte Nacht gut geschlafen', emoji: '😴' },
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
  { name: 'Fitness & Körper',        ids: ['sport', 'fitboxing', 'sauna', 'beachvolleyball', 'schritte', 'schlaf'] },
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
  if (!Array.isArray(s.goals)) s.goals = [];
  const isoRe = /^\d{4}-\d{2}-\d{2}$/;
  s.goals = s.goals
    .filter(g => g && HABITS_BY_ID[g.habit] && (g.kind === 'min' || g.kind === 'max')
      && Number.isInteger(g.count) && g.count >= 0 && g.count <= 7 && isoRe.test(g.from || ''))
    .map(g => ({
      id: String(g.id || ('g' + Math.random().toString(36).slice(2, 9))),
      habit: g.habit, kind: g.kind, count: g.count, from: g.from,
      until: isoRe.test(g.until || '') ? g.until : '', skipSick: !!g.skipSick,
    }));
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

// „Ein Satz am Tag“ – gespeichert im bisherigen Notizfeld (day.note), alte Notizen bleiben erhalten
function fitNoteField() {
  noteField.style.height = 'auto';
  noteField.style.height = noteField.scrollHeight + 'px';
}
// Eingabetaste beendet den Satz statt einer neuen Zeile
noteField.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); noteField.blur(); }
});
noteField.addEventListener('blur', () => flushNote());

let noteTimer = null;
let notePending = false;
noteField.addEventListener('input', () => {
  if (noteField.value.includes('\n')) noteField.value = noteField.value.replace(/\s*\n+\s*/g, ' ');
  fitNoteField();
  notePending = true;
  clearTimeout(noteTimer);
  noteTimer = setTimeout(flushNote, 500);
});

// gleicher Kalendertag vor n Monaten; gibt es den Tag nicht (31.), dann der letzte des Monats
function sameDayMonthsAgo(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const first = new Date(y, m - 1 - n, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return fmtDate(new Date(first.getFullYear(), first.getMonth(), Math.min(d, last)));
}
function renderSatzBack() {
  const el = document.getElementById('satz-back');
  const items = [['Vor einem Jahr', 12], ['Vor einem Monat', 1]].map(([label, n]) => {
    const d = sameDayMonthsAgo(currentDate, n);
    const text = ((state.days[d] || {}).note || '').trim();
    return text ? `<div class="satz-back-item"><span class="dim small">${label} · ${shortDate(d)}</span><div>${escapeHtml(text)}</div></div>` : '';
  }).join('');
  el.innerHTML = items;
  el.classList.toggle('hidden', !items);
}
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
  if (document.activeElement !== noteField) noteField.value = day.note || '';
  fitNoteField();
  renderSatzBack();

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
  renderGoalWeek();
}

// wechselt den erfassten Tag, speichert vorher eine offene Notiz und rendert neu
function setCurrentDate(dateStr) {
  flushNote();
  if (document.activeElement === noteField) noteField.blur();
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

  renderGoalStats();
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

/* ---------- Belastbarkeit ----------
   Erkenntnisse erscheinen nur, wenn der Unterschied kaum Zufall sein kann:
   Permutationstest (Stimmung) bzw. exakter Fisher-Test (Häufigkeiten), bei vielen
   gleichzeitigen Vergleichen mit Benjamini-Hochberg-Korrektur. Grenze: 5 %. */
const PERM_ITER = 2000;
let hiddenInsights = 0;
const meanOf = arr => arr.reduce((s, v) => s + v, 0) / arr.length;
function de1(n) { return n.toFixed(1).replace('.', ','); }
function fmtP(p) { return p < 0.001 ? 'p < 0,001' : 'p = ' + p.toFixed(3).replace('.', ','); }
// fester Startwert -> gleiche Daten ergeben immer dieselben Erkenntnisse
function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// zweiseitiger Permutationstest auf den Mittelwertunterschied zweier Gruppen
function permTestDiff(a, b, seed) {
  const arr = a.concat(b), na = a.length, n = arr.length;
  const total = arr.reduce((s, v) => s + v, 0);
  const obs = Math.abs(meanOf(a) - meanOf(b));
  const rnd = seededRandom(seed);
  let hits = 0;
  for (let it = 0; it < PERM_ITER; it++) {
    let sa = 0;
    for (let i = 0; i < na; i++) {
      const j = i + Math.floor(rnd() * (n - i));
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
      sa += arr[i];
    }
    if (Math.abs(sa / na - (total - sa) / (n - na)) >= obs - 1e-9) hits++;
  }
  return (hits + 1) / (PERM_ITER + 1);
}
const _logFact = [0];
function logFact(n) {
  for (let i = _logFact.length; i <= n; i++) _logFact[i] = _logFact[i - 1] + Math.log(i);
  return _logFact[n];
}
// exakter Fisher-Test (zweiseitig) für die Vierfeldertafel [[a, b], [c, d]]
function fisherP(a, b, c, d) {
  const r1 = a + b, r2 = c + d, c1 = a + c, n = r1 + r2;
  const lp = x => logFact(r1) - logFact(x) - logFact(r1 - x) + logFact(r2) - logFact(c1 - x) - logFact(r2 - c1 + x) - (logFact(n) - logFact(c1) - logFact(n - c1));
  const pObs = lp(a);
  let p = 0;
  for (let x = Math.max(0, c1 - r2); x <= Math.min(r1, c1); x++) {
    const v = lp(x);
    if (v <= pObs + 1e-7) p += Math.exp(v);
  }
  return Math.min(1, p);
}
// Benjamini-Hochberg: korrigierte p-Werte (q) in Eingabereihenfolge
function bhAdjust(ps) {
  const m = ps.length, order = ps.map((p, i) => [p, i]).sort((x, y) => x[0] - y[0]);
  const q = new Array(m);
  let min = 1;
  for (let k = m - 1; k >= 0; k--) { min = Math.min(min, order[k][0] * m / (k + 1)); q[order[k][1]] = min; }
  return q;
}

function habitMoodInsights(dates) {
  const withMood = dates.filter(d => state.days[d].mood != null);
  const tests = [];
  HABITS.forEach((h, idx) => {
    const a = withMood.filter(d => state.days[d].habits[h.id]).map(d => state.days[d].mood);
    const b = withMood.filter(d => !state.days[d].habits[h.id]).map(d => state.days[d].mood);
    if (Math.min(a.length, b.length) < 5) return;
    const diff = meanOf(a) - meanOf(b);
    if (Math.abs(diff) < 0.2) return;
    tests.push({ h, ma: meanOf(a), mb: meanOf(b), diff, n: a.length, p: permTestDiff(a, b, idx + 1) });
  });
  const q = bhAdjust(tests.map(t => t.p));
  const out = [];
  tests.forEach((t, i) => {
    if (q[i] >= 0.05) { hiddenInsights++; return; }
    out.push({
      strength: Math.abs(t.diff),
      text: `🙂 An Tagen mit „${escapeHtml(t.h.label)}" lag deine Stimmung im Schnitt bei ${de1(t.ma)}, sonst bei ${de1(t.mb)} (${t.diff > 0 ? '+' : '−'}${de1(Math.abs(t.diff))}; ${t.n} Tage, ${fmtP(t.p)}).`
    });
  });
  return out;
}

function habitHabitInsights(dates) {
  // pro Habit-Paar nur die stärkere Richtung, sonst erscheint fast jeder Zusammenhang doppelt
  const tests = [];
  for (let i = 0; i < HABITS.length; i++) {
    for (let j = i + 1; j < HABITS.length; j++) {
      const A = HABITS[i], B = HABITS[j];
      let ab = 0, aNb = 0, nAb = 0, nAnB = 0;
      dates.forEach(d => {
        const hs = state.days[d].habits;
        if (hs[A.id]) { if (hs[B.id]) ab++; else aNb++; }
        else { if (hs[B.id]) nAb++; else nAnB++; }
      });
      const dirs = [
        { X: A, Y: B, nX: ab + aNb, nNotX: nAb + nAnB, pYX: (ab + aNb) ? ab / (ab + aNb) : 0, pYnX: (nAb + nAnB) ? nAb / (nAb + nAnB) : 0 },
        { X: B, Y: A, nX: ab + nAb, nNotX: aNb + nAnB, pYX: (ab + nAb) ? ab / (ab + nAb) : 0, pYnX: (aNb + nAnB) ? aNb / (aNb + nAnB) : 0 },
      ].filter(o => Math.min(o.nX, o.nNotX) >= 5 && (o.pYX - o.pYnX) * 100 >= 25);
      if (!dirs.length) continue;
      const best = dirs.sort((x, y) => (y.pYX - y.pYnX) - (x.pYX - x.pYnX))[0];
      tests.push({ ...best, p: fisherP(ab, aNb, nAb, nAnB) });
    }
  }
  const q = bhAdjust(tests.map(t => t.p));
  const out = [];
  tests.forEach((t, i) => {
    if (q[i] >= 0.05) { hiddenInsights++; return; }
    out.push({
      strength: t.pYX - t.pYnX,
      text: `🔗 An Tagen mit „${escapeHtml(t.X.label)}" kam „${escapeHtml(t.Y.label)}" ${Math.round(t.pYX * 100)} % der Zeit vor, sonst nur ${Math.round(t.pYnX * 100)} % (${fmtP(t.p)}).`
    });
  });
  return out;
}

function weekdayMoodInsights(dates) {
  const items = dates.filter(d => state.days[d].mood != null).map(d => ({ wd: weekdayIndexMon0(d), m: state.days[d].mood }));
  const spread = (moods) => {
    const sum = Array(7).fill(0), n = Array(7).fill(0);
    items.forEach((it, k) => { sum[it.wd] += moods[k]; n[it.wd]++; });
    const avgs = [];
    for (let i = 0; i < 7; i++) if (n[i] >= 3) avgs.push({ i, avg: sum[i] / n[i], n: n[i] });
    if (avgs.length < 2) return null;
    avgs.sort((a, b) => b.avg - a.avg);
    return { best: avgs[0], worst: avgs[avgs.length - 1], diff: avgs[0].avg - avgs[avgs.length - 1].avg };
  };
  const moods = items.map(it => it.m);
  const obs = spread(moods);
  if (!obs || obs.diff < 0.5) return [];
  // Test: Wie oft ist der Abstand zwischen bestem und schlechtestem Wochentag bei zufälliger Verteilung genauso groß?
  const rnd = seededRandom(101), perm = moods.slice();
  let hits = 0;
  for (let it = 0; it < PERM_ITER; it++) {
    for (let i = perm.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = perm[i]; perm[i] = perm[j]; perm[j] = t; }
    const r = spread(perm);
    if (r && r.diff >= obs.diff - 1e-9) hits++;
  }
  const p = (hits + 1) / (PERM_ITER + 1);
  if (p >= 0.05) { hiddenInsights++; return []; }
  return [{
    strength: obs.diff,
    text: `📅 Am ${WEEKDAYS_FULL[obs.best.i]} ist deine Stimmung im Schnitt am besten (${de1(obs.best.avg)}), am ${WEEKDAYS_FULL[obs.worst.i]} am schlechtesten (${de1(obs.worst.avg)}; ${fmtP(p)}).`
  }];
}

function weekdayHabitInsights(dates) {
  const tests = [];
  if (!dates.length) return [];
  HABITS.forEach(h => {
    const counts = Array(7).fill(0), trues = Array(7).fill(0);
    dates.forEach(d => {
      const wd = weekdayIndexMon0(d);
      counts[wd]++;
      if (state.days[d].habits[h.id]) trues[wd]++;
    });
    const totalTrue = trues.reduce((a, b) => a + b, 0);
    const overallRate = totalTrue / dates.length;
    let best = null;
    for (let i = 0; i < 7; i++) {
      if (counts[i] < 3) continue;
      const rate = trues[i] / counts[i];
      if (!best || rate > best.rate) best = { i, rate, n: counts[i], t: trues[i] };
    }
    if (!best || best.rate <= 0 || (best.rate - overallRate) * 100 < 30) return;
    // bester Tag gegen alle übrigen Tage; ×7, weil der beste von sieben Tagen ausgewählt wurde
    const p = Math.min(1, 7 * fisherP(best.t, best.n - best.t, totalTrue - best.t, (dates.length - best.n) - (totalTrue - best.t)));
    tests.push({ h, best, overallRate, p });
  });
  const q = bhAdjust(tests.map(t => t.p));
  const out = [];
  tests.forEach((t, i) => {
    if (q[i] >= 0.05) { hiddenInsights++; return; }
    out.push({
      strength: t.best.rate - t.overallRate,
      text: `📅 „${escapeHtml(t.h.label)}" kommt am häufigsten am ${WEEKDAYS_FULL[t.best.i]} vor (${Math.round(t.best.rate * 100)} % gegenüber ${Math.round(t.overallRate * 100)} % im Schnitt).`
    });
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
  const moods = dates.filter(d => state.days[d].mood != null).sort().map(d => state.days[d].mood);
  if (moods.length < 28) return [];
  const mid = Math.ceil(moods.length / 2);
  const halfDiff = arr => meanOf(arr.slice(mid)) - meanOf(arr.slice(0, mid));
  const diff = halfDiff(moods);
  if (Math.abs(diff) < 0.3) return [];
  // Stimmung hängt von Tag zu Tag zusammen -> ganze Wochenblöcke statt einzelner Tage mischen
  const blocks = [];
  for (let i = 0; i < moods.length; i += 7) blocks.push(moods.slice(i, i + 7));
  const rnd = seededRandom(202);
  let hits = 0;
  for (let it = 0; it < PERM_ITER; it++) {
    const b = blocks.slice();
    for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = b[i]; b[i] = b[j]; b[j] = t; }
    if (Math.abs(halfDiff(b.flat())) >= Math.abs(diff) - 1e-9) hits++;
  }
  const p = (hits + 1) / (PERM_ITER + 1);
  if (p >= 0.05) { hiddenInsights++; return []; }
  const a = meanOf(moods.slice(0, mid)), b = meanOf(moods.slice(mid));
  return [{
    strength: Math.abs(diff),
    text: `📈 Deine Stimmung ist im Verlauf des Zeitraums im Schnitt um ${de1(Math.abs(diff))} Punkte ${diff > 0 ? 'gestiegen' : 'gesunken'} (${de1(a)} → ${de1(b)}; ${fmtP(p)}).`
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
  if (minN >= 3) {
    const ma = highGroup.map(d => state.days[d].mood), mb = lowGroup.map(d => state.days[d].mood);
    const a = meanOf(ma), b = meanOf(mb);
    const diff = a - b;
    if (Math.abs(diff) >= 0.4) {
      const p = permTestDiff(ma, mb, 303);
      if (p < 0.05) {
        out.push({
          strength: Math.abs(diff),
          text: `💞 An Tagen mit einer Sex-Bewertung von 4+ Sternen lag deine Stimmung im Schnitt bei ${de1(a)}, bei niedrigerer Bewertung bei ${de1(b)} (${fmtP(p)}).`
        });
      } else hiddenInsights++;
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
  hiddenInsights = 0;
  // geprüfte Zusammenhänge zuerst, danach Serien und Zählwerte
  const byStrength = (a, b) => b.strength - a.strength;
  const tested = [
    ...habitMoodInsights(dates),
    ...moodTrendInsights(dates),
    ...weekdayMoodInsights(dates),
    ...habitHabitInsights(dates),
    ...weekdayHabitInsights(dates),
  ].sort(byStrength);
  const descriptive = [
    ...streakInsights(),
    ...sexInsights(dates),
    ...dateInsights(dates),
  ].sort(byStrength);
  const top = tested.concat(descriptive).slice(0, 12);
  const hidden = hiddenInsights
    ? `<p class="insight-empty">Nicht gezeigt: ${hiddenInsights} ${hiddenInsights === 1 ? 'Unterschied, der' : 'Unterschiede, die'} auch Zufall sein ${hiddenInsights === 1 ? 'kann' : 'können'}.</p>`
    : '';
  if (!top.length) {
    el.innerHTML = '<p class="insight-empty">Noch keine belastbaren Zusammenhänge in diesem Zeitraum.</p>' + hidden;
    return;
  }
  el.innerHTML = top.map(i => `<div class="insight">${i.text}</div>`).join('') + hidden;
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
      .map(t => `<div class="habit-sub" style="margin-left:0;">${escapeHtml(t)}</div>`).join('')
      + ((day.note || '').trim() ? `<div class="verlauf-satz">${escapeHtml(day.note.trim())}</div>` : '');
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


/* ================= WOCHENZIELE ================= */
// Ziel = { habit, kind: 'min'|'max', count (Tage pro Woche), from, until?, skipSick }
// Mehrere Ziele für denselben Habit sind Stufen: in einer Woche gilt das mit dem spätesten Start.
function weekStart(dateStr) { return addDays(dateStr, -weekdayIndexMon0(dateStr)); }
function goalActiveForWeek(habit, monday) {
  const sunday = addDays(monday, 6);
  const cands = state.goals.filter(g => g.habit === habit && g.from <= sunday && (!g.until || g.until >= monday));
  if (!cands.length) return null;
  return cands.sort((a, b) => a.from.localeCompare(b.from))[cands.length - 1];
}
function habitOrder(id) { return HABITS.findIndex(h => h.id === id); }
function goalsForWeek(monday) {
  const habits = [...new Set(state.goals.map(g => g.habit))].sort((a, b) => habitOrder(a) - habitOrder(b));
  return habits.map(h => goalActiveForWeek(h, monday)).filter(Boolean);
}
function weekCount(habit, monday) {
  let n = 0, logged = 0, sick = 0;
  for (let i = 0; i < 7; i++) {
    const d = state.days[addDays(monday, i)];
    if (!d) continue;
    logged++;
    if (d.habits[habit]) n++;
    if (d.habits.erkaeltet) sick++;
  }
  return { n, logged, sick };
}
function goalText(g) { return (g.kind === 'min' ? 'mind. ' : 'max. ') + g.count; }
function goalMet(g, c) { return g.kind === 'min' ? c.n >= g.count : c.n <= g.count; }

// Erfassen: Stand der Woche des gerade erfassten Tages
function renderGoalWeek() {
  const card = document.getElementById('goal-week-card');
  const el = document.getElementById('goal-week');
  const monday = weekStart(currentDate);
  const goals = goalsForWeek(monday);
  card.classList.toggle('hidden', !goals.length);
  el.innerHTML = goals.map(g => {
    const h = HABITS_BY_ID[g.habit];
    const c = weekCount(g.habit, monday);
    const over = g.kind === 'max' && c.n > g.count;
    const cls = g.kind === 'min' ? (c.n >= g.count ? 'ok' : '') : (over ? 'over' : '');
    const pct = g.count ? Math.min(100, c.n / g.count * 100) : (c.n ? 100 : 0);
    return `<div class="goal-row ${g.kind} ${cls}"><div class="goal-head"><span>${h.emoji} ${escapeHtml(h.label)}</span>`
      + `<span class="goal-val">${c.n} von ${goalText(g)}</span></div>`
      + `<div class="goal-bar"><i style="width:${pct}%"></i></div></div>`;
  }).join('');
}

// Auswertung: erreichte Wochen je Ziel (unabhängig vom gewählten Zeitraum)
function renderGoalStats() {
  const card = document.getElementById('goal-stats-card');
  const el = document.getElementById('goal-stats');
  card.classList.toggle('hidden', !state.goals.length);
  if (!state.goals.length) { el.innerHTML = ''; return; }
  const thisMonday = weekStart(fmtDate(new Date()));
  const goals = [...state.goals].sort((a, b) => habitOrder(a.habit) - habitOrder(b.habit) || a.from.localeCompare(b.from));
  el.innerHTML = goals.map(g => {
    const h = HABITS_BY_ID[g.habit];
    const endMonday = g.until ? weekStart(g.until) : thisMonday;
    const cells = [];
    let ok = 0, rated = 0;
    for (let m = weekStart(g.from); m <= endMonday && m <= thisMonday; m = addDays(m, 7)) {
      if (goalActiveForWeek(g.habit, m) !== g) continue; // eine spätere Stufe gilt
      const c = weekCount(g.habit, m);
      const tip = `Woche ab ${shortDate(m)}: ${c.n} Tage`;
      if (m === thisMonday) { cells.push(`<span class="run" title="${tip}, läuft"></span>`); continue; }
      if (!c.logged || (g.skipSick && c.sick >= 4)) { cells.push(`<span class="skip" title="${tip}, nicht gewertet"></span>`); continue; }
      rated++;
      const met = goalMet(g, c);
      if (met) ok++;
      cells.push(`<span class="${met ? 'ok' : 'miss'}" title="${tip}"></span>`);
    }
    const period = `ab ${shortDate(g.from)}` + (g.until ? ` bis ${shortDate(g.until)}` : '');
    const res = rated ? `${ok} von ${rated} Wochen erreicht` : 'noch keine volle Woche';
    return `<div class="goal-row"><div class="goal-head"><span>${h.emoji} ${escapeHtml(h.label)} · ${goalText(g)}</span>`
      + `<span class="goal-val">${res}</span></div><div class="goal-sub">${period}</div>`
      + `<div class="goal-weeks">${cells.join('')}</div></div>`;
  }).join('');
}

// Einstellungen: Ziele anlegen und löschen
const goalHabitSel = document.getElementById('goal-habit');
const goalKindSel = document.getElementById('goal-kind');
goalHabitSel.innerHTML = HABITS.map(h => `<option value="${h.id}">${h.emoji} ${escapeHtml(h.label)}</option>`).join('');
goalHabitSel.addEventListener('change', () => { goalKindSel.value = HABITS_BY_ID[goalHabitSel.value].negative ? 'max' : 'min'; });
goalKindSel.value = HABITS_BY_ID[goalHabitSel.value].negative ? 'max' : 'min';

function renderGoalSettings() {
  const fromEl = document.getElementById('goal-from');
  if (!fromEl.value) fromEl.value = fmtDate(new Date());
  const goals = [...state.goals].sort((a, b) => habitOrder(a.habit) - habitOrder(b.habit) || a.from.localeCompare(b.from));
  document.getElementById('goal-list').innerHTML = goals.map(g => {
    const h = HABITS_BY_ID[g.habit];
    const period = `ab ${shortDate(g.from)}` + (g.until ? ` bis ${shortDate(g.until)}` : '');
    return `<div class="goal-row"><div class="goal-head"><span>${h.emoji} ${escapeHtml(h.label)} · ${goalText(g)}</span>`
      + `<button type="button" class="goal-del" data-id="${escapeHtml(g.id)}">Löschen</button></div>`
      + `<div class="goal-sub">${period}${g.skipSick ? ' · ohne Krankheitswochen' : ''}</div></div>`;
  }).join('');
}
document.getElementById('goal-list').addEventListener('click', (e) => {
  const btn = e.target.closest('.goal-del');
  if (!btn) return;
  const g = state.goals.find(x => x.id === btn.dataset.id);
  if (!g || !confirm(`Ziel „${HABITS_BY_ID[g.habit].label} · ${goalText(g)}" löschen?`)) return;
  state.goals = state.goals.filter(x => x !== g);
  saveState();
  renderGoalSettings(); renderGoalWeek(); renderGoalStats();
});
document.getElementById('goal-add').addEventListener('click', () => {
  const count = Number(document.getElementById('goal-count').value);
  const from = document.getElementById('goal-from').value;
  const until = document.getElementById('goal-until').value;
  if (!Number.isInteger(count) || count < 0 || count > 7) { alert('Bitte 0 bis 7 Tage angeben.'); return; }
  if (!from) { alert('Bitte ein Startdatum angeben.'); return; }
  if (until && until < from) { alert('Das Enddatum liegt vor dem Start.'); return; }
  state.goals.push({
    id: 'g' + Date.now().toString(36), habit: goalHabitSel.value, kind: goalKindSel.value, count, from, until,
    skipSick: document.getElementById('goal-skip-sick').checked,
  });
  saveState();
  document.getElementById('goal-until').value = '';
  renderGoalSettings(); renderGoalWeek(); renderGoalStats();
});

/* ================= INIT ================= */
function renderAll() {
  renderGoalSettings();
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
