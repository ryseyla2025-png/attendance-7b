/* =====================================================================
 *  វត្តមានថ្នាក់ទី ៧B — PWA (GitHub Pages) + Google Apps Script API
 *  វិទ្យាល័យ ហ៊ុន សែន កំពង់លាវ • ២០២៦-២០២៧
 *  - ប្រើបានពេលគ្មានអ៊ីនធឺណិត៖ វត្តមានត្រូវរក្សាទុកក្នុងទូរសព្ទ ហើយបញ្ជូនដោយស្វ័យប្រវត្តិ
 * ===================================================================== */
'use strict';

const API_URL = (window.APP_CONFIG && window.APP_CONFIG.API_URL) || '';
const API_READY = /^https:\/\/script\.google(usercontent)?\.com\/.+\/exec/.test(API_URL) || /^https?:\/\/(localhost|127\.0\.0\.1)/.test(API_URL);

/* ============ Utils ============ */
const KD = '០១២៣៤៥៦៧៨៩';
const kh = n => String(n).replace(/\d/g, d => KD[d]);
const $ = id => document.getElementById(id);
const p2 = n => String(n).padStart(2, '0');
const DAY = ['អាទិត្យ', 'ចន្ទ', 'អង្គារ', 'ពុធ', 'ព្រហស្បតិ៍', 'សុក្រ', 'សៅរ៍'];
const MON = ['មករា', 'កុម្ភៈ', 'មីនា', 'មេសា', 'ឧសភា', 'មិថុនា', 'កក្កដា', 'សីហា', 'កញ្ញា', 'តុលា', 'វិច្ឆិកា', 'ធ្នូ'];
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const toMin = s => { const [a, b] = String(s).split(':').map(Number); return a * 60 + (b || 0); };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
const store = {
  get(k, def) { try { const v = localStorage.getItem('a7b_' + k); return v == null ? def : JSON.parse(v); } catch (e) { return def; } },
  set(k, v) { try { localStorage.setItem('a7b_' + k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem('a7b_' + k); } catch (e) {} }
};

/* ============ State ============ */
const S = {
  token: store.get('tok', null),
  user: store.get('user', null),
  boot: store.get('boot', null),      // students, timetable, holidays, info
  done: store.get('done', {}),        // key -> {A,P,L,note,marks,recorder,pending}
  queue: store.get('queue', []),      // វត្តមានរង់ចាំបញ្ជូន
  errors: store.get('errors', []),    // វត្តមានបញ្ជូនមិនបាន
  offset: store.get('offset', 0),     // ម៉ោងម៉ាស៊ីនមេ - ម៉ោងទូរសព្ទ
  ctx: null, marks: {}, onlyAbs: false, pin: '', flushing: false, reloadPending: false
};
function save() {
  store.set('done', S.done); store.set('queue', S.queue); store.set('errors', S.errors);
  store.set('boot', S.boot); store.set('user', S.user); store.set('offset', S.offset);
}
const students = () => (S.boot && S.boot.students) || [];

/* ============ Time (ម៉ោងកម្ពុជា UTC+7) ============ */
const nowMs = () => Date.now() + (S.offset || 0);
function khNow() {
  const d = new Date(nowMs() + 7 * 3600e3);
  const h = d.getUTCHours(), m = d.getUTCMinutes();
  return { date: d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate()), dow: d.getUTCDay() || 7, min: h * 60 + m, hm: p2(h) + ':' + p2(m), d };
}
function dateKh(ds) { const [y, m, d] = ds.split('-').map(Number); const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); return 'ថ្ងៃ' + DAY[w] + ' ទី' + kh(d) + ' ខែ' + MON[m - 1] + ' ឆ្នាំ' + kh(y); }
function tick() {
  const n = khNow();
  $('clk').textContent = kh(n.hm);
  $('clkDate').textContent = DAY[n.d.getUTCDay()] + ' ' + kh(n.d.getUTCDate()) + ' ' + MON[n.d.getUTCMonth()];
}

/* ============ Network / API ============ */
async function api(fn, ...args) {
  if (!API_READY) throw new Error('មិនទាន់កំណត់ API_URL ក្នុងឯកសារ config.js');
  let res, j;
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 45000);
    res = await fetch(API_URL, {
      method: 'POST', redirect: 'follow', signal: ctl.signal,
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ fn, args })
    });
    clearTimeout(t);
    j = await res.json();
  } catch (e) {
    const n = new Error('NET'); n.net = true; throw n;
  }
  if (!j || !j.ok) throw new Error((j && j.error) || 'កំហុសមិនស្គាល់');
  return j.data;
}
let loadingN = 0;
function busy(on) { loadingN = Math.max(0, loadingN + (on ? 1 : -1)); $('loading').classList.toggle('hidden', loadingN <= 0); }
async function run(fn, ...args) {
  busy(true);
  try { return await api(fn, ...args); }
  catch (e) { handleErr(e); throw e; }
  finally { busy(false); }
}
function isExpired(e) { return e && String(e.message).indexOf('SESSION_EXPIRED') >= 0; }
function handleErr(e) {
  if (e && e.net) { toast('📴 គ្មានអ៊ីនធឺណិត ឬម៉ាស៊ីនមេមិនឆ្លើយតប', 4000); return; }
  if (isExpired(e)) { sessionExpired(); return; }
  toast('⚠️ ' + String((e && e.message) || e).replace(/^Error:\s*/, ''), 5000);
}
function sessionExpired() {
  S.token = null; store.del('tok');
  showLogin();
  toast('🔑 សូមបញ្ចូល PIN ម្ដងទៀត' + (S.queue.length ? ' (វត្តមានរង់ចាំ ' + kh(S.queue.length) + ' ម៉ោង នៅតែរក្សាទុក)' : ''), 5000);
}

