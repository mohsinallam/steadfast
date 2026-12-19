'use strict';
/* Steadfast — a private, offline health coach. All data stays in this browser's storage. */

const STORE = 'steadfast.v1';
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const key = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (k, n) => { const d = parseKey(k); d.setDate(d.getDate() + n); return key(d); };
const diffDays = (a, b) => Math.round((parseKey(b) - parseKey(a)) / 864e5);
const fmt = n => (n == null || isNaN(n)) ? '–' : Math.round(n).toLocaleString('en-US');
const r1 = n => Math.round(n * 10) / 10;
const uid = () => Math.random().toString(36).slice(2, 10);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const today = () => key();
const dateLabel = k => parseKey(k).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const hm = d => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const MEALS = ['Breakfast', 'Lunch', 'Dinner', 'Snacks'];
const PRAYERS = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];
const DAYNAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/* ---------- storage ---------- */
let db = load();
function load() {
  try { const x = JSON.parse(localStorage.getItem(STORE)); if (x && x.profiles) return x; } catch (e) { /* fall through */ }
  return { v: 1, activeId: null, profiles: {} };
}
function save() {
  try { localStorage.setItem(STORE, JSON.stringify(db)); }
  catch (e) { alert('Could not save. Storage may be full: export a backup from More → Backup.'); }
}
const P = () => db.profiles[db.activeId];

const S = { tab: 'today', date: today(), sheet: null, q: '', meal: 'Lunch', pick: null, wk: null, urge: null, chk: [null, null, null, null] };

const blankDay = () => ({ steps: null, water: 0, veg: 0, sugary: 0, sweets: 0, fastfood: 0, cooked: false, workout: false, prayers: [0, 0, 0, 0, 0], screen: null, phoneOut: null, sleep: null, mood: null, stress: null, reading: false, foods: [], note: '' });
const D = k => P().days[k] || blankDay();          // read without creating
const M = k => { const p = P(); return p.days[k] || (p.days[k] = blankDay()); }; // read, creating if needed
const touched = k => !!P().days[k];

function newProfile(f) {
  const t = today(), w = +f.weight || 80;
  return {
    id: uid(), name: f.name || 'Me', sex: f.sex || 'male', age: +f.age || 30, heightCm: +f.height || 170,
    startWeight: w, goalWeight: +f.goal || Math.round(w * 0.85), baseSteps: +f.steps || 4000, baseScreen: +f.screen || 6,
    liver: !!f.liver, startDate: t, level: 1, levelSince: t, city: 'Doha', lat: 25.2854, lng: 51.531, asr: 1,
    ramadan: false, sound: true, workoutDays: [0, 2, 4], habitName: 'Urge control', days: {}, weights: [{ d: t, kg: w }],
    fasts: [], fastActive: null, urges: [], checks: [], customFoods: [], recent: [], lastReview: null,
  };
}

/* ---------- targets ---------- */
const weights = () => P().weights.slice().sort((a, b) => a.d.localeCompare(b.d));
const latestWeight = () => { const w = weights(); return w.length ? w[w.length - 1].kg : P().startWeight; };
const weightAtOrBefore = k => { const w = weights().filter(x => x.d <= k); return w.length ? w[w.length - 1].kg : null; };
const weekIdx = k => Math.max(0, Math.floor(diffDays(P().startDate, k) / 7));
const stepTarget = k => Math.min(10000, Math.round((P().baseSteps + 500 * (weekIdx(k) + 1)) / 500) * 500);
const screenTarget = k => Math.max(3, r1(P().baseScreen - 0.5 * (weekIdx(k) + 1)));
const fastTarget = () => P().level >= 6 ? 16 : P().level >= 5 ? 14 : 12;
const sugaryLimit = () => P().level >= 4 ? 0 : 1;
const vegTarget = () => P().level >= 5 ? 5 : 3;
function bmr() { const p = P(); return 10 * latestWeight() + 6.25 * p.heightCm - 5 * p.age + (p.sex === 'female' ? -161 : 5); }
function kcalTarget() { const min = P().sex === 'female' ? 1200 : 1500; return Math.max(min, Math.round((bmr() * 1.2 - 600) / 50) * 50); }
const proteinTarget = () => Math.round(P().goalWeight * 1.2);
const totals = d => d.foods.reduce((a, f) => ({ kcal: a.kcal + f.kcal * f.q, p: a.p + f.p * f.q }), { kcal: 0, p: 0 });
const bmi = () => latestWeight() / Math.pow(P().heightCm / 100, 2);
const workoutsDone = () => Object.values(P().days).filter(d => d.workout).length;
const phaseIdx = () => Math.min(PHASES.length - 1, Math.floor(workoutsDone() / 6));
function fastHoursEnding(k) {
  return P().fasts.filter(f => key(new Date(f.end)) === k).reduce((m, f) => Math.max(m, (f.end - f.start) / 36e5), 0);
}

/* ---------- habits ---------- */
// done: true / false / null (not logged)
const lim = (k, v, max) => touched(k) ? v <= max : null;
const HABITS = [
  { k: 'steps', lvl: 1, label: k => `Steps ≥ ${fmt(stepTarget(k))}`, ev: (d, k) => d.steps == null ? null : d.steps >= stepTarget(k), det: (d, k) => `${fmt(d.steps)} / ${fmt(stepTarget(k))}`,
    fix: 'Add one 15-minute walk after Isha, every day. Walk during phone calls.',
    coach: (d, k) => { const s = stepTarget(k) - (d.steps || 0); return `Steps: ${fmt(d.steps)} against a target of ${fmt(stepTarget(k))}. ${fmt(s)} short, which is about ${Math.ceil(s / 100)} minutes of walking. Walk after Maghrib today.`; } },
  { k: 'water', lvl: 1, label: () => 'Water ≥ 8 glasses', ev: d => d.water >= 8, det: d => `${d.water} / 8`,
    fix: 'Keep a 1.5 L bottle on your desk and in the car. Finish it by Asr.',
    coach: d => `Water: ${d.water} of 8 glasses. In Qatar's heat you need more, not less. Bottle on the desk, finished by Asr.` },
  { k: 'sugary', lvl: 1, label: () => sugaryLimit() ? 'Sugary drinks ≤ 1' : 'No sugary drinks', ev: (d, k) => lim(k, d.sugary, sugaryLimit()), det: d => `${d.sugary} today`,
    fix: 'No sugary drinks in the house or the car. Order water or unsweetened tea by default.',
    coach: d => `Sugary drinks: ${d.sugary}. Your liver turns that sugar straight into fat. Water or unsweetened tea only.` },
  { k: 'food', lvl: 1, label: () => `Food logged, ≤ ${fmt(kcalTarget())} kcal`, ev: d => d.foods.length ? totals(d).kcal <= kcalTarget() + 100 : false, det: d => d.foods.length ? `${fmt(totals(d).kcal)} kcal` : 'Not logged',
    fix: 'Log each meal straight after eating, not at night from memory. Use Recent for speed.',
    coach: d => d.foods.length ? `Calories: ${fmt(totals(d).kcal)} against ${fmt(kcalTarget())}. ${fmt(totals(d).kcal - kcalTarget())} over. Cut one roti or half the rice at dinner.` : 'No food logged. Unlogged eating is always more than you think. Log every meal today.' },
  { k: 'prayers', lvl: 1, label: () => P().level >= 5 ? 'All 5 prayers on time' : 'All 5 prayers prayed', ev: d => P().level >= 5 ? d.prayers.every(x => x === 1) : d.prayers.every(x => x > 0), det: d => `${d.prayers.filter(x => x > 0).length} / 5`,
    fix: 'Pray within 15 minutes of the adhan. Stop work. It resets your focus too.',
    coach: d => `Prayers: ${d.prayers.filter(x => x > 0).length} of 5. Make each salah an anchor: a glass of water and a few minutes of walking after each one.` },
  { k: 'workout', lvl: 2, label: () => 'Home workout', applies: k => P().workoutDays.includes(parseKey(k).getDay()) || D(k).workout, ev: d => d.workout, det: d => d.workout ? 'Done' : '15–20 min',
    fix: 'Lock workouts into the calendar: right after Maghrib on workout days.',
    coach: () => 'Workout skipped. 15 minutes, no equipment, no excuses. Do it before dinner today.' },
  { k: 'phoneOut', lvl: 2, label: () => 'Phone out of bedroom last night', ev: d => d.phoneOut, det: d => d.phoneOut == null ? 'Not logged' : d.phoneOut ? 'Yes' : 'No',
    fix: 'The charger moves to the living room tonight. Use a cheap alarm clock.',
    coach: () => 'The phone slept in the bedroom. Charge it in another room tonight. Your sleep and your discipline both depend on it.' },
  { k: 'sleep', lvl: 2, label: () => 'Sleep ≥ 7 h', ev: d => d.sleep == null ? null : d.sleep >= 7, det: d => d.sleep == null ? 'Not logged' : `${d.sleep} h`,
    fix: 'Same wake-up time every day, weekends included. Lights out 30 minutes earlier.',
    coach: d => `Sleep: ${d.sleep ?? '?'} h. Under 7 hours raises hunger hormones and sugar cravings. Lights out 30 minutes earlier tonight.` },
  { k: 'veg', lvl: 3, label: () => `Veg / fruit ≥ ${vegTarget()} servings`, ev: d => d.veg >= vegTarget(), det: d => `${d.veg} / ${vegTarget()}`,
    fix: 'Add a cucumber–tomato salad to lunch and dinner, and a fruit at Asr.',
    coach: d => `Veg and fruit: ${d.veg} of ${vegTarget()}. Half the plate is salad or sabzi. Start at lunch.` },
  { k: 'junk', lvl: 3, label: () => 'Sweets + fast food ≤ 1', ev: (d, k) => lim(k, d.sweets + d.fastfood, 1), det: d => `${d.sweets + d.fastfood} today`,
    fix: 'Pick ONE treat day per week. All other days: none. Don\'t keep sweets at home.',
    coach: d => `Sweets and fast food: ${d.sweets + d.fastfood}. One per day, maximum. Plan your one treat. Don't graze.` },
  { k: 'screen', lvl: 3, label: k => `Screen time ≤ ${screenTarget(k)} h`, ev: (d, k) => d.screen == null ? null : d.screen <= screenTarget(k), det: d => d.screen == null ? 'Not logged' : `${d.screen} h`,
    fix: 'Set Screen Time app limits for social apps: 1 hour total per day.',
    coach: (d, k) => `Screen time: ${d.screen} h against a target of ${screenTarget(k)} h. Set app limits in Screen Time now. Grayscale helps.` },
  { k: 'cooked', lvl: 4, label: () => 'Home-cooked meal', ev: d => d.cooked, det: d => d.cooked ? 'Yes' : 'No',
    fix: 'Batch-cook dal and one sabzi at the weekend: 3 days of meals in one session.',
    coach: () => 'No home-cooked meal. You have a kitchen. Batch-cook dal and sabzi this weekend.' },
  { k: 'fast', lvl: 4, label: () => `Overnight fast ≥ ${fastTarget()} h`, applies: () => !P().ramadan, ev: (d, k) => fastHoursEnding(k) >= fastTarget(), det: (d, k) => { const h = fastHoursEnding(k); return h ? `${r1(h)} h` : 'Use the fasting timer'; },
    fix: 'The kitchen closes after Isha. Only water until breakfast. Start the timer at your last bite.',
    coach: () => `Overnight fast under ${fastTarget()} h. Close the kitchen after Isha and start the fasting timer at your last bite.` },
  { k: 'reading', lvl: 5, label: () => 'Read 10 pages', ev: d => d.reading, det: d => d.reading ? 'Done' : '10 pages',
    fix: '10 pages after Fajr, before touching the phone.',
    coach: () => 'No reading. 10 pages after Fajr, before the phone. Small, daily, done.' },
];
const activeHabits = k => HABITS.filter(h => h.lvl <= P().level && (!h.applies || h.applies(k)));
function dayScore(k) {
  const d = D(k);
  const items = activeHabits(k).map(h => ({ k: h.k, label: h.label(k), done: h.ev(d, k), det: h.det(d, k), h }));
  const done = items.filter(i => i.done === true).length;
  return { items, done, total: items.length, pct: items.length ? done / items.length : 0 };
}
function adherence(ndays = 7, end = addDays(today(), -1)) {
  let s = 0, n = 0;
  for (let i = 0; i < ndays; i++) { const k = addDays(end, -i); if (k < P().startDate) break; s += dayScore(k).pct; n++; }
  return n ? s / n : 0;
}
function levelStatus() {
  const p = P(), days = diffDays(p.levelSince, today()), adh = adherence();
  return { days, adh, can: p.level < LEVELS.length && days >= 14 && adh >= 0.7 };
}

