'use strict';

/* ================= HABITS DEFINITION ================= */
const HABITS = [
  { id: 'arbeit',         label: 'Gearbeitet',           emoji: '💼' },
  { id: 'dienstunfaehig', label: 'Dienstunfähig',        emoji: '🤕' },
  { id: 'erkaeltet',      label: 'Erkältet',             emoji: '🤧' },
  { id: 'therapie',       label: 'Therapiegespräch gehabt', emoji: '🛋️' },
  { id: 'sport',          label: 'Fitnessstudio',        emoji: '🏋️' },
  { id: 'beachvolleyball',label: 'Beachvolleyball gespielt', emoji: '🏐' },
  { id: 'schritte',       label: '≥ 14.000 Schritte',    emoji: '🚶' },
  { id: 'schlaf',         label: 'Gut geschlafen',       emoji: '😴' },
  { id: 'date',           label: 'Date gehabt',          emoji: '🍷' },
  { id: 'onaniert',       label: 'Onaniert',             emoji: '🖐️' },
  { id: 'porno',          label: 'Porno geschaut',       emoji: '🔞' },
  { id: 'sex',            label: 'Sex gehabt',           emoji: '❤️‍🔥' },
  { id: 'freunde',        label: 'Freunde getroffen',    emoji: '🧑‍🤝‍🧑' },
  { id: 'metime',         label: 'Me Time',              emoji: '🧖' },
  { id: 'doener',         label: 'Döner gegessen',       emoji: '🥙' },
  { id: 'hobby',          label: 'Kreatives Hobby gemacht', emoji: '🎨' },
  { id: 'stress',         label: 'Viel Stress',          emoji: '⚡' },
];
const HABITS_BY_ID = Object.fromEntries(HABITS.map(h => [h.id, h]));

const CATEGORIES = [
  { name: 'Arbeit & Gesundheit',     ids: ['arbeit', 'dienstunfaehig', 'erkaeltet', 'therapie'] },
  { name: 'Fitness & Körper',        ids: ['sport', 'beachvolleyball', 'schritte', 'schlaf'] },
  { name: 'Beziehung & Intimität',   ids: ['date', 'onaniert', 'porno', 'sex'] },
  { name: 'Soziales & Freizeit',     ids: ['freunde', 'metime', 'doener', 'hobby'] },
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

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      parsed.dateActivities = parsed.dateActivities || [];
      parsed.people = parsed.people || [];
      parsed.sexPractices = parsed.sexPractices || [];
      parsed.meTimeActivities = parsed.meTimeActivities || [];
      return parsed;
    }
  } catch (e) { /* ignore corrupt data */ }
  return { pinHash: null, salt: null, days: {}, dateActivities: [], people: [], sexPractices: [], meTimeActivities: [] };
}
function saveState() {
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

/* ================= PIN / LOCK ================= */
const lockScreen = document.getElementById('lock-screen');
const lockTitle = document.getElementById('lock-title');
const lockSub = document.getElementById('lock-sub');
const lockError = document.getElementById('lock-error');
const pinDotsEl = document.getElementById('pin-dots');
const appEl = document.getElementById('app');

let pinBuffer = '';
let pinMode = 'unlock';   // 'unlock' | 'setup1' | 'setup2' | 'change-old' | 'change1' | 'change2'
let pinTemp = '';

async function sha256Hex(str) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}
function randomSalt() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16))).map(b => b.toString(16).padStart(2, '0')).join('');
}
function renderPinDots() {
  const spans = pinDotsEl.querySelectorAll('span');
  spans.forEach((s, i) => s.classList.toggle('filled', i < pinBuffer.length));
}
function startLockFlow() {
  if (!state.pinHash) {
    pinMode = 'setup1';
    lockTitle.textContent = 'PIN einrichten';
    lockSub.textContent = 'Wähle einen 4-stelligen Code.';
  } else if (sessionStorage.getItem('ht_unlocked') === '1') {
    unlockApp();
    return;
  } else {
    pinMode = 'unlock';
    lockTitle.textContent = 'PIN eingeben';
    lockSub.textContent = '';
  }
  pinBuffer = '';
  lockError.textContent = '';
  renderPinDots();
  lockScreen.style.display = 'flex';
  appEl.hidden = true;
}
function unlockApp() {
  lockScreen.style.display = 'none';
  appEl.hidden = false;
  sessionStorage.setItem('ht_unlocked', '1');
  renderAll();
}