/* ============ UI helpers ============ */
let toastT;
function toast(msg, ms) { const t = $('toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hidden'), ms || 3000); }
function show(id) {
  ['vLogin', 'vHome', 'vMark', 'vAdmin'].forEach(v => $(v).classList.toggle('hidden', v !== id));
  $('markBar').classList.toggle('hidden', id !== 'vMark');
  window.scrollTo(0, 0);
}
const visible = id => !$(id).classList.contains('hidden');
function closeModal() { $('modal').innerHTML = ''; }
function modal(html) { $('modal').innerHTML = `<div class="modal" onclick="if(event.target===this)closeModal()"><div class="sheet">${html}</div></div>`; }

function renderStatus() {
  const on = navigator.onLine;
  const net = $('net');
  net.classList.toggle('off', !on);
  net.querySelector('span').textContent = on ? 'អនឡាញ' : 'គ្មានអ៊ីនធឺណិត';
  const q = S.queue.length;
  $('pend').classList.toggle('hidden', !q);
  $('pend').textContent = '⏳ ' + kh(q);
  $('adminOffline').classList.toggle('hidden', on);
}

/* ============ Login ============ */
function buildPad() {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', '✓'];
  $('pad').innerHTML = keys.map(k => `<button data-k="${k}" ${k === '✓' ? 'style="background:var(--primary);color:#fff"' : ''}>${k === '⌫' || k === '✓' ? k : kh(k)}</button>`).join('');
  $('pad').onclick = e => { const b = e.target.closest('button'); if (b) pinKey(b.dataset.k); };
  document.addEventListener('keydown', e => {
    if (!visible('vLogin')) return;
    if (/^\d$/.test(e.key)) pinKey(e.key); else if (e.key === 'Backspace') pinKey('⌫'); else if (e.key === 'Enter') pinKey('✓');
  });
  drawDots();
}
function drawDots() { const n = Math.max(4, S.pin.length); $('pinDots').innerHTML = Array.from({ length: n }, (_, i) => `<i class="${i < S.pin.length ? 'on' : ''}"></i>`).join(''); }
function pinKey(k) {
  $('pinErr').textContent = '';
  if (k === '⌫') S.pin = S.pin.slice(0, -1);
  else if (k === '✓') { if (S.pin.length >= 4) doLogin(); else $('pinErr').textContent = 'PIN យ៉ាងតិច ៤ ខ្ទង់'; }
  else if (S.pin.length < 8) S.pin += k;
  drawDots();
}
async function doLogin() {
  const pin = S.pin; S.pin = ''; drawDots();
  if (!navigator.onLine) { $('pinErr').textContent = 'ត្រូវការអ៊ីនធឺណិតសម្រាប់ចូលប្រព័ន្ធ'; return; }
  busy(true);
  try {
    const r = await api('login', pin);
    S.token = r.token; S.user = r.user; store.set('tok', r.token); save();
    await refreshHome(true);
    afterLogin();
  } catch (e) {
    $('pinErr').textContent = e.net ? 'គ្មានអ៊ីនធឺណិត ឬម៉ាស៊ីនមេមិនឆ្លើយតប' : String(e.message).replace(/^Error:\s*/, '');
  } finally { busy(false); }
}
function showLogin() { $('whoBar').classList.add('hidden'); show('vLogin'); }
function doLogout() {
  if (S.queue.length && !confirm('មានវត្តមាន ' + S.queue.length + ' ម៉ោង មិនទាន់បញ្ជូន។ បើចាកចេញ វត្តមាននេះនៅតែរក្សាទុក ហើយនឹងបញ្ជូនពេលចូលម្ដងទៀត។ បន្តចាកចេញ?')) return;
  S.token = null; store.del('tok');
  showLogin();
}
function afterLogin() {
  $('whoBar').classList.remove('hidden');
  const u = S.user || {};
  $('whoName').textContent = (u.role === 'admin' ? '👨‍🏫 ' : '🧑‍🎓 ') + (u.title || '') + ' • ' + (u.name || '');
  renderStatus();
  if (u.role === 'admin') openAdmin(); else showHome();
  flushQueue();
}

