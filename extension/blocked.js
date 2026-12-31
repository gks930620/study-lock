import { blockedUntil, blocksNow, isActive } from './lib/schedule.js';
import { matches, siteNames } from './lib/sites.js';
import { left, when } from './lib/view.js';

const $ = (id) => document.getElementById(id);
const target = location.hash.slice(1);
const guardPage = target === 'extensions';
let url = null;
try { const u = new URL(target); if (/^https?:$/.test(u.protocol)) url = u; } catch { /* 주소 없이 열림 */ }

async function draw() {
  const s = await chrome.storage.local.get({ locks: [], skew: 0, hits: {} });
  const now = Date.now() + s.skew;
  const all = s.locks;
  if (guardPage) {
    const ends = all.filter((l) => l.guardPage && isActive(l, now)).map((l) => l.endAt);
    $('site').textContent = '확장 프로그램 관리 화면';
    $('until').textContent = ends.length ? `${when(Math.max(...ends), now)}까지 막혀 있어요` : '이제 열 수 있어요';
    $('left').textContent = ends.length ? '잠금을 걸 때 이 화면도 함께 막기로 했습니다.' : '';
    return;
  }
  if (!url) return;
  const on = all.filter((l) => blocksNow(l, now) && l.sites.some((d) => matches(url.hostname, d)));
  if (!on.length) { location.replace(url.href); return; } // 시간이 끝났거나 풀렸으면 원래 가려던 곳으로
  const domain = on[0].sites.find((d) => matches(url.hostname, d));
  const end = Math.max(...on.map((l) => blockedUntil(l, now)));
  $('site').textContent = siteNames(on[0].sites).includes(domain) ? domain : url.hostname;
  $('until').textContent = `${when(end, now)}까지 막혀 있어요`;
  $('left').textContent = `${left(end - now)} 남았습니다. 시간이 되면 이 화면이 저절로 넘어갑니다.`;
  const n = s.hits[on[0].id]?.[domain] ?? 0;
  $('count').textContent = n > 1 ? `이 잠금을 건 뒤 ${n}번째 들어오려고 했어요.` : '';
}
chrome.storage.onChanged.addListener(draw);
// 다른 사이트가 이 화면을 몰래 끼워 넣어 횟수를 올리지 못하게 맨 위 화면일 때만 센다.
if (url && top === window) await chrome.runtime.sendMessage({ type: 'hit', host: url.hostname }).catch(() => {});
await draw();
setInterval(draw, 10_000);
