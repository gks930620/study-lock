import { DAY, MIN, everBlocks, isActive, kstDate, kstTime, nextMidnight } from './lib/schedule.js';
import { PRESETS, siteNames, toDomain } from './lib/sites.js';
import { always, day, el, schedule, siteLine, status, when } from './lib/view.js';

const $ = (id) => document.getElementById(id);
const picked = (name) => document.querySelector(`[name=${name}]:checked`)?.value;
const QUICK = [['30', '30분'], ['60', '1시간'], ['120', '2시간'], ['240', '4시간'], ['midnight', '오늘 자정까지']];
let S; // 저장된 상태
const own = new Map(); // 사이트마다 따로 고른 시간. 키는 그 사이트의 도메인 묶음
const now = () => Date.now() + (S?.skew ?? 0);
const send = (msg) => chrome.runtime.sendMessage(msg);

/** 버튼을 잠그고 실행한 뒤 오류를 보여 준다. */
async function run(button, errorBox, fn) {
  button.disabled = true;
  errorBox.textContent = '';
  try { await fn(); } catch (e) { errorBox.textContent = e.message; } finally { button.disabled = false; }
}

async function load() {
  S = await chrome.storage.local.get({ locks: [], events: [], hits: {}, skew: 0, offline: false });
  $('offline').hidden = !S.offline;
  drawNow();
  drawHistory();
  drawSummary();
}

// ---------- 화면 바꾸기 ----------
function route() {
  const [name, value] = location.hash.slice(1).split('=');
  const page = ['now', 'history'].includes(name) ? name : 'add';
  for (const p of ['add', 'now', 'history']) $(p).hidden = p !== page;
  for (const a of document.querySelectorAll('nav a')) a.toggleAttribute('aria-current', a.hash === `#${page}`);
  if (value) { pickSite(value); history.replaceState(null, '', '#add'); }
}
addEventListener('hashchange', route);

// ---------- 막을 사이트 ----------
function chip(name, domains, checked = false) {
  const input = el('input', { type: 'checkbox', checked });
  input.dataset.domains = domains.join(',');
  input.dataset.name = name;
  return el('label', { className: 'chip' }, input, name);
}
function pickSite(text) {
  const d = toDomain(text);
  if (!d) { $('siteError').textContent = '사이트 주소를 다시 확인해 주세요. 예: namu.wiki'; return false; }
  $('siteError').textContent = '';
  const same = [...$('presets').querySelectorAll('input')].find((i) => i.dataset.domains.split(',').includes(d));
  if (same) same.checked = true; else $('presets').append(chip(d, [d], true));
  drawPerSite();
  drawSummary();
  return true;
}
const chosen = () => [...$('presets').querySelectorAll(':checked')];
$('presets').append(...PRESETS.map(([n, d]) => chip(n, d)));
const addSite = () => { if (pickSite($('site').value)) $('site').value = ''; };
$('siteAdd').onclick = addSite;
$('site').onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); addSite(); } };

// ---------- 막을 시간 ----------
$('days').append(...[...'1234560'].map((d) => el('label', { className: 'chip' }, el('input', { type: 'checkbox', value: d, checked: true }), '일월화수목금토'[d])));
function initDates() {
  $('fromDate').value = $('fromDate').min = $('toDate').min = kstDate(now());
  $('toDate').value = kstDate(now() + 6 * DAY);
  $('toDate').max = $('fromDate').max = kstDate(now() + 364 * DAY);
}
const minutes = (v) => { const [h, m] = v.split(':').map(Number); return h * 60 + m; };
const quickPlan = (q) => ({ startAt: now(), endAt: q === 'midnight' ? nextMidnight(now()) : now() + q * MIN, days: '0123456', fromMin: 0, toMin: 1440 });

/** 위에서 정한 시간. 모든 사이트의 기본값이다. */
function plan() {
  if (picked('mode') === 'quick') return quickPlan(picked('quick'));
  const all = $('allDay').checked;
  if (!$('fromDate').value || !$('toDate').value || (!all && (!$('fromTime').value || !$('toTime').value))) return { error: '날짜와 시간을 모두 정해 주세요.' };
  const fromMin = all ? 0 : minutes($('fromTime').value);
  const toMin = all ? 1440 : minutes($('toTime').value) || 1440;
  const days = [...$('days').querySelectorAll(':checked')].map((i) => i.value).join('');
  if (!days) return { error: '막을 요일을 골라 주세요.' };
  if ($('toDate').value < $('fromDate').value) return { error: '끝나는 날이 시작하는 날보다 빠릅니다.' };
  if (fromMin === toMin) return { error: '시작 시각과 끝 시각이 같습니다.' };
  const p = {
    startAt: Math.max(now(), kstTime($('fromDate').value, 0)),
    // 밤을 넘기는 시간이면 마지막 날 밤도 다음 날 아침까지 막는다.
    endAt: kstTime($('toDate').value, toMin > fromMin ? toMin : toMin + 1440),
    days, fromMin, toMin,
  };
  return p.endAt <= now() || !everBlocks(p) ? { error: '고른 기간에는 막을 시간이 없습니다. 날짜, 요일, 시각을 확인해 주세요.' } : p;
}
const planText = (p, quick) => (quick ? `지금부터 ${when(p.endAt, now())}까지` : `${day(p.startAt)}부터 ${day(kstTime($('toDate').value, 0))}까지 ${schedule(p)}`);