/* ============ Data sync ============ */
async function refreshHome(throwOnErr) {
  if (!S.token || !navigator.onLine) return null;
  let h;
  try { h = await api('getHome', S.token); }
  catch (e) {
    if (isExpired(e)) { sessionExpired(); return null; }
    if (throwOnErr) throw e;
    return null;
  }
  const t0 = Date.now();
  S.offset = h.serverTime ? h.serverTime - t0 : 0;
  S.user = h.user;
  S.boot = { info: h.info, students: h.students, timetable: h.timetable, holidays: h.holidays, graceMin: h.graceMin || 5 };
  // បញ្ចូលស្ថានភាពម៉ោងដែលម៉ាស៊ីនមេបានទទួល
  (h.periods || []).forEach(p => {
    const loc = S.done[p.key];
    if (loc && loc.pending) return;
    if (p.submitted) {
      S.done[p.key] = {
        A: p.submitted.A, P: p.submitted.P, L: p.submitted.L, note: p.submitted.note, recorder: p.submitted.recorder,
        marks: (h.current && h.current.key === p.key) ? (h.current.marks || {}) : (loc && loc.marks) || null, pending: false
      };
    } else if (loc) delete S.done[p.key];
  });
  pruneDone();
  save();
  if (visible('vHome')) renderHome();
  return h;
}
function pruneDone() {
  const keep = new Date(nowMs() - 3 * 86400e3).toISOString().slice(0, 10);
  Object.keys(S.done).forEach(k => { if (k.split('#')[0] < keep && !S.done[k].pending) delete S.done[k]; });
}

async function flushQueue() {
  renderStatus();
  if (S.flushing || !S.queue.length || !S.token || !navigator.onLine) return;
  S.flushing = true;
  let sent = 0;
  try {
    while (S.queue.length) {
      const it = S.queue[0];
      try {
        const r = await api('submitAttendance', S.token, it.payload);
        S.queue.shift();
        const d = S.done[it.key];
        if (d) d.pending = false;
        sent++;
        if (!r.telegram.sent && !r.telegram.skipped) S.errors.push({ id: uid(), key: it.key, label: it.label, warn: true, error: 'បានរក្សាទុក ប៉ុន្តែ Telegram៖ ' + r.telegram.error });
        save();
      } catch (e) {
        if (e.net) break;
        if (isExpired(e)) { sessionExpired(); break; }
        S.queue.shift();
        S.errors.push({ id: uid(), key: it.key, label: it.label, error: String(e.message) });
        if (S.done[it.key] && S.done[it.key].pending) delete S.done[it.key];
        save();
      }
    }
  } finally {
    S.flushing = false;
    renderStatus();
    if (visible('vHome')) renderHome();
    if (sent) toast('✅ បានបញ្ជូនវត្តមាន ' + kh(sent) + ' ម៉ោង • 📨 Telegram', 4000);
  }
}