document.getElementById('keypad').addEventListener('click', async (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  const k = btn.dataset.k;
  lockError.textContent = '';

  if (k === 'back') { pinBuffer = pinBuffer.slice(0, -1); renderPinDots(); return; }
  if (k === 'forgot') {
    if (confirm('Wirklich ALLE Daten löschen und den PIN zurücksetzen? Das kann nicht rückgängig gemacht werden.')) {
      localStorage.removeItem(STORAGE_KEY);
      sessionStorage.removeItem('ht_unlocked');
      state = loadState();
      pinBuffer = '';
      startLockFlow();
    }
    return;
  }
  pinBuffer += k;
  renderPinDots();
  if (pinBuffer.length < 4) return;

  const entered = pinBuffer;
  pinBuffer = '';

  if (pinMode === 'setup1') {
    pinTemp = entered;
    pinMode = 'setup2';
    lockTitle.textContent = 'PIN bestätigen';
    lockSub.textContent = 'Gib den Code noch einmal ein.';
    renderPinDots();
    return;
  }
  if (pinMode === 'setup2') {
    if (entered !== pinTemp) {
      lockError.textContent = 'Codes stimmen nicht überein. Nochmal von vorn.';
      pinMode = 'setup1';
      lockTitle.textContent = 'PIN einrichten';
      lockSub.textContent = 'Wähle einen 4-stelligen Code.';
      renderPinDots();
      return;
    }
    state.salt = randomSalt();
    state.pinHash = await sha256Hex(state.salt + entered);
    saveState();
    unlockApp();
    return;
  }
  if (pinMode === 'unlock') {
    const hash = await sha256Hex(state.salt + entered);
    if (hash === state.pinHash) {
      unlockApp();
    } else {
      lockError.textContent = 'Falscher PIN.';
      renderPinDots();
    }
    return;
  }
  if (pinMode === 'change-old') {
    const hash = await sha256Hex(state.salt + entered);
    if (hash !== state.pinHash) {
      lockError.textContent = 'Falscher PIN.';
      renderPinDots();
      return;
    }
    pinMode = 'change1';
    lockTitle.textContent = 'Neuer PIN';
    lockSub.textContent = 'Wähle einen neuen 4-stelligen Code.';
    renderPinDots();
    return;
  }
  if (pinMode === 'change1') {
    pinTemp = entered;
    pinMode = 'change2';
    lockTitle.textContent = 'Neuer PIN bestätigen';
    lockSub.textContent = '';
    renderPinDots();
    return;
  }
  if (pinMode === 'change2') {
    if (entered !== pinTemp) {
      lockError.textContent = 'Codes stimmen nicht überein.';
      pinMode = 'change1';
      lockTitle.textContent = 'Neuer PIN';
      renderPinDots();
      return;
    }
    state.salt = randomSalt();
    state.pinHash = await sha256Hex(state.salt + entered);
    saveState();
    unlockApp();
    return;
  }
});

document.getElementById('btn-change-pin').addEventListener('click', () => {
  pinMode = 'change-old';
  pinBuffer = '';
  lockError.textContent = '';
  lockTitle.textContent = 'Aktuellen PIN eingeben';
  lockSub.textContent = '';
  renderPinDots();
  lockScreen.style.display = 'flex';
  appEl.hidden = true;
});

/* ================= TAB NAVIGATION ================= */
document.querySelectorAll('.navbtn').forEach(btn => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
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
const datePicker = document.getElementById('date-picker');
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
};
function defaultDetailFor(id) {
  if (id === 'date') return { activity: '', type: null, name: '' };
  if (id === 'metime') return { activities: [] };
  return { name: '', practices: [], rating: null };
}