// ---------- 사이트마다 시간 다르게 ----------
function drawPerSite() {
  const on = $('perSite').checked;
  $('perSiteList').hidden = !on;
  if (!on) return;
  const rows = chosen().map((i) => {
    const key = i.dataset.domains;
    const select = el('select', { ariaLabel: `${i.dataset.name} 막을 시간`, oninput: () => own.set(key, select.value) },
      el('option', { value: '', textContent: '위에서 정한 시간' }), ...QUICK.map(([v, t]) => el('option', { value: v, textContent: `지금부터 ${t}` })));
    select.dataset.domains = key;
    select.value = own.get(key) ?? '';
    return el('label', {}, i.dataset.name, select);
  });
  $('perSiteList').replaceChildren(...(rows.length ? rows : [el('p', { className: 'sub', textContent: '먼저 막을 사이트를 골라 주세요.' })]));
}

/** 같은 시간끼리 묶은 잠금 목록. 잠금 하나에 시간은 하나다. */
function groups() {
  const base = plan(), out = new Map();
  for (const i of chosen()) {
    const q = $('perSite').checked ? own.get(i.dataset.domains) : '';
    const key = q || 'base';
    if (!out.has(key)) out.set(key, { sites: [], plan: q ? quickPlan(q) : base, quick: !!q || picked('mode') === 'quick' });
    out.get(key).sites.push(...i.dataset.domains.split(','));
  }
  return [...out.values()];
}

// ---------- 잠그기 ----------
function drawSummary() {
  const list = groups();
  const missing = !list.length ? '막을 사이트를 골라 주세요.' : list.find((g) => g.plan.error)?.plan.error ?? null;
  $('submit').disabled = !!missing;
  $('summary').replaceChildren(...(missing ? [missing] : list.map((g) => el('span', { textContent: `${siteLine(g.sites)}: ${planText(g.plan, g.quick)} 막습니다.` }))));
}
$('add').addEventListener('input', (e) => {
  const planMode = picked('mode') === 'plan';
  $('quick').hidden = planMode;
  $('plan').hidden = !planMode;
  $('times').hidden = $('allDay').checked;
  if (!e.target.closest('#perSiteList')) drawPerSite(); // 고르는 중인 목록은 다시 그리지 않는다
  drawSummary();
});
$('add').onsubmit = (e) => {
  e.preventDefault();
  if ($('submit').disabled) return;
  run($('submit'), $('addError'), async () => {
    const list = groups();
    const bad = list.find((g) => g.plan.error);
    if (bad) throw new Error(bad.plan.error);
    for (const g of list) {
      const r = await send({ type: 'create', lock: { sites: g.sites, ...g.plan, guardPage: $('guard').checked } });
      if (r?.error) throw new Error(r.error);
    }
    for (const i of chosen()) i.checked = false;
    own.clear();
    drawPerSite();
    await load();
    location.hash = '#now';
  }).then(drawSummary);
};

// ---------- 진행 중 ----------
function drawNow() {
  const t = now();
  const cards = S.locks.filter((l) => isActive(l, t)).map((l) => {
    const st = status(l, t);
    return el('article', { className: 'lock' },
      el('h2', { textContent: siteLine(l.sites), title: siteNames(l.sites).join(', ') }),
      el('p', { className: `state${st.on ? ' on' : ''}`, textContent: `${st.text} (${st.sub})` }),
      el('p', { className: 'sub', hidden: always(l) && st.on, textContent: `${schedule(l)}, ${when(l.endAt, t)}에 끝남` }),
      el('p', { className: 'sub', textContent: '시간이 끝나면 저절로 풀립니다. 그 전에는 풀 수 없습니다.' }));
  });
  $('nowList').replaceChildren(...(cards.length ? cards : [el('p', { className: 'empty', textContent: '진행 중인 잠금이 없습니다.' })]));
}

// ---------- 기록 ----------
function drawHistory() {
  const t = now();
  const items = S.locks.map((l) => {
    const hits = Object.entries(S.hits[l.id] ?? {}).sort((a, b) => b[1] - a[1]);
    return [l.createdAt, el('article', { className: 'lock' },
      el('h2', { textContent: siteLine(l.sites), title: siteNames(l.sites).join(', ') }),
      el('p', { className: `state${t >= l.endAt ? ' on' : ''}`, textContent: t >= l.endAt ? '끝까지 지킴' : '진행 중' }),
      el('p', { className: 'sub', textContent: `${when(l.startAt, t)}부터 ${when(l.endAt, t)}까지${always(l) ? '' : `, ${schedule(l)}`}` }),
      hits.length ? el('ul', {}, el('li', { textContent: `막힌 횟수: ${hits.map(([d, c]) => `${d} ${c}번`).join(', ')}` })) : null)];
  });
  for (const e of S.events.filter((x) => x.type === 'DISABLED')) {
    items.push([e.at, el('article', { className: 'lock' }, el('h2', { textContent: '확장이 꺼졌다가 다시 켜짐' }), el('p', { className: 'sub', textContent: `${when(e.at, t)}에 확인. 그동안 사이트가 열렸을 수 있습니다.` }))]);
  }
  items.sort((a, b) => b[0] - a[0]);
  $('historyList').replaceChildren(...(items.length ? items.map((i) => i[1]) : [el('p', { className: 'empty', textContent: '아직 기록이 없습니다. 첫 잠금을 걸면 여기에 남습니다.' })]));
}

// ---------- 시작 ----------
$('incognitoOpen').onclick = () => chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` });
const checkIncognito = async () => { $('incognito').hidden = await chrome.extension.isAllowedIncognitoAccess(); };
addEventListener('focus', checkIncognito);
await load();
initDates();
route();
drawSummary();
checkIncognito();
chrome.storage.onChanged.addListener((c) => { if (Object.keys(c).some((k) => k !== 'tickAt' && k !== 'syncedAt')) load(); });
setInterval(() => { drawSummary(); drawNow(); }, 30_000);