/* ============ Monitor Home (គណនាពីទិន្នន័យក្នុងទូរសព្ទ) ============ */
function localHome() {
  const B = S.boot, n = khNow();
  const holiday = (B.holidays || []).find(h => h.date === n.date) || null;
  const periods = (B.timetable || []).filter(p => p.day === n.dow).sort((a, b) => a.period - b.period)
    .map(p => Object.assign({}, p, { key: n.date + '#' + p.period, submitted: S.done[n.date + '#' + p.period] || null }));
  const g = B.graceMin || 5;
  const current = holiday ? null : (periods.find(p => toMin(p.start) - g <= n.min && n.min < toMin(p.end)) || null);
  const next = periods.find(p => toMin(p.start) > n.min) || null;
  return { today: { date: n.date, label: dateKh(n.date), hm: n.hm }, holiday, periods, current, next };
}
function showHome() {
  if (!S.boot) {
    show('vHome');
    $('heroCard').innerHTML = `<div class="empty"><div class="ic">📶</div><h2>ត្រូវការអ៊ីនធឺណិតលើកដំបូង</h2><div class="muted">សូមភ្ជាប់អ៊ីនធឺណិត ដើម្បីទាញយកបញ្ជីឈ្មោះសិស្ស និងកាលវិភាគ</div></div>`;
    refreshHome().then(h => { if (h) renderHome(); });
    return;
  }
  renderHome(); show('vHome');
  refreshHome();
}
function renderHome() {
  if (!S.boot) return;
  const h = localHome(), c = h.current;
  S.home = h;
  $('todayLabel').textContent = '📅 ' + h.today.label;
  let html;
  if (h.holiday) {
    html = `<div class="empty"><div class="ic">🎉</div><h2>ថ្ងៃឈប់សម្រាក</h2><div class="muted">${esc(h.holiday.reason)}</div></div>`;
  } else if (c) {
    const sub = c.submitted;
    const badge = !sub ? `<span class="badge b-now">⏰ កំពុងរៀន • មិនទាន់ស្រង់</span>`
      : sub.pending ? `<span class="badge b-now">⏳ រង់ចាំបញ្ជូន • អវត្តមាន ${kh(sub.A + sub.P)} នាក់</span>`
        : `<span class="badge b-ok">✅ បានស្រង់ • អវត្តមាន ${kh(sub.A + sub.P)} នាក់</span>`;
    html = `<div class="hero">
        <div class="num"><small>${c.session}</small><b>${kh(c.sessionIndex)}</b><small>ម៉ោងទី</small></div>
        <div><div class="sub">${esc(c.subject)}</div>
        <div class="muted">${kh(c.start)} - ${kh(c.end)}${c.teacher ? ' • គ្រូ ' + esc(c.teacher) : ''}</div>${badge}</div>
      </div>
      <button class="btn block ${sub ? 'ghost' : 'gold'}" style="margin-top:14px;padding:14px;font-size:16px" onclick="startCurrent()">
        ${sub ? '✏️ កែតម្រូវវត្តមាន (មុនចប់ម៉ោង)' : '📝 ចាប់ផ្ដើមស្រង់វត្តមាន'}</button>`;
  } else {
    const nx = h.next;
    html = `<div class="empty"><div class="ic">☕</div><h2>ឥឡូវមិនមែនម៉ោងសិក្សា</h2>
      <div class="muted">${nx ? `ម៉ោងបន្ទាប់៖ <b>${esc(nx.subject)}</b> • ${kh(nx.start)} - ${kh(nx.end)}` : 'ថ្ងៃនេះគ្មានម៉ោងសិក្សាបន្ថែមទៀតទេ'}</div></div>`;
  }
  $('heroCard').innerHTML = html;
  $('timeline').innerHTML = timelineHtml(h.periods, h.today.hm, c);
  renderBanners();
}
function renderBanners() {
  let b = '';
  if (!navigator.onLine) b += `<div class="banner warn">📴 <div>គ្មានអ៊ីនធឺណិត — នៅតែអាចស្រង់វត្តមានបាន។ ទិន្នន័យនឹងបញ្ជូនដោយស្វ័យប្រវត្តិពេលមានអ៊ីនធឺណិតវិញ។</div></div>`;
  if (S.queue.length) b += `<div class="banner info" onclick="showQueue()">⏳ <div>វត្តមាន <b>${kh(S.queue.length)}</b> ម៉ោង កំពុងរង់ចាំបញ្ជូន</div></div>`;
  S.errors.forEach(e => {
    b += `<div class="banner ${e.warn ? 'warn' : 'err'}">${e.warn ? '⚠️' : '❌'} <div><b>${esc(e.label || e.key)}</b><br>${e.warn ? '' : 'បញ្ជូនមិនបាន៖ '}${esc(e.error)}</div>
      <button class="x" onclick="dismissErr('${e.id}')">✕</button></div>`;
  });
  $('banners').innerHTML = b;
}
function dismissErr(id) { S.errors = S.errors.filter(e => e.id !== id); save(); renderBanners(); }
function showQueue() {
  modal(`<h3>⏳ វត្តមានរង់ចាំបញ្ជូន</h3>
    ${S.queue.map(q => `<div class="qitem"><b>${esc(q.label)}</b><br><span class="muted">ស្រង់នៅ ${kh(new Date(q.payload.takenAt + 7 * 3600e3).toISOString().slice(11, 16))} • អវត្តមាន ${kh(Object.values(q.payload.marks).filter(v => v !== 'L').length)} នាក់</span></div>`).join('') || '<div class="muted">គ្មាន</div>'}
    <div class="muted" style="margin-top:10px">${navigator.onLine ? '' : '📴 កំពុងរង់ចាំអ៊ីនធឺណិត...'}</div>
    <div class="row" style="margin-top:14px"><button class="btn ghost" onclick="closeModal()">បិទ</button>
    <button class="btn" onclick="closeModal();flushQueue()">📨 បញ្ជូនឥឡូវ</button></div>`);
}
function timelineHtml(periods, hm, cur) {
  if (!periods.length) return '<div class="muted">ថ្ងៃនេះគ្មានម៉ោងសិក្សាទេ</div>';
  const now = toMin(hm);
  const block = (title, arr) => !arr.length ? '' : `<div class="tl-label">វេន${title}</div><div class="tl">` + arr.map(p => {
    let cls = '', st = 'រង់ចាំ';
    const s = p.submitted;
    if (s && s.pending) { cls = 'now'; st = '⏳ រង់ចាំបញ្ជូន'; }
    else if (s) { cls = 'done'; st = '✅ ' + (s.A + s.P ? 'អវត្តមាន ' + kh(s.A + s.P) : 'គ្រប់'); }
    else if (cur && cur.period === p.period) { cls = 'now'; st = '⏰ ឥឡូវ'; }
    else if (now >= toMin(p.end)) { cls = 'miss'; st = '⚠️ មិនបានស្រង់'; }
    return `<div class="it ${cls}">ម៉ោងទី${kh(p.sessionIndex)}<b>${esc(p.subject)}</b><span>${st}</span></div>`;
  }).join('') + '</div>';
  return block('ព្រឹក', periods.filter(p => p.period <= 4)) + block('រសៀល', periods.filter(p => p.period > 4));
}
function startCurrent() {
  const h = localHome(), c = h.current;
  if (!c) { renderHome(); toast('ម៉ោងនេះបានបិទហើយ'); return; }
  openMark({
    date: h.today.date, label: h.today.label, period: c.period, session: c.session, sessionIndex: c.sessionIndex,
    subject: c.subject, start: c.start, end: c.end, key: c.key, submitted: c.submitted, admin: false
  }, (c.submitted && c.submitted.marks) || {});
}