/* ---------- prayer times ---------- */
function prayerTimes(k) {
  const p = P(), date = parseKey(k), tz = -date.getTimezoneOffset() / 60;
  const t = PrayerCalc.times(date, p.lat, p.lng, tz, p.asr);
  const at = h => new Date(date.getTime() + h * 36e5);
  return { list: [t.fajr, t.dhuhr, t.asr, t.maghrib, t.isha].map(at), sunrise: at(t.sunrise) };
}
function nextPrayer() {
  const now = new Date(), t = prayerTimes(today()).list;
  for (let i = 0; i < 5; i++) if (t[i] > now) return { i, at: t[i] };
  return { i: 0, at: prayerTimes(addDays(today(), 1)).list[0] };
}
const countdown = ms => { const m = Math.max(0, Math.round(ms / 6e4)); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`; };

/* ---------- small UI helpers ---------- */
const ICON = {
  today: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16.2 9.5"/>',
  food: '<path d="M7 3v7a2 2 0 0 0 2 2v9M11 3v7a2 2 0 0 1-2 2M9 3v5M17 21V3c-2 1-3 4-3 8h3"/>',
  train: '<path d="M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5M6.5 12h11"/>',
  progress: '<path d="M3 20h18M6.5 16v-4M11.5 16V7M16.5 16v-6"/>',
  more: '<circle cx="5.5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18.5" cy="12" r="1.3"/>',
  chev: '<path d="M9 6l6 6-6 6"/>', back: '<path d="M15 6l-6 6 6 6"/>',
};
const icon = (n, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[n]}</svg>`;
function ring(pct, size = 64, label = '', color = 'var(--accent)') {
  const r = (size - 8) / 2, c = 2 * Math.PI * r, off = c * (1 - clamp(pct, 0, 1));
  return `<svg class="ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke="var(--fill)" stroke-width="7" fill="none"/><circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke="${color}" stroke-width="7" fill="none" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${off}" transform="rotate(-90 ${size / 2} ${size / 2})"/><text x="50%" y="53%" dominant-baseline="middle" text-anchor="middle">${label}</text></svg>`;
}
const stepper = (k, f, label, sub = '') => `<div class="row"><div class="grow"><div>${label}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div><div class="stepper"><button data-a="inc" data-f="${f}" data-v="-1" aria-label="Less">−</button><b>${D(k)[f]}</b><button data-a="inc" data-f="${f}" data-v="1" aria-label="More">+</button></div></div>`;
const toggle = (k, f, label, sub = '') => { const on = D(k)[f]; return `<div class="row"><div class="grow"><div>${label}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div><button class="tog ${on ? 'on' : ''}" data-a="tog" data-f="${f}" role="switch" aria-checked="${!!on}"><i></i></button></div>`; };
const numIn = (k, f, label, unit, step = 'any', sub = '') => `<div class="row"><div class="grow"><div>${label}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div><input class="num" type="number" inputmode="decimal" step="${step}" min="0" data-f="${f}" value="${D(k)[f] ?? ''}" placeholder="0"><span class="unit">${unit}</span></div>`;
const scale = (k, f, label) => `<div class="row col"><div>${label}</div><div class="scale">${[...Array(10)].map((_, i) => `<button class="${D(k)[f] === i + 1 ? 'on' : ''}" data-a="set" data-f="${f}" data-v="${i + 1}">${i + 1}</button>`).join('')}</div></div>`;
const card = (inner, title = '', id = '', cls = '') => `${title ? `<h3 class="sec">${title}</h3>` : ''}<div class="card ${cls}" ${id ? `id="${id}"` : ''}>${inner}</div>`;
const linkRow = (a, label, sub = '', v = '') => `<button class="row link" data-a="${a}" ${v ? `data-v="${v}"` : ''}><div class="grow"><div>${label}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>${icon('chev', 'muted')}</button>`;
function dateNav() {
  const k = S.date, isT = k === today();
  return `<div class="datenav"><button data-a="day" data-v="-1" aria-label="Previous day">${icon('back')}</button><span>${isT ? 'Today' : dateLabel(k)}</span><button data-a="day" data-v="1" ${isT ? 'disabled' : ''} aria-label="Next day">${icon('chev')}</button></div>`;
}
const sheetHead = (title, back = 'close') => `<header class="sheethead"><button class="back" data-a="${back}">${icon('back')} Back</button><h1>${title}</h1></header>`;

/* ---------- charts ---------- */
function barChart(vals, labels, { target = null, color = 'var(--accent)', hitColor = 'var(--ok)', fmtV = fmt } = {}) {
  const W = 320, H = 130, top = 14, bot = 18, n = vals.length, bw = W / n;
  const max = Math.max(target || 0, ...vals.map(v => v || 0), 1) * 1.1;
  const y = v => top + (H - top - bot) * (1 - v / max);
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">`;
  vals.forEach((v, i) => {
    if (v) s += `<rect x="${i * bw + bw * 0.18}" y="${y(v)}" width="${bw * 0.64}" height="${H - bot - y(v)}" rx="3" fill="${target && v >= target ? hitColor : color}"/>`;
    s += `<text x="${i * bw + bw / 2}" y="${H - 4}" text-anchor="middle" class="lbl">${labels[i]}</text>`;
  });
  if (target) s += `<line x1="0" x2="${W}" y1="${y(target)}" y2="${y(target)}" class="tline"/><text x="${W - 2}" y="${y(target) - 3}" text-anchor="end" class="lbl">${fmtV(target)}</text>`;
  return s + '</svg>';
}
function lineChart(series, labels, { min = null, max = null, target = null } = {}) {
  const W = 320, H = 140, top = 12, bot = 18, left = 4;
  const all = series.flatMap(s => s.vals).filter(v => v != null);
  if (!all.length) return '<p class="sub pad">Not enough data yet.</p>';
  let lo = min ?? Math.min(...all, target ?? Infinity), hi = max ?? Math.max(...all, target ?? -Infinity);
  if (hi - lo < 1) { hi += 1; lo -= 1; }
  const n = labels.length, x = i => left + (W - left * 2) * (n === 1 ? 0.5 : i / (n - 1)), y = v => top + (H - top - bot) * (1 - (v - lo) / (hi - lo));
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">`;
  if (target != null) s += `<line x1="0" x2="${W}" y1="${y(target)}" y2="${y(target)}" class="tline"/>`;
  series.forEach(sr => {
    const pts = sr.vals.map((v, i) => v == null ? null : `${x(i)},${y(v)}`).filter(Boolean);
    if (pts.length > 1) s += `<polyline points="${pts.join(' ')}" fill="none" stroke="${sr.color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`;
    sr.vals.forEach((v, i) => { if (v != null) s += `<circle cx="${x(i)}" cy="${y(v)}" r="3" fill="${sr.color}"/>`; });
  });
  const step = Math.ceil(n / 7);
  labels.forEach((l, i) => { if (i % step === 0 || i === n - 1) s += `<text x="${clamp(x(i), 12, W - 12)}" y="${H - 4}" text-anchor="middle" class="lbl">${l}</text>`; });
  return s + `<text x="${W - 2}" y="${top - 2}" text-anchor="end" class="lbl">${r1(hi)}</text><text x="${W - 2}" y="${H - bot - 3}" text-anchor="end" class="lbl">${r1(lo)}</text></svg>`;
}
const lastNDays = n => [...Array(n)].map((_, i) => addDays(today(), i - n + 1));
const dayInitial = k => DAYNAMES[parseKey(k).getDay()][0];

/* ---------- coach ---------- */
function coach() {
  const p = P(), y = addDays(today(), -1);
  if (diffDays(p.startDate, today()) === 0) return { t: 'Day 1. Planning is over. Log everything tonight: steps, food, prayers. Tracking is the habit that builds every other habit.' };
  if (!touched(y)) return { t: 'Yesterday isn\'t logged. Untracked days are where progress dies. Log it now. It takes 3 minutes.', a: 'gotoY' };
  const sc = dayScore(y), pct = Math.round(sc.pct * 100);
  const miss = sc.items.find(i => i.done !== true);
  if (!miss) return { t: `Yesterday: ${pct}%. Every target hit. Now do it again.` };
  return { t: `Yesterday: ${pct}%. ${miss.h.coach(D(y), y)}` };
}

/* ---------- views: Today ---------- */
function vToday() {
  const p = P(), k = S.date, isT = k === today(), sc = dayScore(k);
  const lv = LEVELS[p.level - 1];
  let h = `<header class="big"><div><div class="eyebrow">Level ${p.level} · ${lv.n}</div><h1>${isT ? 'Today' : dateLabel(k)}</h1></div><div id="score">${ring(sc.pct, 64, `${Math.round(sc.pct * 100)}%`)}</div></header>${dateNav()}`;
  if (isT) {
    const c = coach();
    h += `<div class="card coach"><div class="eyebrow">Coach</div><p>${esc(c.t)}</p>${c.a ? '<button class="btn small" data-a="gotoY">Log yesterday</button>' : ''}</div>`;
    h += alerts();
  }
  h += prayerCard(k);
  h += `<h3 class="sec">Today's targets</h3><div class="card" id="chk">${checklist(k)}</div>`;
  h += logSection(k);
  return h;
}
function alerts() {
  const p = P(), t = today(), out = [];
  const ls = levelStatus();
  if (ls.can) out.push(`<div class="card alert ok"><b>Level ${p.level + 1} unlocked: ${LEVELS[p.level].n}.</b><p>${Math.round(ls.adh * 100)}% adherence over 7 days. ${LEVELS[p.level].d}</p><button class="btn" data-a="levelup">Level up</button></div>`);
  const lw = weights().slice(-1)[0];
  if (!lw || diffDays(lw.d, t) >= 7) out.push(`<div class="card alert"><b>Weekly weigh-in due.</b><p>Morning, after the toilet, before food.</p><div class="row"><input class="num wide" type="number" inputmode="decimal" step="0.1" id="wIn" placeholder="${r1(latestWeight())}"><span class="unit">kg</span><button class="btn small" data-a="saveWeight">Save</button></div></div>`);
  const lc = p.checks.slice(-1)[0];
  if (!lc || diffDays(lc.d, t) >= 14) out.push(`<div class="card alert"><b>2-week mood check-in.</b><p>4 quick questions. Takes 30 seconds.</p><button class="btn small" data-a="open" data-v="check">Start</button></div>`);
  if (diffDays(p.lastReview || p.startDate, t) >= 7) out.push(`<div class="card alert"><b>Your weekly review is ready.</b><button class="btn small" data-a="open" data-v="review">Open review</button></div>`);
  if (p.fastActive) out.push(`<div class="card alert"><b>Fasting: <span data-live="fast">${fastElapsed()}</span></b><p>Target ${fastTarget()} h.</p><button class="btn small" data-a="open" data-v="fast">Open timer</button></div>`);
  out.push(`<div class="quick"><button class="btn ghost" data-a="open" data-v="urge">Urge timer</button><button class="btn ghost" data-a="open" data-v="fast">Fasting timer</button></div>`);
  return out.join('');
}
function prayerCard(k) {
  const pt = prayerTimes(k), d = D(k), isT = k === today();
  let next = '';
  if (isT) { const n = nextPrayer(); next = `<div class="eyebrow pnext">Next: ${PRAYERS[n.i]} at ${hm(n.at)} · in <span data-live="prayer">${countdown(n.at - new Date())}</span></div>`; }
  const cells = PRAYERS.map((n, i) => { const v = d.prayers[i]; return `<button class="pray ${v === 1 ? 'on' : v === 2 ? 'late' : ''}" data-a="pray" data-v="${i}"><span>${n}</span><b>${hm(pt.list[i])}</b><i>${v === 1 ? '✓ On time' : v === 2 ? '◐ Late' : 'Tap'}</i></button>`; }).join('');
  return `<h3 class="sec">Salah · ${esc(P().city)}</h3><div class="card">${next}<div class="prays">${cells}</div><div class="sub">Tap once for on time, twice for late. Sunrise ${hm(pt.sunrise)}.</div></div>`;
}
function checklist(k) {
  const sc = dayScore(k);
  return sc.items.map(i => `<div class="row"><span class="dot ${i.done === true ? 'ok' : i.done === false ? 'no' : ''}">${i.done === true ? '✓' : i.done === false ? '✕' : '·'}</span><div class="grow">${esc(i.label)}</div><span class="sub">${esc(i.det)}</span></div>`).join('') +
    `<div class="row"><div class="sub grow">Level ${P().level}: ${LEVELS[P().level - 1].d}</div></div>`;
}
function logSection(k) {
  const d = D(k), t = totals(d), w = P().weights.find(x => x.d === k);
  return card(`<div class="row"><div class="grow"><div>Steps</div><div class="sub">From the Health app, or paste</div></div><input class="num" type="number" inputmode="numeric" data-f="steps" value="${d.steps ?? ''}" placeholder="0"><button class="btn small ghost" data-a="paste">Paste</button></div>` +
      toggle(k, 'workout', 'Workout done', `${PHASES[phaseIdx()].name}`), 'Move') +
    card(`<button class="row link" data-a="tab" data-v="food"><div class="grow"><div>Calories</div><div class="sub">${fmt(t.kcal)} of ${fmt(kcalTarget())} kcal · ${fmt(t.p)} g protein</div></div>${icon('chev', 'muted')}</button>` +
      stepper(k, 'water', 'Water', 'Glasses, 250 ml') + stepper(k, 'veg', 'Veg / fruit', 'Servings') +
      stepper(k, 'sugary', 'Sugary drinks', 'Soft drink, juice, sweet karak') + stepper(k, 'sweets', 'Sweets') + stepper(k, 'fastfood', 'Fast food / fried snacks') +
      toggle(k, 'cooked', 'Home-cooked meal'), 'Food & drink') +
    card(numIn(k, 'sleep', 'Sleep last night', 'h', '0.5') +
      `<div class="row"><div class="grow">Phone out of bedroom</div><div class="seg"><button class="${d.phoneOut === true ? 'on' : ''}" data-a="set" data-f="phoneOut" data-v="true">Yes</button><button class="${d.phoneOut === false ? 'on' : ''}" data-a="set" data-f="phoneOut" data-v="false">No</button></div></div>` +
      numIn(k, 'screen', 'Screen time', 'h', '0.5', 'Settings → Screen Time'), 'Sleep & screens') +
    card(scale(k, 'mood', 'Mood (1 = very low, 10 = great)') + scale(k, 'stress', 'Stress (1 = calm, 10 = extreme)') + toggle(k, 'reading', 'Read 10 pages') +
      `<div class="row col"><div>Note</div><textarea data-f="note" rows="2" placeholder="What helped, what got in the way?">${esc(d.note)}</textarea></div>`, 'Mind') +
    card(`<div class="row"><div class="grow"><div>Weight</div><div class="sub">Weekly is enough</div></div><input class="num" type="number" inputmode="decimal" step="0.1" data-w="1" value="${w ? w.kg : ''}" placeholder="${r1(latestWeight())}"><span class="unit">kg</span></div>`, 'Body');
}

/* ---------- views: Food ---------- */
function vFood() {
  const k = S.date, d = D(k), t = totals(d), tgt = kcalTarget(), left = tgt - t.kcal;
  let h = `<header class="big"><div><div class="eyebrow">Calorie counter</div><h1>Food</h1></div></header>${dateNav()}`;
  h += `<div class="card kcal">${ring(t.kcal / tgt, 96, fmt(t.kcal), left < 0 ? 'var(--bad)' : 'var(--accent)')}<div class="grow"><div class="big2">${left >= 0 ? `${fmt(left)} kcal left` : `${fmt(-left)} kcal over`}</div><div class="sub">Target ${fmt(tgt)} kcal · deficit for about 0.5 kg a week</div><div class="bar"><i style="width:${clamp(t.p / proteinTarget(), 0, 1) * 100}%"></i></div><div class="sub">Protein ${fmt(t.p)} / ${proteinTarget()} g</div></div></div>`;
  MEALS.forEach(m => {
    const items = d.foods.map((f, i) => ({ f, i })).filter(x => x.f.m === m);
    const mk = items.reduce((a, x) => a + x.f.kcal * x.f.q, 0);
    h += `<h3 class="sec">${m}<span>${mk ? fmt(mk) + ' kcal' : ''}</span></h3><div class="card">` +
      items.map(({ f, i }) => `<div class="row"><div class="grow"><div>${esc(f.n)}</div><div class="sub">${f.q} × ${esc(f.s)}</div></div><span class="sub">${fmt(f.kcal * f.q)}</span><button class="x" data-a="delfood" data-v="${i}" aria-label="Remove">✕</button></div>`).join('') +
      `<button class="row link add" data-a="addfood" data-v="${m}">＋ Add to ${m.toLowerCase()}</button></div>`;
  });
  h += `<p class="sub pad">Foods marked as sugary drinks, sweets or fast food also update your counters on the Today tab. Values are typical portions; restaurant food is often larger.</p>`;
  return h;
}
function allFoods() {
  const custom = P().customFoods.map(f => [f.n, f.s, f.kcal, f.p, f.f || '', true]);
  return custom.concat(FOODS);
}
function foodResults() {
  const q = S.q.trim().toLowerCase(), all = allFoods();
  let list;
  if (!q) list = P().recent.map(n => all.find(f => f[0] === n)).filter(Boolean);
  else { const words = q.split(/\s+/); list = all.filter(f => words.every(w => f[0].toLowerCase().includes(w))).slice(0, 40); }
  const tag = { s: 'sugary', w: 'sweet', f: 'fast food' };
  if (!list.length) return `<p class="sub pad">${q ? 'No match. Use Quick add below, and tick "Save" to keep it.' : 'Search the list of Indian, Gulf and everyday foods.'}</p>`;
  return (q ? '' : '<div class="eyebrow pad">Recent</div>') + list.map(f => `<button class="row link" data-a="pick" data-v="${esc(f[0])}"><div class="grow"><div>${esc(f[0])}${f[5] ? ' <span class="tag">mine</span>' : ''}${f[4] ? ` <span class="tag">${tag[f[4]]}</span>` : ''}</div><div class="sub">${esc(f[1])} · ${f[3]} g protein</div></div><span class="sub">${f[2]} kcal</span></button>`).join('');
}
function pickPanel() {
  if (!S.pick) return '';
  const f = S.pick;
  return `<div class="card pick"><div class="row"><div class="grow"><b>${esc(f[0])}</b><div class="sub">${esc(f[1])} · ${f[2]} kcal each</div></div></div><div class="row"><div class="stepper"><button data-a="pq" data-v="-0.5">−</button><b>${S.pickQ}</b><button data-a="pq" data-v="0.5">+</button></div><div class="grow sub" style="text-align:right">${fmt(f[2] * S.pickQ)} kcal · ${fmt(f[3] * S.pickQ)} g protein</div></div><button class="btn full" data-a="addpick">Add to ${S.meal.toLowerCase()}</button></div>`;
}
function vAddFood() {
  return sheetHead(`Add to ${S.meal.toLowerCase()}`) + `<div id="fpick">${pickPanel()}</div>
  <div class="search"><input id="fq" type="search" placeholder="Search foods (e.g. biryani, roti, karak)" value="${esc(S.q)}" autocomplete="off"></div>
  <div class="card" id="fres">${foodResults()}</div>
  <h3 class="sec">Quick add</h3><div class="card">
   <div class="row"><input id="qaN" type="text" class="txt grow" placeholder="Name (optional)"></div>
   <div class="row"><div class="grow">Calories</div><input id="qaK" class="num" type="number" inputmode="numeric" placeholder="0"><span class="unit">kcal</span></div>
   <div class="row"><div class="grow">Protein</div><input id="qaP" class="num" type="number" inputmode="numeric" placeholder="0"><span class="unit">g</span></div>
   <div class="row"><div class="grow">Type</div><select id="qaF"><option value="">Normal</option><option value="s">Sugary drink</option><option value="w">Sweet</option><option value="f">Fast food</option></select></div>
   <div class="row"><label class="grow"><input type="checkbox" id="qaS"> Save to my foods</label></div>
   <button class="btn full" data-a="quickadd">Add</button></div>`;
}
const FLAGF = { s: 'sugary', w: 'sweets', f: 'fastfood' };
function addFood(f, q) {
  const k = S.date, d = M(k), c = f[4] ? Math.max(1, Math.round(q)) : 0;
  d.foods.push({ n: f[0], s: f[1], kcal: f[2], p: f[3], q, m: S.meal, f: f[4] || '', c });
  if (f[4]) d[FLAGF[f[4]]] += c;
  const p = P(); p.recent = [f[0], ...p.recent.filter(n => n !== f[0])].slice(0, 15);
  save();
}

/* ---------- views: Train ---------- */
function vTrain() {
  const p = P(), ph = PHASES[phaseIdx()], done = workoutsDone();
  const wk = lastNDays(7).filter(k => D(k).workout).length;
  const mins = Math.round((WARMUP.concat(COOLDOWN).reduce((a, x) => a + x[1], 0) + ph.rounds * ph.ex.length * (ph.work + ph.rest) + (ph.rounds - 1) * 60) / 60);
  let h = `<header class="big"><div><div class="eyebrow">Home workouts · no equipment</div><h1>Train</h1></div></header>`;
  h += `<div class="card"><div class="row"><div class="grow"><div class="big2">${ph.name}</div><div class="sub">${ph.rounds} rounds · ${ph.work}s work / ${ph.rest}s rest · about ${mins} min</div></div></div>
   <div class="row"><div class="grow sub">Last 7 days: ${wk} / 3 workouts · ${done} total · next phase after ${(phaseIdx() + 1) * 6 - done > 0 && phaseIdx() < PHASES.length - 1 ? `${(phaseIdx() + 1) * 6 - done} more` : 'top phase reached'}</div></div>
   <button class="btn full big" data-a="wkstart">Start workout</button></div>`;
  h += `<h3 class="sec">Today's circuit</h3><div class="card">` + ph.ex.map((id, i) => `<div class="row"><span class="num-badge">${i + 1}</span><div class="grow"><div>${EXERCISES[id][0]}</div><div class="sub">${EXERCISES[id][1]}</div></div></div>`).join('') + `</div>`;
  h += `<h3 class="sec">Workout days</h3><div class="card"><div class="days">${DAYNAMES.map((n, i) => `<button class="${p.workoutDays.includes(i) ? 'on' : ''}" data-a="wday" data-v="${i}">${n}</button>`).join('')}</div><div class="sub">Pick 3 days with a rest day between. You can train on any day; extra sessions count.</div></div>`;
  h += `<h3 class="sec">Rules</h3><div class="card"><p class="pad">Warm-up and cool-down are built in. Move with control; mild breathlessness is the goal. Stop if you feel chest pain, dizziness or sharp joint pain. The phase steps up every 6 workouts. On site-visit days, take stairs and walk during calls: it all counts.</p></div>`;
  return h;
}
function buildWorkout() {
  const ph = PHASES[phaseIdx()], seq = [];
  WARMUP.forEach(([id, s]) => seq.push({ id, s, t: 'Warm-up' }));
  for (let r = 1; r <= ph.rounds; r++) {
    ph.ex.forEach((id, i) => {
      seq.push({ id, s: ph.work, t: `Round ${r} of ${ph.rounds}` });
      if (i < ph.ex.length - 1) seq.push({ id: 'rest', s: ph.rest, t: 'Rest' });
    });
    if (r < ph.rounds) seq.push({ id: 'rest', s: 60, t: 'Round break' });
  }
  COOLDOWN.forEach(([id, s]) => seq.push({ id, s, t: 'Cool-down' }));
  return seq;
}
function vWorkout() {
  const w = S.wk, cur = w.seq[w.i];
  const next = w.seq.slice(w.i + 1).find(x => x.id !== 'rest');
  const isRest = cur.id === 'rest';
  return `<div class="timer ${isRest ? 'rest' : ''}"><div class="trow"><button class="btn ghost small" data-a="wkquit">End</button><span class="sub">${w.i + 1} / ${w.seq.length}</span><button class="btn ghost small" data-a="wksound">${P().sound ? 'Sound on' : 'Sound off'}</button></div>
   <div class="eyebrow">${esc(cur.t)}</div><h1>${EXERCISES[cur.id][0]}</h1><p class="how">${EXERCISES[cur.id][1]}</p>
   <div class="clock" data-live="wk">${w.left}</div>
   <div class="sub">${next ? `Next: ${EXERCISES[next.id][0]}` : 'Last one'}</div>
   <div class="bar"><i style="width:${(w.i / w.seq.length) * 100}%"></i></div>
   <div class="tctl"><button class="btn ghost" data-a="wkprev">Back</button><button class="btn big" data-a="wkpause">${w.running ? 'Pause' : 'Resume'}</button><button class="btn ghost" data-a="wknext">Skip</button></div></div>`;
}

/* ---------- views: Progress ---------- */
function vProgress() {
  const p = P(), cur = latestWeight(), lost = p.startWeight - cur, ws = weights();
  let h = `<header class="big"><div><div class="eyebrow">The numbers</div><h1>Progress</h1></div></header>`;
  const toGoal = cur - p.goalWeight;
  h += `<div class="card"><div class="stats"><div><b>${r1(cur)}</b><span>kg now</span></div><div><b class="${lost > 0 ? 'good' : ''}">${lost >= 0 ? '−' : '+'}${r1(Math.abs(lost))}</b><span>kg since start</span></div><div><b>${r1(Math.max(0, toGoal))}</b><span>kg to goal</span></div><div><b>${r1(bmi())}</b><span>BMI</span></div></div>
   ${lineChart([{ vals: ws.map(w => w.kg), color: 'var(--accent)' }], ws.map(w => parseKey(w.d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })))}
   <div class="row"><input class="num wide" type="number" inputmode="decimal" step="0.1" id="wIn" placeholder="Today's weight"><span class="unit">kg</span><button class="btn small" data-a="saveWeight">Log weight</button></div></div>`;
  const ms = [];
  if (p.liver) [5, 7, 10].forEach(pc => ms.push([`−${pc}% (${r1(p.startWeight * (1 - pc / 100))} kg)`, pc === 5 ? 'Liver fat starts to fall' : pc === 7 ? 'Liver inflammation can reverse' : 'Liver scarring can improve', p.startWeight * (1 - pc / 100)]));
  ms.push([`Goal: ${r1(p.goalWeight)} kg`, 'Your target', p.goalWeight]);
  h += card(ms.map(([a, b, w]) => `<div class="row"><span class="dot ${cur <= w ? 'ok' : ''}">${cur <= w ? '✓' : '·'}</span><div class="grow"><div>${a}</div><div class="sub">${b}</div></div><span class="sub">${cur <= w ? 'Reached' : `${r1(cur - w)} kg to go`}</span></div>`).join(''), 'Milestones');
  const days14 = lastNDays(14);
  h += card(barChart(days14.map(k => D(k).steps), days14.map(dayInitial), { target: stepTarget(today()) }), 'Steps · 14 days');
  h += card(barChart(days14.map(k => totals(D(k)).kcal || null), days14.map(dayInitial), { target: kcalTarget() + 1, color: 'var(--ok)', hitColor: 'var(--bad)', fmtV: () => fmt(kcalTarget()) }), 'Calories · 14 days (red = over target)');
  h += card(lineChart([{ vals: days14.map(k => D(k).mood), color: 'var(--ok)' }, { vals: days14.map(k => D(k).stress), color: 'var(--bad)' }], days14.map(dayInitial), { min: 1, max: 10 }) + '<div class="legend"><span class="lg ok">Mood</span><span class="lg bad">Stress</span></div>', 'Mood & stress · 14 days');
  h += card(streakRows(), 'Streaks');
  h += card(habitBars(), 'Adherence · last 7 days');
  h += `<div class="quick"><button class="btn" data-a="open" data-v="review">Weekly review</button><button class="btn ghost" data-a="open" data-v="report">Doctor report</button></div>`;
  return h;
}
function streak(test) {
  let n = 0, k = today();
  if (!test(k)) k = addDays(k, -1);
  while (k >= P().startDate && test(k)) { n++; k = addDays(k, -1); }
  return n;
}
function urgeStreak() {
  const slips = P().urges.filter(u => !u.ok).map(u => u.t);
  const from = slips.length ? new Date(Math.max(...slips)) : parseKey(P().startDate);
  return Math.floor((Date.now() - from) / 864e5);
}
function streakRows() {
  const rows = [
    ['All 5 prayers', streak(k => D(k).prayers.every(x => x > 0))],
    ['Step target', streak(k => (D(k).steps || 0) >= stepTarget(k))],
    ['Food logged', streak(k => D(k).foods.length > 0)],
    ['No sugary drinks', streak(k => touched(k) && D(k).sugary === 0)],
    [P().habitName, urgeStreak()],
  ];
  return rows.map(([n, v]) => `<div class="row"><div class="grow">${esc(n)}</div><b>${v}</b><span class="sub">&nbsp;day${v === 1 ? '' : 's'}</span></div>`).join('');
}
function habitBars() {
  const ks = lastNDays(7);
  return HABITS.filter(h => h.lvl <= P().level).map(h => {
    const app = ks.filter(k => k >= P().startDate && (!h.applies || h.applies(k)));
    const done = app.filter(k => h.ev(D(k), k) === true).length, pc = app.length ? done / app.length : 0;
    return `<div class="row col"><div class="hb"><span>${esc(h.label(today()))}</span><span class="sub">${done}/${app.length}</span></div><div class="bar"><i style="width:${pc * 100}%;background:${pc >= 0.7 ? 'var(--ok)' : pc >= 0.4 ? 'var(--warn)' : 'var(--bad)'}"></i></div></div>`;
  }).join('');
}

/* ---------- weekly review ---------- */
function weekStats(end) {
  const ks = [...Array(7)].map((_, i) => addDays(end, i - 6));
  const days = ks.map(k => P().days[k]).filter(Boolean);
  const avg = f => { const v = days.map(f).filter(x => x != null && !isNaN(x)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const sum = f => days.reduce((a, d) => a + (f(d) || 0), 0);
  const w1 = weightAtOrBefore(end), w0 = weightAtOrBefore(addDays(end, -7));
  return {
    ks, logged: days.length,
    steps: avg(d => d.steps), kcal: avg(d => d.foods.length ? totals(d).kcal : null), water: avg(d => d.water),
    sugary: sum(d => d.sugary), junk: sum(d => d.sweets + d.fastfood), sleep: avg(d => d.sleep), screen: avg(d => d.screen),
    workouts: days.filter(d => d.workout).length, prayers: sum(d => d.prayers.filter(x => x > 0).length), ontime: sum(d => d.prayers.filter(x => x === 1).length),
    mood: avg(d => d.mood), stress: avg(d => d.stress), wchange: (w1 != null && w0 != null) ? w1 - w0 : null,
  };
}
function vReview() {
  const end = today(), a = weekStats(end), b = weekStats(addDays(end, -7));
  const ks = a.ks.filter(k => k >= P().startDate);
  const hs = HABITS.filter(h => h.lvl <= P().level).map(h => {
    const app = ks.filter(k => !h.applies || h.applies(k));
    const done = app.filter(k => h.ev(D(k), k) === true).length;
    return { h, pc: app.length ? done / app.length : 0, done, n: app.length };
  }).filter(x => x.n);
  const best = hs.slice().sort((x, y) => y.pc - x.pc)[0], worst = hs.slice().sort((x, y) => x.pc - y.pc)[0];
  const arrow = (x, y, goodUp) => x == null || y == null || Math.abs(x - y) < 0.05 ? '' : `<span class="${(x > y) === goodUp ? 'good' : 'bad'}">${x > y ? '▲' : '▼'}</span>`;
  const row = (n, x, y, f, goodUp) => `<tr><td>${n}</td><td><b>${x == null ? '–' : f(x)}</b> ${arrow(x, y, goodUp)}</td><td class="sub">${y == null ? '–' : f(y)}</td></tr>`;
  let verdict;
  if (a.logged < 4) verdict = `You logged ${a.logged} of 7 days. You can't manage what you don't measure. One fix: log every night when the reminder goes off. Nothing else matters until that's done.`;
  else if (worst && worst.pc >= 0.85) verdict = `Strong week. Lowest habit is still ${Math.round(worst.pc * 100)}%. Keep the standard and don't add anything new until you level up.`;
  else verdict = `Best: <b>${esc(best.h.label(end))}</b> (${Math.round(best.pc * 100)}%). Weakest: <b>${esc(worst.h.label(end))}</b> (${Math.round(worst.pc * 100)}%).<br><br><b>Next week's one fix:</b> ${esc(worst.h.fix)}`;
  const ls = levelStatus();
  return sheetHead('Weekly review') + `<div class="card coach"><div class="eyebrow">Verdict · last 7 days</div><p>${verdict}</p></div>
   <div class="card"><table class="tbl"><tr><th></th><th>This week</th><th>Last week</th></tr>
   ${row('Days logged', a.logged, b.logged, v => `${v}/7`, true)}
   ${row('Weight change', a.wchange, b.wchange, v => `${v > 0 ? '+' : ''}${r1(v)} kg`, false)}
   ${row('Avg steps', a.steps, b.steps, fmt, true)}
   ${row('Avg calories', a.kcal, b.kcal, fmt, false)}
   ${row('Workouts', a.workouts, b.workouts, v => v, true)}
   ${row('Sugary drinks', a.sugary, b.sugary, v => v, false)}
   ${row('Sweets + fast food', a.junk, b.junk, v => v, false)}
   ${row('Avg water', a.water, b.water, v => `${r1(v)} gl`, true)}
   ${row('Prayers prayed', a.prayers, b.prayers, v => `${v}/35`, true)}
   ${row('On time', a.ontime, b.ontime, v => `${v}/35`, true)}
   ${row('Avg sleep', a.sleep, b.sleep, v => `${r1(v)} h`, true)}
   ${row('Avg screen time', a.screen, b.screen, v => `${r1(v)} h`, false)}
   ${row('Avg mood', a.mood, b.mood, v => r1(v), true)}
   ${row('Avg stress', a.stress, b.stress, v => r1(v), false)}
   </table></div>
   <div class="card"><p class="pad">Level ${P().level} for ${ls.days} days · adherence ${Math.round(ls.adh * 100)}%. ${P().level >= LEVELS.length ? 'Top level.' : ls.can ? 'Level up is available on Today.' : 'Next level unlocks after 14 days at this level with 70% or more adherence.'}</p></div>`;
}

/* ---------- fasting & urges ---------- */
function fastElapsed() { const f = P().fastActive; if (!f) return ''; const m = Math.floor((Date.now() - f.start) / 6e4); return `${Math.floor(m / 60)} h ${pad(m % 60)} m`; }
function vFast() {
  const p = P(), f = p.fastActive;
  let h = sheetHead('Fasting timer');
  if (p.ramadan) h += `<div class="card alert"><b>Ramadan mode is on.</b><p>The fasting habit is paused. Use this timer if you like; no target is enforced.</p></div>`;
  if (f) {
    const hrs = (Date.now() - f.start) / 36e5, tgt = fastTarget();
    h += `<div class="card center">${ring(hrs / tgt, 180, '', hrs >= tgt ? 'var(--ok)' : 'var(--accent)')}<div class="clock small" data-live="fast">${fastElapsed()}</div><div class="sub">Target ${tgt} h · reached at ${hm(new Date(f.start + tgt * 36e5))}</div><p class="pad">Water, black coffee and plain tea are fine.</p><button class="btn full" data-a="fastend">End fast (I'm eating now)</button><button class="btn full ghost" data-a="fastcancel">Cancel this fast</button></div>`;
  } else {
    const now = new Date();
    h += `<div class="card"><p class="pad">Start the timer at your last bite, ideally right after Isha. Your target at level ${p.level} is <b>${fastTarget()} hours</b>.</p><div class="row"><div class="grow">Last meal at</div><input type="time" id="fastAt" value="${pad(now.getHours())}:${pad(now.getMinutes())}"></div><button class="btn full" data-a="faststart">Start fast</button></div>`;
  }
  const hist = p.fasts.slice(-7).reverse();
  if (hist.length) h += card(hist.map(x => { const hrs = (x.end - x.start) / 36e5; return `<div class="row"><div class="grow">${dateLabel(key(new Date(x.end)))}</div><b class="${hrs >= fastTarget() ? 'good' : ''}">${r1(hrs)} h</b></div>`; }).join(''), 'Recent fasts');
  return h;
}
function vUrge() {
  const p = P(), u = S.urge;
  let h = sheetHead('Urge timer');
  if (!u) {
    const last7 = p.urges.filter(x => x.t > Date.now() - 7 * 864e5);
    h += `<div class="card center"><div class="big2">${urgeStreak()} days</div><div class="sub">${esc(p.habitName)} streak</div><p class="pad">Urges peak and pass within minutes. Start the timer, follow the prompts, and don't decide anything until it ends.</p><button class="btn full big" data-a="urgestart">Start 10-minute timer</button></div>
     <div class="card"><div class="row"><div class="grow">Urges beaten this week</div><b>${last7.filter(x => x.ok).length}</b></div><div class="row"><div class="grow">Slips this week</div><b>${last7.filter(x => !x.ok).length}</b></div><button class="row link" data-a="urgeslip"><div class="grow sub">Log a slip without the timer</div></button></div>
     <div class="card"><p class="pad"><b>Remove triggers:</b> phone charges outside the bedroom; Screen Time app limits; grayscale (Settings → Accessibility → Display & Text Size → Colour Filters); Settings → Screen Time → Content & Privacy Restrictions → Limit Adult Websites.</p></div>`;
  } else {
    const left = Math.max(0, Math.ceil((u.end - Date.now()) / 1000)), tip = URGE_TIPS[Math.floor((600 - left) / 60) % URGE_TIPS.length];
    h += `<div class="card center"><div class="clock" data-live="urge">${Math.floor(left / 60)}:${pad(left % 60)}</div><div class="card coach"><p id="urgeTip">${esc(tip)}</p></div><div class="sub">A new prompt every minute.</div>
      <button class="btn full" data-a="urgeok">The urge passed. I won.</button><button class="btn full ghost" data-a="urgeslip">I slipped</button></div>`;
  }
  return h;
}

/* ---------- mood check ---------- */
function vCheck() {
  const last = P().checks.slice(-1)[0];
  let h = sheetHead('Mood check-in') + `<p class="pad sub">Over the last 2 weeks, how often have you been bothered by the following? (These are the standard PHQ-2 and GAD-2 screening questions.)</p>`;
  MOOD_QS.forEach((q, i) => {
    h += `<div class="card"><div class="pad"><b>${q}</b></div><div class="opts">${MOOD_OPTS.map((o, j) => `<button class="${S.chk[i] === j ? 'on' : ''}" data-a="chk" data-v="${i},${j}">${o}</button>`).join('')}</div></div>`;
  });
  h += `<button class="btn full" data-a="chksave" ${S.chk.includes(null) ? 'disabled' : ''}>Save</button>`;
  if (last) h += checkResult(last);
  return h;
}
function checkResult(c) {
  const phq = c.a[0] + c.a[1], gad = c.a[2] + c.a[3], flag = phq >= 3 || gad >= 3;
  return `<h3 class="sec">Last result · ${dateLabel(c.d)}</h3><div class="card ${flag ? 'alert' : ''}"><div class="row"><div class="grow">Low mood score (PHQ-2)</div><b>${phq} / 6</b></div><div class="row"><div class="grow">Anxiety score (GAD-2)</div><b>${gad} / 6</b></div>
   <p class="pad">${flag ? 'A score of 3 or more means it is worth talking to a doctor. This is a screening tool, not a diagnosis. Low mood and anxiety are common and very treatable, and getting help is a strength. <b>Qatar National Mental Health Helpline: <a href="tel:16000">16000</a></b>. In an emergency call <a href="tel:999">999</a>.' : 'Below the screening threshold. Keep moving, sleeping and praying. Check in again in 2 weeks.'}</p></div>`;
}

/* ---------- More & sub-sheets ---------- */
function vMore() {
  const p = P();
  return `<header class="big"><div><div class="eyebrow">${esc(p.name)}</div><h1>More</h1></div></header>
   ${card(linkRow('open', 'Weekly review', 'Last 7 days, one fix', 'review') + linkRow('open', 'Fasting timer', p.fastActive ? `Running: ${fastElapsed()}` : `Target ${fastTarget()} h`, 'fast') + linkRow('open', 'Urge timer', `${urgeStreak()}-day streak`, 'urge') + linkRow('open', 'Mood check-in', 'Every 2 weeks', 'check'))}
   ${card(linkRow('open', 'The evidence', 'Why each habit is in the app', 'learn') + linkRow('open', 'Doctor report', 'Print or save as PDF', 'report'))}
   ${card(linkRow('open', 'Profiles', `${Object.keys(db.profiles).length} on this phone`, 'profiles') + linkRow('open', 'Settings', 'Targets, prayer location, level', 'settings') + linkRow('open', 'iPhone setup', 'Home Screen, evening reminder, steps', 'setup') + linkRow('open', 'Backup & restore', 'Save your data to Files', 'backup'))}
   ${card(linkRow('open', 'Get help now', 'Helplines in Qatar', 'help') + linkRow('open', 'About', 'Not medical advice', 'about'))}`;
}
function vLearn() {
  return sheetHead('The evidence') + LEARN.map(l => `<details class="card learn"><summary>${esc(l.t)}</summary><p>${l.b}</p><p class="sub">Source: ${esc(l.s)}</p></details>`).join('');
}
function vSettings() {
  const p = P();
  const f = (label, field, type = 'number', step = 'any') => `<div class="row"><div class="grow">${label}</div><input class="num wide" type="${type}" ${type === 'number' ? 'inputmode="decimal"' : ''} step="${step}" data-p="${field}" value="${esc(p[field])}"></div>`;
  const chk = (label, field, sub = '') => `<div class="row"><div class="grow"><div>${label}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div><button class="tog ${p[field] ? 'on' : ''}" data-a="ptog" data-v="${field}"><i></i></button></div>`;
  return sheetHead('Settings') +
    card(f('Name', 'name', 'text') + `<div class="row"><div class="grow">Sex</div><select data-p="sex"><option value="male" ${p.sex === 'male' ? 'selected' : ''}>Male</option><option value="female" ${p.sex === 'female' ? 'selected' : ''}>Female</option></select></div>` +
      f('Age', 'age') + f('Height (cm)', 'heightCm') + f('Start weight (kg)', 'startWeight') + f('Goal weight (kg)', 'goalWeight') + chk('Fatty liver', 'liver', 'Shows liver milestones'), 'Profile') +
    card(f('Starting daily steps', 'baseSteps') + f('Starting screen time (h)', 'baseScreen') +
      `<div class="row"><div class="grow"><div>Level</div><div class="sub">Levels normally unlock on their own</div></div><select data-p="level">${LEVELS.map((l, i) => `<option value="${i + 1}" ${p.level === i + 1 ? 'selected' : ''}>${i + 1} · ${l.n}</option>`).join('')}</select></div>` +
      f('Habit to break (label)', 'habitName', 'text') + chk('Ramadan mode', 'ramadan', 'Pauses the fasting-window habit') + chk('Workout sounds', 'sound') +
      `<div class="row"><div class="sub grow">Today: ${fmt(stepTarget(today()))} steps · ${fmt(kcalTarget())} kcal · ${proteinTarget()} g protein · screen ≤ ${screenTarget(today())} h</div></div>`, 'Targets') +
    card(f('City', 'city', 'text') + f('Latitude', 'lat') + f('Longitude', 'lng') +
      `<div class="row"><div class="grow">Asr method</div><select data-p="asr"><option value="1" ${p.asr == 1 ? 'selected' : ''}>Standard (Shafi'i, Maliki, Hanbali)</option><option value="2" ${p.asr == 2 ? 'selected' : ''}>Hanafi</option></select></div>` +
      `<button class="row link" data-a="geo"><div class="grow">Use my current location</div></button><div class="row"><div class="sub grow">Method: Fajr 18°, Isha 90 minutes after Maghrib (as used in Qatar). Compare with your local mosque and adjust if needed.</div></div>`, 'Prayer times');
}
function vProfiles() {
  return sheetHead('Profiles') + card(Object.values(db.profiles).map(p => `<div class="row"><div class="grow"><div>${esc(p.name)}</div><div class="sub">Since ${dateLabel(p.startDate)} · level ${p.level}</div></div>${p.id === db.activeId ? '<span class="tag">active</span>' : `<button class="btn small ghost" data-a="switch" data-v="${p.id}">Switch</button>`}</div>`).join('')) +
    `<button class="btn full" data-a="open" data-v="onboard">Add family member</button><button class="btn full ghost danger" data-a="delprofile">Delete ${esc(P().name)}'s profile</button>`;
}
function vSetup() {
  return sheetHead('iPhone setup') + `
  ${card('<ol class="steps"><li>Open the app\'s link in <b>Safari</b>.</li><li>Tap the <b>Share</b> button, then <b>Add to Home Screen</b>.</li><li>Open Steadfast from the Home Screen icon from now on. It works offline.</li></ol><p class="pad sub">Your data lives inside the Home Screen app. Opening the link in Safari shows a separate, empty copy.</p>', '1 · Install')}
  ${card('<p class="pad">Web apps can\'t schedule their own reminders, so use the free Shortcuts app. This also copies your steps from Apple Health.</p><ol class="steps"><li>Open <b>Shortcuts</b> → <b>Shortcuts</b> tab → <b>+</b>. Name it <b>Steadfast check-in</b>.</li><li>Add <b>Find Health Samples</b>: type <b>Steps</b>, start date <b>is today</b>.</li><li>Add <b>Calculate Statistics</b>: <b>Sum</b> of Health Samples.</li><li>Add <b>Copy to Clipboard</b> (the sum).</li><li>Add <b>Show Notification</b>: "Time to log. Steps copied: [Statistics]".</li><li>Go to <b>Automation</b> → <b>+</b> → <b>Time of Day</b> → 9:00 PM, Daily → <b>Run Immediately</b> → choose <b>Steadfast check-in</b>.</li></ol><p class="pad">When the notification arrives, open Steadfast and tap <b>Paste</b> next to Steps.</p>', '2 · Evening reminder + steps')}
  ${card('<p class="pad">Settings → Screen Time shows your daily total. Log it in the evening. Set <b>App Limits</b> for social apps to make the screen-time target easier.</p>', '3 · Screen time')}`;
}
function vBackup() {
  return sheetHead('Backup & restore') + card(`<p class="pad">Everything is stored only on this phone. iPhone can delete website data in rare cases (for example if storage runs very low), so save a backup every week or two, to Files or iCloud Drive.</p><button class="btn full" data-a="export">Save backup file</button>`) +
    card(`<p class="pad">Restoring replaces all data on this phone with the backup.</p><label class="btn full ghost">Restore from file<input type="file" id="importFile" accept="application/json,.json" hidden></label>`);
}
function vHelp() {
  return sheetHead('Get help now') + `<div class="card alert"><p class="pad"><b>If you are thinking about harming yourself, or are in danger, call <a href="tel:999">999</a> now.</b></p></div>` +
    card(`<a class="row link" href="tel:16000"><div class="grow"><div>National Mental Health Helpline (Qatar)</div><div class="sub">16000 · free, confidential</div></div></a><a class="row link" href="tel:999"><div class="grow"><div>Emergency</div><div class="sub">999</div></div></a>`) +
    card(`<p class="pad">Book a doctor's visit if you notice: low mood or worry on most days for 2+ weeks; loud snoring, pauses in breathing or daytime sleepiness (possible sleep apnea); chest pain, fainting or severe breathlessness during exercise.</p>`, 'See a doctor about');
}
function vAbout() {
  return sheetHead('About') + card(`<p class="pad"><b>Steadfast</b> is a personal habit tracker built on public health guidance from the WHO, NHS, NICE, CDC, US Physical Activity Guidelines, UK Chief Medical Officers, AASLD and EASL. Sources are listed under <b>The evidence</b>.</p><p class="pad"><b>It is not medical advice</b> and does not diagnose or treat anything. Talk to your doctor before big changes to diet or exercise, especially with a liver condition.</p><p class="pad sub">Your data never leaves this phone. There are no accounts, no tracking and no ads.</p>`);
}
function vReport() {
  const p = P(), ks = lastNDays(30).filter(k => k >= p.startDate), days = ks.map(k => p.days[k]).filter(Boolean);
  const avg = f => { const v = days.map(f).filter(x => x != null && !isNaN(x)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const lc = p.checks.slice(-1)[0];
  return sheetHead('Doctor report') + `<div class="card report"><h2>Health summary · ${esc(p.name)}</h2><p class="sub">Generated ${dateLabel(today())} · tracking since ${dateLabel(p.startDate)} · self-reported data</p>
   <table class="tbl"><tr><td>Age / sex / height</td><td>${p.age} / ${p.sex} / ${p.heightCm} cm</td></tr>
   <tr><td>Weight: start → now</td><td>${r1(p.startWeight)} → ${r1(latestWeight())} kg (${r1(latestWeight() - p.startWeight)} kg, ${r1((latestWeight() - p.startWeight) / p.startWeight * 100)}%)</td></tr>
   <tr><td>BMI now</td><td>${r1(bmi())}</td></tr>
   <tr><td colspan="2"><b>Last 30 days (${days.length} days logged)</b></td></tr>
   <tr><td>Average steps</td><td>${fmt(avg(d => d.steps))}</td></tr>
   <tr><td>Average calories (logged days)</td><td>${fmt(avg(d => d.foods.length ? totals(d).kcal : null))} kcal (target ${fmt(kcalTarget())})</td></tr>
   <tr><td>Workouts</td><td>${days.filter(d => d.workout).length}</td></tr>
   <tr><td>Sugary drinks per day</td><td>${avg(d => d.sugary) == null ? '–' : r1(avg(d => d.sugary))}</td></tr>
   <tr><td>Average sleep</td><td>${avg(d => d.sleep) == null ? '–' : r1(avg(d => d.sleep)) + ' h'}</td></tr>
   <tr><td>Average screen time</td><td>${avg(d => d.screen) == null ? '–' : r1(avg(d => d.screen)) + ' h'}</td></tr>
   <tr><td>Average mood / stress (1–10)</td><td>${avg(d => d.mood) == null ? '–' : r1(avg(d => d.mood))} / ${avg(d => d.stress) == null ? '–' : r1(avg(d => d.stress))}</td></tr>
   ${lc ? `<tr><td>Latest PHQ-2 / GAD-2 (${dateLabel(lc.d)})</td><td>${lc.a[0] + lc.a[1]} / ${lc.a[2] + lc.a[3]}</td></tr>` : ''}
   ${p.liver ? '<tr><td>Known conditions</td><td>Fatty liver (self-reported)</td></tr>' : ''}
   </table>
   <h3>Weight log</h3><table class="tbl">${weights().slice(-12).map(w => `<tr><td>${dateLabel(w.d)}</td><td>${r1(w.kg)} kg</td></tr>`).join('')}</table></div>
   <button class="btn full noprint" data-a="print">Print / Save as PDF</button><p class="sub pad noprint">On iPhone: in the print screen, pinch out on the preview, then Share → Save to Files.</p>`;
}
function vOnboard(first) {
  return (first ? `<header class="big"><div><div class="eyebrow">Welcome</div><h1>Steadfast</h1></div></header><div class="card coach"><p>Small daily actions, tracked honestly, guided by public health research. Everything stays on this phone.</p></div>` : sheetHead('New profile', 'open" data-v="profiles')) +
    card(`<div class="row"><div class="grow">Name</div><input class="num wide" id="ob_name" type="text" placeholder="Name"></div>
     <div class="row"><div class="grow">Sex</div><select id="ob_sex"><option value="male">Male</option><option value="female">Female</option></select></div>
     <div class="row"><div class="grow">Age</div><input class="num wide" id="ob_age" type="number" inputmode="numeric" placeholder="years"></div>
     <div class="row"><div class="grow">Height</div><input class="num wide" id="ob_height" type="number" inputmode="numeric" placeholder="cm"></div>
     <div class="row"><div class="grow">Weight now</div><input class="num wide" id="ob_weight" type="number" inputmode="decimal" step="0.1" placeholder="kg"></div>
     <div class="row"><div class="grow">Goal weight</div><input class="num wide" id="ob_goal" type="number" inputmode="decimal" step="0.1" placeholder="kg"></div>`, 'About you') +
    card(`<div class="row"><div class="grow"><div>Average daily steps</div><div class="sub">Health app → Steps → W</div></div><input class="num wide" id="ob_steps" type="number" inputmode="numeric" placeholder="e.g. 5000"></div>
     <div class="row"><div class="grow"><div>Daily screen time</div><div class="sub">Settings → Screen Time</div></div><input class="num wide" id="ob_screen" type="number" inputmode="decimal" step="0.5" placeholder="hours"></div>
     <div class="row"><label class="grow"><input type="checkbox" id="ob_liver"> I have fatty liver</label></div>`, 'Starting point') +
    `<button class="btn full big" data-a="create">Start</button><p class="sub pad">Not medical advice. Check with your doctor before major changes to diet or exercise.</p>`;
}

/* ---------- render ---------- */
const VIEWS = { today: vToday, food: vFood, train: vTrain, progress: vProgress, more: vMore };
const SHEETS = { addfood: vAddFood, workout: vWorkout, review: vReview, fast: vFast, urge: vUrge, check: vCheck, learn: vLearn, settings: vSettings, profiles: vProfiles, setup: vSetup, backup: vBackup, help: vHelp, about: vAbout, report: vReport, onboard: () => vOnboard(false) };
function render() {
  const main = $('#main'), nav = $('#tabbar');
  if (!P()) { main.innerHTML = vOnboard(true); nav.hidden = true; return; }
  const full = S.sheet === 'workout';
  nav.hidden = full;
  main.innerHTML = S.sheet ? SHEETS[S.sheet]() : VIEWS[S.tab]();
  nav.innerHTML = [['today', 'Today'], ['food', 'Food'], ['train', 'Train'], ['progress', 'Progress'], ['more', 'More']].map(([t, l]) => `<button class="${S.tab === t && !S.sheet ? 'on' : ''}" data-a="tab" data-v="${t}">${icon(t)}<span>${l}</span></button>`).join('');
}
// Re-render only parts that depend on logged values (keeps keyboard focus on iPhone).
function refresh() {
  if (S.sheet || S.tab !== 'today') return;
  const sc = dayScore(S.date);
  const s = $('#score'); if (s) s.innerHTML = ring(sc.pct, 64, `${Math.round(sc.pct * 100)}%`);
  const c = $('#chk'); if (c) c.innerHTML = checklist(S.date);
}
function go(fn) { fn(); save(); render(); }
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), 2200); }
function setWeight(k, kg) {
  const p = P(); p.weights = p.weights.filter(w => w.d !== k);
  if (kg > 20 && kg < 400) p.weights.push({ d: k, kg: r1(kg) });
}

/* ---------- audio / wake lock ---------- */
let actx = null, wakeLock = null;
function beep(freq = 880, ms = 160) {
  if (!P().sound) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime;
    o.frequency.value = freq; o.connect(g); g.connect(actx.destination);
    g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + ms / 1000); o.start(t); o.stop(t + ms / 1000);
  } catch (e) { /* audio unavailable */ }
}
function say(text) { if (!P().sound || !window.speechSynthesis) return; try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.rate = 1.05; speechSynthesis.speak(u); } catch (e) { /* ignore */ } }
async function lockScreen(on) {
  try { if (on && 'wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen'); else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; } } catch (e) { /* not supported */ }
}

