import { isActive } from './lib/schedule.js';
import { toDomain } from './lib/sites.js';
import { el, siteLine, status } from './lib/view.js';

const $ = (id) => document.getElementById(id);
const open = (hash) => chrome.tabs.create({ url: chrome.runtime.getURL(`manager.html#${hash}`) }).then(() => close());

const s = await chrome.storage.local.get({ locks: [], skew: 0 });
const now = Date.now() + s.skew;
const rows = s.locks.filter((l) => isActive(l, now)).map((l) => ({ l, st: status(l, now) })).sort((a, b) => b.st.on - a.st.on);
$('title').textContent = rows.some((r) => r.st.on) ? '지금 막는 중' : rows.length ? '지금은 열려 있어요' : '막아 둔 사이트가 없어요';
$('list').append(...rows.slice(0, 4).map(({ l, st }) => el('li', {}, el('strong', { textContent: siteLine(l.sites) }), el('span', { className: 'sub', textContent: st.text }))));

const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
const here = /^https?:/.test(tab?.url ?? '') ? toDomain(tab.url) : null;
if (here) $('add').textContent = `${here} 막기`;
$('add').onclick = () => open(here ? `add=${here}` : 'add');
$('open').onclick = () => open(rows.length ? 'now' : 'history');