/* ============ Marking ============ */
function openMark(ctx, marks) {
  S.ctx = ctx; S.marks = Object.assign({}, marks); S.onlyAbs = false; $('q').value = '';
  $('note').value = (ctx.submitted && ctx.submitted.note) || '';
  $('mSes').textContent = ctx.session; $('mNum').textContent = kh(ctx.sessionIndex);
  $('mSub').textContent = ctx.subject;
  $('mWhen').textContent = ctx.label + ' • ' + kh(ctx.start) + ' - ' + kh(ctx.end);
  $('mBadge').innerHTML = ctx.submitted ? `<span class="badge b-ok">បានស្រង់${ctx.submitted.recorder ? 'ដោយ ' + esc(ctx.submitted.recorder) : ''} — កំពុងកែតម្រូវ</span>` : '';
  $('submitBtn').textContent = ctx.submitted ? '✏️ បញ្ជូនការកែតម្រូវ' : '📨 បញ្ជូនវត្តមាន';
  $('fBtn').classList.remove('gold');
  renderList(); show('vMark');
}
function closeMark() {
  if (S.reloadPending) { location.reload(); return; }
  if (S.ctx && S.ctx.admin) { show('vAdmin'); loadDay(); } else { renderHome(); show('vHome'); }
}
function toggleFilter() { S.onlyAbs = !S.onlyAbs; $('fBtn').classList.toggle('gold', S.onlyAbs); renderList(); }
function renderList() {
  const q = $('q').value.trim();
  const rows = students().filter(s => (!q || s.name.indexOf(q) >= 0 || String(s.no) === q || kh(s.no) === q || s.id.indexOf(q) >= 0) && (!S.onlyAbs || S.marks[s.id]));
  $('list').innerHTML = rows.map(s => {
    const st = S.marks[s.id] || '';
    const b = (v, t) => `<button data-s="${v}" class="${st === v ? 'on' : ''}">${t}</button>`;
    return `<div class="stu ${st ? 'st-' + st : ''}" data-id="${esc(s.id)}">
      <div class="no">${kh(s.no)}</div>
      <div class="nm"><div>${esc(s.name)}</div><small>${s.sex === 'ស' ? '👧 ស្រី' : '👦 ប្រុស'} • ${esc(s.id)}</small></div>
      <div class="seg">${b('', '✓')}${b('A', 'A')}${b('P', 'P')}${b('L', 'L')}</div></div>`;
  }).join('') || '<div class="card empty muted">រកមិនឃើញ</div>';
  updateStats();
}
function counts() { const c = { A: 0, P: 0, L: 0 }; Object.values(S.marks).forEach(v => c[v]++); c.ok = students().length - c.A - c.P; return c; }
function updateStats() { const c = counts(); $('cOk').textContent = kh(c.ok); $('cA').textContent = kh(c.A); $('cP').textContent = kh(c.P); $('cL').textContent = kh(c.L); }