/* ---------- workout control ---------- */
function wkGo(i) {
  const w = S.wk;
  if (i >= w.seq.length) { wkFinish(); return; }
  w.i = Math.max(0, i); w.left = w.seq[w.i].s; w.end = Date.now() + w.left * 1000;
  const cur = w.seq[w.i];
  beep(cur.id === 'rest' ? 520 : 880, 250);
  const nx = w.seq.slice(w.i + 1).find(x => x.id !== 'rest');
  say(cur.id === 'rest' ? `Rest. Next: ${nx ? EXERCISES[nx.id][0] : 'cool-down'}` : EXERCISES[cur.id][0]);
  render();
}
function wkFinish() {
  M(today()).workout = true; save();
  S.wk = null; S.sheet = null; S.tab = 'train'; lockScreen(false);
  beep(660, 200); setTimeout(() => beep(990, 400), 220); say('Workout complete. Well done.');
  render(); toast('Workout logged. Discipline beats motivation.');
}
function tick() {
  const w = S.wk;
  if (w && w.running) {
    const left = Math.ceil((w.end - Date.now()) / 1000);
    if (left <= 0) { wkGo(w.i + 1); return; }
    if (left !== w.left) { w.left = left; if (left <= 3) beep(660, 100); const el = $('[data-live="wk"]'); if (el) el.textContent = left; }
  }
  if (S.urge) {
    const left = Math.max(0, Math.ceil((S.urge.end - Date.now()) / 1000));
    const el = $('[data-live="urge"]'); if (el) el.textContent = `${Math.floor(left / 60)}:${pad(left % 60)}`;
    const tp = $('#urgeTip'); if (tp) tp.textContent = URGE_TIPS[Math.floor((600 - left) / 60) % URGE_TIPS.length];
    if (left === 0 && !S.urge.done) { S.urge.done = true; beep(880, 400); toast('10 minutes. The wave has passed. Log it.'); }
  }
  if (P() && P().fastActive) document.querySelectorAll('[data-live="fast"]').forEach(el => { el.textContent = fastElapsed(); });
  const pr = $('[data-live="prayer"]'); if (pr && P()) pr.textContent = countdown(nextPrayer().at - new Date());
}