function renderHabitList() {
  habitListEl.innerHTML = CATEGORIES.map(cat => `
    <div class="habit-category">${cat.name}</div>
    ${cat.ids.map(id => {
      const h = HABITS_BY_ID[id];
      const editable = DETAIL_HABITS[h.id] ? ' data-editable' : '';
      return `
        <div class="habit-row">
          <div class="habit-label"${editable}>
            <span class="habit-emoji">${h.emoji}</span><span>${h.label}</span>
          </div>
          <div class="switch" data-id="${h.id}"></div>
        </div>
        ${DETAIL_HABITS[h.id] ? `<div class="habit-sub" id="habit-sub-${h.id}"></div>` : ''}
      `;
    }).join('')}
  `).join('');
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
  if (DETAIL_HABITS[id]) {
    const detailKey = DETAIL_HABITS[id].detailKey;
    if (day.habits[id]) {
      day[detailKey] = day[detailKey] || defaultDetailFor(id);
      saveState();
      renderErfassenValues();
      DETAIL_HABITS[id].open();
      return;
    } else {
      day[detailKey] = null;
    }
  }
  saveState();
  renderErfassenValues();
  showToast();
}

function describeDateDetail(active, detail) {
  if (!active || !detail) return '';
  const typeLabel = detail.type === 'erstes' ? 'Erstes Date' : detail.type === 'folge' ? 'Folgedate' : '';
  return [detail.name, detail.activity, typeLabel].filter(Boolean).join(' · ');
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

noteField.addEventListener('input', () => {
  clearTimeout(noteField._t);
  noteField._t = setTimeout(() => {
    const day = getDay(currentDate, true);
    day.note = noteField.value;
    saveState();
    showToast();
  }, 500);
});

function renderErfassenValues() {
  const day = getDay(currentDate, false) || { habits: {}, mood: null, note: '' };
  currentDateLabel.textContent = humanDate(currentDate);
  habitListEl.querySelectorAll('.switch').forEach(sw => {
    sw.classList.toggle('on', !!day.habits[sw.dataset.id]);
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

  document.querySelectorAll('.date-switch .dbtn').forEach(b => b.classList.remove('active'));
  const today = fmtDate(new Date());
  const yesterday = addDays(today, -1);
  if (currentDate === today) document.querySelector('.dbtn[data-d="today"]').classList.add('active');
  else if (currentDate === yesterday) document.querySelector('.dbtn[data-d="yesterday"]').classList.add('active');
  else document.querySelector('.dbtn[data-d="pick"]').classList.add('active');
}

document.querySelectorAll('.dbtn').forEach(btn => {
  btn.addEventListener('click', () => {
    const d = btn.dataset.d;
    const today = fmtDate(new Date());
    if (d === 'today') { currentDate = today; renderErfassenValues(); }
    else if (d === 'yesterday') { currentDate = addDays(today, -1); renderErfassenValues(); }
    else if (d === 'pick') { datePicker.value = currentDate; datePicker.showPicker ? datePicker.showPicker() : datePicker.click(); }
  });
});
datePicker.addEventListener('change', () => {
  if (datePicker.value) { currentDate = datePicker.value; renderErfassenValues(); }
});

function jumpToDate(dateStr) {
  currentDate = dateStr;
  renderErfassenValues();
  switchTab('erfassen');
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

/* ================= DATE DETAIL MODAL ================= */
const dateModal = document.getElementById('date-modal');
const activityListEl = document.getElementById('activity-list');
const activityNewInput = document.getElementById('activity-new-input');
const datePersonListEl = document.getElementById('date-person-list');
const datePersonNewInput = document.getElementById('date-person-new-input');

function openDateModal() {
  const day = getDay(currentDate, true);
  day.dateDetail = day.dateDetail || { activity: '', type: null, name: '' };
  renderDateModal();
  dateModal.hidden = false;
}
function closeDateModal() {
  dateModal.hidden = true;
  renderErfassenValues();
}
function renderDateModal() {
  const day = getDay(currentDate, true);
  const detail = day.dateDetail;

  document.querySelectorAll('#date-modal .type-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.type === detail.type);
  });
  renderChips(datePersonListEl, state.people, p => p === detail.name);
  renderChips(activityListEl, state.dateActivities, a => a === detail.activity);
}

document.querySelectorAll('#date-modal .type-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const day = getDay(currentDate, true);
    day.dateDetail.type = day.dateDetail.type === btn.dataset.type ? null : btn.dataset.type;
    saveState();
    renderDateModal();
  });
});