function confirmSubmit() {
  const c = counts(), ctx = S.ctx;
  const names = st => students().filter(s => S.marks[s.id] === st);
  const blk = (st, title, color) => { const a = names(st); return a.length ? `<div style="margin-top:8px;color:${color};font-weight:700">${title} (${kh(a.length)})</div><ol class="sum-list">${a.map(s => `<li>${esc(s.name)}</li>`).join('')}</ol>` : ''; };
  const isToday = ctx.date === khNow().date;
  modal(`<h3>ពិនិត្យមុនបញ្ជូន</h3>
    <div class="muted">${esc(ctx.subject)} • ម៉ោងទី${kh(ctx.sessionIndex)} វេន${ctx.session} • ${kh(ctx.start)}-${kh(ctx.end)}</div>
    <div class="stats" style="margin-top:10px">
      <div class="s-ok"><b>${kh(c.ok)}</b>មក</div><div class="s-a"><b>${kh(c.A)}</b>ឥតច្បាប់</div>
      <div class="s-p"><b>${kh(c.P)}</b>មានច្បាប់</div><div class="s-l"><b>${kh(c.L)}</b>មកយឺត</div></div>
    ${(c.A + c.P + c.L) ? blk('A', '🔴 អវត្តមានឥតច្បាប់', 'var(--a)') + blk('P', '🟡 អវត្តមានមានច្បាប់', 'var(--p)') + blk('L', '🕒 មកយឺត', 'var(--l)') : '<div class="empty">🎉 សិស្សទាំងអស់មានវត្តមាន</div>'}
    ${ctx.admin ? `<label style="display:flex;gap:6px;align-items:center;margin-top:12px"><input type="checkbox" id="sendTg" ${isToday ? 'checked' : ''}> ផ្ញើសារទៅ Group អាណាព្យាបាល</label>`
      : `<div class="muted" style="margin-top:12px">${navigator.onLine ? '📨 សារនឹងផ្ញើទៅ Group អាណាព្យាបាលភ្លាមៗ' : '📴 គ្មានអ៊ីនធឺណិត៖ វត្តមាននឹងរក្សាទុកក្នុងទូរសព្ទ ហើយបញ្ជូនដោយស្វ័យប្រវត្តិពេលមានអ៊ីនធឺណិត'}</div>`}
    <div class="row" style="margin-top:14px"><button class="btn ghost" onclick="closeModal()">កែវិញ</button><button class="btn" onclick="doSubmit()">✅ យល់ព្រម បញ្ជូន</button></div>`);
}

async function doSubmit() {
  const ctx = S.ctx;
  closeModal();
  if (ctx.admin) {
    const payload = { date: ctx.date, period: ctx.period, marks: S.marks, note: $('note').value, clientId: uid(), sendTelegram: !!($('sendTg') && $('sendTg').checked) };
    let r; try { r = await run('submitAttendance', S.token, payload); } catch (e) { return; }
    let msg = r.isEdit ? '✅ បានកែតម្រូវរួចរាល់' : '✅ បានបញ្ជូនវត្តមានរួចរាល់';
    if (r.telegram.sent) msg += ' • 📨 Telegram'; else if (!r.telegram.skipped) msg += ' • ⚠️ Telegram៖ ' + r.telegram.error;
    toast(msg, 4500); closeMark(); return;
  }
  // ប្រធានថ្នាក់៖ ពិនិត្យម៉ោង (ពីទូរសព្ទ) រួចដាក់ក្នុងជួររង់ចាំ
  const n = khNow();
  if (n.date !== ctx.date || n.min >= toMin(ctx.end)) { toast('⏰ ម៉ោងនេះបានបិទហើយ (' + kh(ctx.end) + ')។ សូមទាក់ទងគ្រូបន្ទុកថ្នាក់។', 5000); return; }
  const c = counts();
  const key = ctx.key || (ctx.date + '#' + ctx.period);
  const item = {
    key, label: ctx.subject + ' • ម៉ោងទី' + kh(ctx.sessionIndex) + ' វេន' + ctx.session + ' • ' + dateKh(ctx.date),
    payload: { date: ctx.date, period: ctx.period, marks: Object.assign({}, S.marks), note: $('note').value, takenAt: nowMs(), clientId: uid() }
  };
  S.queue = S.queue.filter(q => q.key !== key);
  S.queue.push(item);
  S.done[key] = { A: c.A, P: c.P, L: c.L, note: item.payload.note, marks: item.payload.marks, recorder: S.user && S.user.name, pending: true };
  S.errors = S.errors.filter(e => e.key !== key);
  save();
  closeMark();
  if (!navigator.onLine) toast('📴 បានរក្សាទុកក្នុងទូរសព្ទ — នឹងបញ្ជូនពេលមានអ៊ីនធឺណិត', 4500);
  await flushQueue();
  if (S.queue.find(q => q.key === key) && navigator.onLine) toast('⏳ បានរក្សាទុក — កំពុងព្យាយាមបញ្ជូនម្ដងទៀត', 4500);
}

/* ============ Admin ============ */
function openAdmin() {
  show('vAdmin'); renderStatus();
  const n = khNow();
  if (!$('aDate').value) $('aDate').value = n.date;
  if (!$('rMonth').value) $('rMonth').value = n.date.slice(0, 7);
  if (!S.boot) refreshHome();
  tab('pTake');
}
function tab(id) {
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.t === id));
  document.querySelectorAll('.pane').forEach(p => p.classList.toggle('hidden', p.id !== id));
  if (id === 'pTake') loadDay();
  if (id === 'pSet') loadSettings();
}
async function loadDay() {
  const ds = $('aDate').value; if (!ds || !navigator.onLine) return;
  let r; try { r = await run('getDayPeriods', S.token, ds); } catch (e) { return; }
  $('aDayLabel').innerHTML = esc(r.label) + (r.holiday ? ` • <span class="badge b-miss">ថ្ងៃឈប់សម្រាក៖ ${esc(r.holiday.reason)}</span>` : '');
  $('aPeriods').innerHTML = r.periods.map(p => `<div class="pitem" onclick="adminOpen('${ds}',${p.period})">
      <div class="n">ម៉ោងទី${kh(p.sessionIndex)}<br><small class="muted">${p.session}</small></div>
      <div class="s"><b>${esc(p.subject)}</b><div class="muted">${kh(p.start)} - ${kh(p.end)}</div></div>
      ${p.submitted ? `<span class="badge b-ok">✅ A${kh(p.submitted.A)} P${kh(p.submitted.P)} L${kh(p.submitted.L)}</span>` : '<span class="badge b-wait">មិនទាន់ស្រង់</span>'}
    </div>`).join('') || '<div class="empty muted">ថ្ងៃនេះគ្មានម៉ោងសិក្សា (ថ្ងៃអាទិត្យ)</div>';
}
async function adminOpen(ds, period) {
  if (!S.boot) await refreshHome();
  let p; try { p = await run('getPeriodMarks', S.token, ds, period); } catch (e) { return; }
  openMark(Object.assign({}, p, { admin: true }), p.marks || {});
}