/* ---------- actions ---------- */
const A = {
  tab: el => { S.tab = el.dataset.v; S.sheet = null; if (S.tab !== 'today' && S.tab !== 'food') S.date = today(); render(); window.scrollTo(0, 0); },
  open: el => { S.sheet = el.dataset.v; if (S.sheet === 'review') { P().lastReview = today(); save(); } if (S.sheet === 'check') S.chk = [null, null, null, null]; render(); window.scrollTo(0, 0); },
  close: () => { S.sheet = null; S.pick = null; S.q = ''; render(); },
  day: el => { const n = addDays(S.date, +el.dataset.v); if (n <= today()) { S.date = n; render(); } },
  gotoY: () => { S.date = addDays(today(), -1); S.tab = 'today'; render(); window.scrollTo(0, 0); },
  inc: el => go(() => { const d = M(S.date), f = el.dataset.f; d[f] = Math.max(0, (d[f] || 0) + +el.dataset.v); }),
  tog: el => go(() => { const d = M(S.date); d[el.dataset.f] = !d[el.dataset.f]; }),
  set: el => go(() => { const d = M(S.date), f = el.dataset.f, v = JSON.parse(el.dataset.v); d[f] = d[f] === v ? null : v; }),
  pray: el => go(() => { const d = M(S.date), i = +el.dataset.v; d.prayers[i] = (d.prayers[i] + 1) % 3; }),
  paste: async () => {
    try {
      const t = await navigator.clipboard.readText(), n = Math.round(parseFloat(String(t).replace(/,/g, '').match(/\d+(\.\d+)?/)?.[0]));
      if (!isNaN(n)) { go(() => { M(S.date).steps = n; }); toast(`Steps set to ${fmt(n)}`); } else toast('No number on the clipboard.');
    } catch (e) { toast('Paste not allowed. Type the number instead.'); }
  },
  saveWeight: () => { const v = parseFloat($('#wIn').value); if (!(v > 20 && v < 400)) { toast('Enter a weight in kg'); return; } go(() => setWeight(today(), v)); toast('Weight saved'); },
  levelup: () => go(() => { const p = P(); p.level = Math.min(LEVELS.length, p.level + 1); p.levelSince = today(); toast(`Level ${p.level}: ${LEVELS[p.level - 1].n}`); }),
  addfood: el => { S.meal = el.dataset.v; S.sheet = 'addfood'; S.q = ''; S.pick = null; render(); window.scrollTo(0, 0); setTimeout(() => $('#fq') && $('#fq').focus(), 50); },
  pick: el => { S.pick = allFoods().find(f => f[0] === el.dataset.v); S.pickQ = 1; $('#fpick').innerHTML = pickPanel(); window.scrollTo({ top: 0, behavior: 'smooth' }); },
  pq: el => { S.pickQ = clamp(S.pickQ + +el.dataset.v, 0.5, 10); $('#fpick').innerHTML = pickPanel(); },
  addpick: () => { addFood(S.pick, S.pickQ); toast(`Added ${S.pick[0]}`); S.pick = null; S.sheet = null; S.tab = 'food'; render(); },
  quickadd: () => {
    const kcal = +$('#qaK').value, p = +$('#qaP').value || 0, n = $('#qaN').value.trim() || 'Quick add', fl = $('#qaF').value;
    if (!(kcal > 0)) { toast('Enter calories'); return; }
    const f = [n, '1 serving', kcal, p, fl];
    if ($('#qaS').checked && $('#qaN').value.trim()) { const pr = P(); pr.customFoods = pr.customFoods.filter(x => x.n !== n); pr.customFoods.push({ n, s: '1 serving', kcal, p, f: fl }); }
    addFood(f, 1); toast(`Added ${n}`); S.sheet = null; S.tab = 'food'; render();
  },
  delfood: el => go(() => { const d = M(S.date), f = d.foods[+el.dataset.v]; if (f && f.f) d[FLAGF[f.f]] = Math.max(0, d[FLAGF[f.f]] - (f.c || 0)); d.foods.splice(+el.dataset.v, 1); }),
  wday: el => go(() => { const p = P(), i = +el.dataset.v; p.workoutDays = p.workoutDays.includes(i) ? p.workoutDays.filter(x => x !== i) : [...p.workoutDays, i].sort(); }),
  wkstart: () => { beep(440, 1); S.wk = { seq: buildWorkout(), i: 0, left: 0, end: 0, running: true }; S.sheet = 'workout'; lockScreen(true); wkGo(0); },
  wkpause: () => { const w = S.wk; if (w.running) { w.running = false; w.left = Math.max(1, Math.ceil((w.end - Date.now()) / 1000)); } else { w.running = true; w.end = Date.now() + w.left * 1000; } render(); },
  wknext: () => wkGo(S.wk.i + 1),
  wkprev: () => wkGo(S.wk.i - 1),
  wksound: () => go(() => { P().sound = !P().sound; }),
  wkquit: () => { if (confirm('End the workout early? It won\'t be logged. (You can still switch "Workout done" on yourself on the Today tab.)')) { S.wk = null; S.sheet = null; lockScreen(false); render(); } },
  faststart: () => go(() => {
    const [h, m] = ($('#fastAt').value || '').split(':').map(Number), d = new Date();
    if (!isNaN(h)) { d.setHours(h, m, 0, 0); if (d > new Date()) d.setDate(d.getDate() - 1); }
    P().fastActive = { start: d.getTime() };
  }),
  fastend: () => go(() => { const p = P(); p.fasts.push({ start: p.fastActive.start, end: Date.now() }); p.fasts = p.fasts.slice(-120); p.fastActive = null; toast('Fast logged'); }),
  fastcancel: () => { if (confirm('Cancel this fast without logging it?')) go(() => { P().fastActive = null; }); },
  urgestart: () => { beep(440, 1); S.urge = { end: Date.now() + 600e3 }; lockScreen(true); render(); },
  urgeok: () => { P().urges.push({ t: Date.now(), ok: true }); S.urge = null; lockScreen(false); save(); render(); toast('Logged. That is how discipline is built.'); },
  urgeslip: () => { if (!confirm('Log a slip? Your streak resets. The data stays honest.')) return; P().urges.push({ t: Date.now(), ok: false }); S.urge = null; lockScreen(false); save(); render(); toast('Logged. Streak resets now. Start again right now.'); },
  chk: el => { const [i, j] = el.dataset.v.split(',').map(Number); S.chk[i] = j; render(); },
  chksave: () => { if (S.chk.includes(null)) return; go(() => { P().checks.push({ d: today(), a: S.chk.slice() }); S.chk = [null, null, null, null]; }); window.scrollTo(0, document.body.scrollHeight); },
  ptog: el => go(() => { const p = P(); p[el.dataset.v] = !p[el.dataset.v]; }),
  geo: () => {
    if (!navigator.geolocation) { toast('Location not available'); return; }
    navigator.geolocation.getCurrentPosition(pos => go(() => { const p = P(); p.lat = r1(pos.coords.latitude * 1000) / 1000; p.lng = r1(pos.coords.longitude * 1000) / 1000; p.city = 'My location'; toast('Location updated'); }), () => toast('Location permission denied'));
  },
  switch: el => { db.activeId = el.dataset.v; S.sheet = null; S.tab = 'today'; S.date = today(); save(); render(); },
  delprofile: () => {
    const p = P();
    if (!confirm(`Permanently delete ${p.name}'s profile and all its data? This cannot be undone.`)) return;
    delete db.profiles[p.id]; db.activeId = Object.keys(db.profiles)[0] || null; S.sheet = null; S.tab = 'today'; save(); render();
  },
  create: () => {
    const v = id => $('#ob_' + id).value.trim();
    const f = { name: v('name'), sex: v('sex'), age: v('age'), height: v('height'), weight: v('weight'), goal: v('goal'), steps: v('steps'), screen: v('screen'), liver: $('#ob_liver').checked };
    if (!f.name || !(+f.age > 0) || !(+f.height > 0) || !(+f.weight > 0)) { toast('Fill in name, age, height and weight'); return; }
    const p = newProfile(f); db.profiles[p.id] = p; db.activeId = p.id; S.sheet = null; S.tab = 'today'; S.date = today(); save(); render(); window.scrollTo(0, 0);
  },
  export: async () => {
    const blob = new Blob([JSON.stringify(db, null, 1)], { type: 'application/json' }), name = `steadfast-backup-${today()}.json`;
    try {
      const file = new File([blob], name, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'Steadfast backup' }); return; }
    } catch (e) { if (e.name === 'AbortError') return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  },
  print: () => window.print(),
};