datePersonListEl.addEventListener('click', (e) => {
  const chip = e.target.closest('.activity-chip');
  if (!chip) return;
  const day = getDay(currentDate, true);
  day.dateDetail.name = day.dateDetail.name === chip.dataset.val ? '' : chip.dataset.val;
  saveState();
  renderDateModal();
});
wireNewEntryInput(datePersonNewInput, (val) => {
  const day = getDay(currentDate, true);
  if (!state.people.includes(val)) state.people.push(val);
  day.dateDetail.name = val;
  saveState();
  renderDateModal();
});

activityListEl.addEventListener('click', (e) => {
  const chip = e.target.closest('.activity-chip');
  if (!chip) return;
  const day = getDay(currentDate, true);
  day.dateDetail.activity = day.dateDetail.activity === chip.dataset.val ? '' : chip.dataset.val;
  saveState();
  renderDateModal();
});
wireNewEntryInput(activityNewInput, (val) => {
  const day = getDay(currentDate, true);
  if (!state.dateActivities.includes(val)) state.dateActivities.push(val);
  day.dateDetail.activity = val;
  saveState();
  renderDateModal();
});

document.getElementById('date-modal-close').addEventListener('click', closeDateModal);
document.getElementById('date-modal-done').addEventListener('click', closeDateModal);

/* ================= SEX DETAIL MODAL ================= */
const sexModal = document.getElementById('sex-modal');
const sexPersonListEl = document.getElementById('sex-person-list');
const sexPersonNewInput = document.getElementById('sex-person-new-input');
const sexPracticeListEl = document.getElementById('sex-practice-list');
const sexPracticeNewInput = document.getElementById('sex-practice-new-input');

function openSexModal() {
  const day = getDay(currentDate, true);
  day.sexDetail = day.sexDetail || { name: '', practices: [], rating: null };
  renderSexModal();
  sexModal.hidden = false;
}
function closeSexModal() {
  sexModal.hidden = true;
  renderErfassenValues();
}
function renderSexModal() {
  const day = getDay(currentDate, true);
  const detail = day.sexDetail;

  renderChips(sexPersonListEl, state.people, p => p === detail.name);
  renderChips(sexPracticeListEl, state.sexPractices, p => detail.practices.includes(p));
  document.querySelectorAll('#sex-star-row button').forEach(b => {
    b.classList.toggle('active', Number(b.dataset.star) <= (detail.rating || 0));
  });
}

sexPersonListEl.addEventListener('click', (e) => {
  const chip = e.target.closest('.activity-chip');
  if (!chip) return;
  const day = getDay(currentDate, true);
  day.sexDetail.name = day.sexDetail.name === chip.dataset.val ? '' : chip.dataset.val;
  saveState();
  renderSexModal();
});
wireNewEntryInput(sexPersonNewInput, (val) => {
  const day = getDay(currentDate, true);
  if (!state.people.includes(val)) state.people.push(val);
  day.sexDetail.name = val;
  saveState();
  renderSexModal();
});

sexPracticeListEl.addEventListener('click', (e) => {
  const chip = e.target.closest('.activity-chip');
  if (!chip) return;
  const day = getDay(currentDate, true);
  const val = chip.dataset.val;
  const idx = day.sexDetail.practices.indexOf(val);
  if (idx === -1) day.sexDetail.practices.push(val); else day.sexDetail.practices.splice(idx, 1);
  saveState();
  renderSexModal();
});
wireNewEntryInput(sexPracticeNewInput, (val) => {
  const day = getDay(currentDate, true);
  if (!state.sexPractices.includes(val)) state.sexPractices.push(val);
  if (!day.sexDetail.practices.includes(val)) day.sexDetail.practices.push(val);
  saveState();
  renderSexModal();
});

document.getElementById('sex-star-row').addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  const day = getDay(currentDate, true);
  const val = Number(btn.dataset.star);
  day.sexDetail.rating = day.sexDetail.rating === val ? null : val;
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
  const day = getDay(currentDate, true);
  day.meTimeDetail = day.meTimeDetail || { activities: [] };
  renderMeTimeModal();
  meTimeModal.hidden = false;
}
function closeMeTimeModal() {
  meTimeModal.hidden = true;
  renderErfassenValues();
}
function renderMeTimeModal() {
  const day = getDay(currentDate, true);
  const detail = day.meTimeDetail;
  renderChips(meTimeActivityListEl, state.meTimeActivities, a => detail.activities.includes(a));
}