/* --- Report --- */
async function loadReport() {
  const ym = $('rMonth').value; if (!ym) return;
  let R; try { R = await run('getMonthReport', S.token, ym); } catch (e) { return; }
  $('rLinks').innerHTML = '';
  const head = `<tr><th>ល.រ</th><th>អត្តលេខ</th><th>គោត្តនាម និងនាម</th><th>ភេទ</th>${R.days.map(d => `<th>${d.d}</th>`).join('')}
    <th>វត្តមាន<br>(✓)</th><th>ច្បាប់<br>(P)</th><th>ឥតច្បាប់<br>(A)</th><th>អវត្តមាន<br>សរុប</th></tr>`;
  const body = R.students.map(s => `<tr><td>${s.no}</td><td>${esc(s.id)}</td><td class="nm">${esc(s.name)}</td><td>${s.sex}</td>
    ${s.cells.map(c => `<td class="d ${c.indexOf('A') >= 0 ? 'A' : c.indexOf('P') >= 0 ? 'P' : ''}">${c.split(' ').join('<br>')}</td>`).join('')}
    <td>${s.present}</td><td>${s.P}</td><td>${s.A}</td><td><b>${s.total}</b></td></tr>`).join('');
  $('rTable').className = '';
  $('rTable').innerHTML = `<table class="rep">${head}${body}</table>`;
  $('pHead').innerHTML = `<div class="ph"><div class="c" style="margin-top:38px">${esc(R.office)}<br>${esc(R.school)}</div>
    <div class="c">ព្រះរាជាណាចក្រកម្ពុជា<br>ជាតិ សាសនា ព្រះមហាក្សត្រ</div></div><div class="ptitle">${esc(R.title)}</div>`;
  $('pFoot').innerHTML = `<div class="pfoot"><div><b>បញ្ចប់បញ្ជីឈ្មោះត្រឹមលេខទី${kh(R.students.length)}</b><br><b>ស្រី ${kh(R.female)} នាក់</b></div>
    <div>${esc(R.place)}, ថ្ងៃទី............. ខែ ................ ឆ្នាំ.............</div></div>
    <div class="psign"><div>បានឃើញនិងឯកភាព<br>នាយក</div><div>អ្នកស្រង់វត្តមាន</div><div>ហត្ថលេខាគ្រូបន្ទុកថ្នាក់</div></div>
    <div style="font-size:8px;color:#555">សម្គាល់៖ ✓ = មានវត្តមានគ្រប់ម៉ោង • A2 = អវត្តមានឥតច្បាប់ ២ ម៉ោង • P = មានច្បាប់ • L = មកយឺត • សរុបរាប់ជាម៉ោង</div>`;
}
async function exportReport() {
  const ym = $('rMonth').value; if (!ym) return;
  let r; try { r = await run('exportMonthReport', S.token, ym, $('rNewFile').checked); } catch (e) { return; }
  $('rLinks').innerHTML = `<div class="row" style="margin-top:10px">
    <a class="btn ghost" href="${esc(r.url)}" target="_blank" rel="noopener">📗 បើក Google Sheet</a>
    <a class="btn" href="${esc(r.pdfUrl)}" target="_blank" rel="noopener">📄 ទាញយក PDF (A4)</a></div>`;
  toast('✅ បាននាំចេញ «' + r.sheetName + '»');
}

