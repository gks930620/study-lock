import { DAY, HOUR, MIN, everBlocks, isActive, kstDate, kstTime } from './lib/schedule.js';
import { PRESETS, siteNames, toDomain } from './lib/sites.js';
import { always, clock, day, el, schedule, siteLine, status, when } from './lib/view.js';

const $ = (id) => document.getElementById(id);
const picked = (name) => document.querySelector(`[name=${name}]:checked`)?.value;
let S; // 저장된 상태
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
const TIME_BOXES = ['fromH', 'fromM', 'toH', 'toM'];
/** 적은 시와 분을 분으로. 비었거나 틀리면 null. 끝 시각만 24시 0분을 받는다. */
function minutes(side) {
  const [h, m] = [$(`${side}H`).value, $(`${side}M`).value || '0'].map((v) => (/^\d{1,2}$/.test(v) ? Number(v) : NaN));
  return h * 60 + m <= (side === 'to' ? 1440 : 1439) && m <= 59 ? h * 60 + m : null;
}
let timeTouched = false; // 시각을 직접 고치기 전까지는 "지금부터 1시간"을 따라간다
/** 기본값: 오늘 하루, 지금부터 1시간 */
function initDates() {
  $('fromDate').value = $('toDate').value = $('fromDate').min = $('toDate').min = kstDate(now());
  $('toDate').max = $('fromDate').max = kstDate(now() + 364 * DAY);
}
function initTimes() {
  if (timeTouched) return;
  const m = Math.floor(((now() + 9 * HOUR) % DAY) / MIN);
  [$('fromH').value, $('fromM').value] = clock(m).split(':');
  [$('toH').value, $('toM').value] = clock(m + 60).split(':');
}
for (const [n, id] of TIME_BOXES.entries()) {
  $(id).addEventListener('input', () => {
    timeTouched = true;
    $(id).value = $(id).value.replace(/\D/g, '');
    if ($(id).value.length === 2 && TIME_BOXES[n + 1]) $(TIME_BOXES[n + 1]).select(); // 두 자리를 적으면 다음 칸으로
  });
  $(id).addEventListener('focus', () => $(id).select());
  // 꽉 찬 칸에 숫자를 치면 처음부터 다시 적는다
  $(id).addEventListener('beforeinput', (e) => { if (/^\d$/.test(e.data ?? '') && $(id).value.length === 2 && $(id).selectionStart === $(id).selectionEnd) $(id).value = ''; });
}
const oneDay = () => $('fromDate').value === $('toDate').value;

function plan() {
  const all = $('allDay').checked;
  if (!$('fromDate').value || !$('toDate').value) return { error: '날짜를 정해 주세요.' };
  const fromMin = all ? 0 : minutes('from');
  const toMin = all ? 1440 : minutes('to') || (minutes('to') === 0 ? 1440 : null);
  if (fromMin == null || toMin == null) return { error: '시각을 다시 확인해 주세요. 시는 0~23(끝나는 시각은 24시 0분까지), 분은 0~59입니다.' };
  // 하루만 막을 때는 요일을 묻지 않는다.
  const days = oneDay() ? '0123456' : [...$('days').querySelectorAll(':checked')].map((i) => i.value).join('');
  if (!days) return { error: '막을 요일을 골라 주세요.' };
  if ($('toDate').value < $('fromDate').value) return { error: '끝나는 날이 시작하는 날보다 빠릅니다.' };
  if (fromMin === toMin) return { error: '시작 시각과 끝 시각이 같습니다.' };
  const p = {
    startAt: Math.max(now(), kstTime($('fromDate').value, 0)),
    // 밤을 넘기는 시간이면 마지막 날 밤도 다음 날 아침까지 막는다.
    endAt: kstTime($('toDate').value, toMin > fromMin ? toMin : toMin + 1440),
    days, fromMin, toMin,
  };
  return p.endAt <= now() || !everBlocks(p) ? { error: '고른 날짜와 시각에는 막을 시간이 남아 있지 않습니다. 이미 지난 시각인지 확인해 주세요.' } : p;
}
function planText(p) {
  const first = kstTime($('fromDate').value, 0);
  const time = p.fromMin === 0 && p.toMin === 1440 ? '하루 종일(밤 12시까지)' : schedule(p).replace(/^\S+ /, '');
  if (oneDay()) return `${kstDate(first) === kstDate(now()) ? '오늘' : day(first)} ${time}`;
  return `${day(first)}부터 ${day(kstTime($('toDate').value, 0))}까지 ${schedule(p)}`;
}

// ---------- 잠그기 ----------
function drawSummary() {
  const sites = chosen().flatMap((i) => i.dataset.domains.split(','));
  const p = plan();
  const missing = !sites.length ? '막을 사이트를 골라 주세요.' : p.error ?? null;
  $('submit').disabled = !!missing;
  $('summary').textContent = missing ?? `${siteLine(sites)}: ${planText(p)} 막습니다. 잠금은 ${when(p.endAt, now())}에 끝납니다.`;
}
function drawForm() {
  $('times').hidden = $('allDay').checked;
  $('daysBox').hidden = oneDay();
  drawSummary();
}
$('add').addEventListener('input', drawForm);
$('add').onsubmit = (e) => {
  e.preventDefault();
  if ($('submit').disabled) return;
  run($('submit'), $('addError'), async () => {
    const p = plan();
    if (p.error) throw new Error(p.error);
    const r = await send({ type: 'create', lock: { sites: chosen().flatMap((i) => i.dataset.domains.split(',')), ...p, guardPage: $('guard').checked } });
    if (r?.error) throw new Error(r.error);
    for (const i of chosen()) i.checked = false;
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
initTimes();
route();
drawForm();
checkIncognito();
chrome.storage.onChanged.addListener((c) => { if (Object.keys(c).some((k) => k !== 'tickAt' && k !== 'syncedAt')) load(); });
setInterval(() => { initTimes(); drawSummary(); drawNow(); }, 30_000);