meTimeActivityListEl.addEventListener('click', (e) => {
  const chip = e.target.closest('.activity-chip');
  if (!chip) return;
  const day = getDay(currentDate, true);
  const val = chip.dataset.val;
  const idx = day.meTimeDetail.activities.indexOf(val);
  if (idx === -1) day.meTimeDetail.activities.push(val); else day.meTimeDetail.activities.splice(idx, 1);
  saveState();
  renderMeTimeModal();
});
wireNewEntryInput(meTimeActivityNewInput, (val) => {
  const day = getDay(currentDate, true);
  if (!state.meTimeActivities.includes(val)) state.meTimeActivities.push(val);
  if (!day.meTimeDetail.activities.includes(val)) day.meTimeDetail.activities.push(val);
  saveState();
  renderMeTimeModal();
});

document.getElementById('metime-modal-close').addEventListener('click', closeMeTimeModal);
document.getElementById('metime-modal-done').addEventListener('click', closeMeTimeModal);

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
  const first = dates[0], today = fmtDate(new Date());
  let best = 0, run = 0, current = 0;
  let d = first;
  const set = new Set(dates);
  while (d <= today) {
    const entry = state.days[d];
    const truthy = entry && !!entry.habits[habitId];
    if (truthy) { run++; best = Math.max(best, run); } else { run = 0; }
    d = addDays(d, 1);
  }
  // current streak: walk backward from today (or yesterday if today not logged yet)
  let cursor = state.days[today] ? today : addDays(today, -1);
  while (state.days[cursor] && state.days[cursor].habits[habitId]) {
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
      const row = document.createElement('div');
      row.className = 'stat-row';
      row.innerHTML = `
        <div class="stat-top"><span>${h.emoji} ${h.label}</span><span>${pct}% (${trueCount}/${dates.length})</span></div>
        <div class="stat-bar-bg"><div class="stat-bar-fg" style="width:${pct}%"></div></div>
        <div class="stat-streaks">Aktuelle Serie: ${current} Tag(e) · Beste Serie: ${best} Tag(e)</div>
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
  const out = [];
  for (let i = 0; i < HABITS.length; i++) {
    for (let j = 0; j < HABITS.length; j++) {
      if (i === j) continue;
      const A = HABITS[i], B = HABITS[j];
      const withA = dates.filter(d => state.days[d].habits[A.id]);
      const withoutA = dates.filter(d => !state.days[d].habits[A.id]);
      const minN = Math.min(withA.length, withoutA.length);
      if (minN < 1) continue;
      const pB_A = withA.filter(d => state.days[d].habits[B.id]).length / withA.length;
      const pB_notA = withoutA.filter(d => state.days[d].habits[B.id]).length / withoutA.length;
      const diff = (pB_A - pB_notA) * 100;
      if (diff >= 25) {
        out.push({
          strength: diff / 100,
          text: `🔗 An Tagen mit „${A.label}" kam „${B.label}" ${Math.round(pB_A * 100)}% der Zeit vor, sonst nur ${Math.round(pB_notA * 100)}%${lowDataHint(minN)}.`
        });
      }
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
      out.push({ strength: current / 10, text: `🔥 Aktuelle Serie bei „${h.label}": ${current} Tage in Folge.` });
    } else if (best >= 3) {
      out.push({ strength: best / 20, text: `🔥 Beste bisherige Serie bei „${h.label}": ${best} Tage in Folge.` });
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
  entries.forEach(d => { const a = state.days[d].dateDetail.activity; if (a) activityCounts[a] = (activityCounts[a] || 0) + 1; });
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
function renderVerlauf() {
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
    const detailLines = [dateText, sexText, meTimeText].filter(Boolean)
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

document.getElementById('import-file').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const imported = JSON.parse(reader.result);
      if (!imported.days) throw new Error('invalid');
      if (confirm('Backup importieren? Vorhandene Daten werden überschrieben.')) {
        state = imported;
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
      sessionStorage.removeItem('ht_unlocked');
      state = loadState();
      renderAll();
      startLockFlow();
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

renderHabitList();
renderErfassenValues();
startLockFlow();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
}