/* --- Settings --- */
async function loadSettings() {
  let s; try { s = await run('getSettings', S.token); } catch (e) { return; }
  $('tgState').innerHTML = (s.hasToken ? '✅ Bot Token៖ ' + esc(s.tokenMasked) : '❌ មិនទាន់មាន Bot Token') + '<br>' +
    (s.chatId ? '✅ Group៖ <b>' + esc(s.chatTitle || s.chatId) + '</b>' : '❌ មិនទាន់ជ្រើសរើស Group');
  $('pwaUrl').textContent = location.href.split('#')[0];
  $('appUrl').textContent = API_URL;
  $('sheetUrl').href = s.sheetUrl;
  renderHol(s.holidays);
}
async function saveToken() {
  const t = $('botToken').value.trim(); if (!t) return;
  let r; try { r = await run('saveBotToken', S.token, t); } catch (e) { return; }
  $('botToken').value = ''; toast('✅ បានភ្ជាប់ Bot ' + r.bot); loadSettings();
}
async function findChats() {
  let list; try { list = await run('detectChats', S.token); } catch (e) { return; }
  $('chatList').innerHTML = list.length ? list.map(c => `<div class="pitem"><div class="s"><b>${esc(c.title)}</b><div class="muted">ID: ${esc(c.id)}</div></div>
    <button class="btn sm" data-id="${esc(c.id)}" data-title="${esc(c.title)}" onclick="pickChat(this)">ជ្រើសរើស</button></div>`).join('')
    : '<div class="muted">រកមិនឃើញ Group ទេ។ សូមបន្ថែម Bot ចូល Group រួចផ្ញើសារមួយក្នុង Group ហើយសាកម្ដងទៀត។</div>';
}
async function pickChat(btn) { try { await run('saveChat', S.token, btn.dataset.id, btn.dataset.title); } catch (e) { return; } toast('✅ បានជ្រើសរើស Group'); $('chatList').innerHTML = ''; loadSettings(); }
async function testTg() { try { await run('testTelegram', S.token); toast('📨 បានផ្ញើសារសាកល្បង! សូមពិនិត្យក្នុង Group'); } catch (e) {} }
function renderHol(list) {
  $('holList').innerHTML = list.map(h => `<div class="hol"><span>${esc(dateKh(h.date))}<br><small class="muted">${esc(h.reason)}</small></span>
    <button class="btn ghost sm" onclick="delHol('${esc(h.date)}')">លុប</button></div>`).join('') || '<div class="muted">មិនទាន់មាន</div>';
}
async function addHol() { const d = $('hDate').value; if (!d) return; try { renderHol(await run('addHoliday', S.token, d, $('hReason').value)); $('hReason').value = ''; } catch (e) {} }
async function delHol(d) { try { renderHol(await run('removeHoliday', S.token, d)); } catch (e) {} }

/* ============ Install (PWA) ============ */
let deferredPrompt = null;
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredPrompt = e; $('installBtn').classList.remove('hidden'); });
window.addEventListener('appinstalled', () => { $('installBtn').classList.add('hidden'); toast('🎉 បានដំឡើងកម្មវិធីរួចរាល់'); });
async function doInstall() {
  if (deferredPrompt) { deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt = null; $('installBtn').classList.add('hidden'); return; }
  modal(`<h3>📲 ដំឡើងកម្មវិធីលើ iPhone</h3>
    <ol class="steps"><li>បើកទំព័រនេះក្នុង <b>Safari</b></li><li>ចុចប៊ូតុង <b>Share</b> (⬆️) នៅខាងក្រោម</li><li>ជ្រើសរើស <b>Add to Home Screen</b> → <b>Add</b></li></ol>
    <button class="btn block" style="margin-top:10px" onclick="closeModal()">យល់ហើយ</button>`);
}

/* ============ Service Worker ============ */
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js').catch(() => {});
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloaded || !hadController) return; // លើកដំបូង មិនចាំបាច់ផ្ទុកឡើងវិញ
      reloaded = true;
      toast('🔄 កំពុងធ្វើបច្ចុប្បន្នភាពកម្មវិធី...');
      if (visible('vMark')) S.reloadPending = true; else location.reload();
    });
  });
}

/* ============ Boot ============ */
window.addEventListener('online', () => { renderStatus(); flushQueue(); refreshHome(); if (visible('vHome')) renderHome(); });
window.addEventListener('offline', () => { renderStatus(); if (visible('vHome')) renderHome(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.token) { tick(); flushQueue(); if (visible('vHome')) renderHome(); } });
$('list').addEventListener('click', e => {
  const b = e.target.closest('.seg button'); if (!b) return;
  const row = b.closest('.stu'), id = row.dataset.id, v = b.dataset.s;
  if (v) S.marks[id] = v; else delete S.marks[id];
  row.className = 'stu' + (v ? ' st-' + v : '');
  row.querySelectorAll('.seg button').forEach(x => x.classList.toggle('on', x.dataset.s === v));
  if (navigator.vibrate) try { navigator.vibrate(12); } catch (er) {}
  updateStats();
});

buildPad();
tick(); setInterval(tick, 1000);
setInterval(() => { if (!S.token) return; flushQueue(); if (visible('vHome')) renderHome(); }, 30000);
setInterval(() => { if (S.token && navigator.onLine && visible('vHome')) refreshHome(); }, 5 * 60000);
if (isIOS() && !isStandalone()) $('installBtn').classList.remove('hidden');
if (!API_READY) toast('⚙️ សូមកំណត់ API_URL ក្នុងឯកសារ config.js', 8000);

if (S.token && S.user) afterLogin();
else showLogin();