/* ---------- events ---------- */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-a]');
  if (!el || el.disabled) return;
  const fn = A[el.dataset.a]; if (fn) { e.preventDefault(); fn(el, e); }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.f) {
    const d = M(S.date), f = t.dataset.f;
    d[f] = f === 'note' ? t.value : (t.value === '' ? null : Math.max(0, +t.value));
    save(); refresh();
  } else if (t.dataset.w) {
    const v = parseFloat(t.value); setWeight(S.date, v); save();
  } else if (t.dataset.p) {
    const p = P(), f = t.dataset.p, num = ['age', 'heightCm', 'startWeight', 'goalWeight', 'baseSteps', 'baseScreen', 'lat', 'lng', 'asr', 'level'];
    if (num.includes(f)) { const v = parseFloat(t.value); if (isNaN(v)) return; p[f] = v; if (f === 'level') p.levelSince = today(); } else p[f] = t.value;
    save(); render();
  } else if (t.id === 'importFile' && t.files[0]) {
    const r = new FileReader();
    r.onload = () => {
      try {
        const x = JSON.parse(r.result);
        if (!x.profiles || !x.activeId) throw new Error('bad');
        if (!confirm('Replace all data on this phone with this backup?')) return;
        db = x; save(); S.sheet = null; S.tab = 'today'; render(); toast('Backup restored');
      } catch (err) { toast('That file is not a Steadfast backup'); }
    };
    r.readAsText(t.files[0]);
  }
});
document.addEventListener('input', e => {
  if (e.target.id === 'fq') { S.q = e.target.value; $('#fres').innerHTML = foodResults(); }
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    if (S.date !== today() && !S.sheet && S.tab === 'today') S.date = today();
    if (S.wk || S.urge) lockScreen(true);
    if (!S.wk) render();
  }
});

setInterval(tick, 300);
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
render();
