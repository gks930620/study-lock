import { blockedUntil, blocksNow, isActive, nextStart, MIN } from './lib/schedule.js';
import { matches } from './lib/sites.js';
import { newLock } from './lib/locks.js';
import { netTime } from './lib/time.js';

const BLOCKED = chrome.runtime.getURL('blocked.html');
const EXT_PAGE = /^[a-z]+:\/\/extensions(\/|$)/i; // chrome://extensions, edge://extensions, whale://extensions
const SYNC_EVERY = 5 * MIN;
const store = chrome.storage.local;

// 한 번에 하나씩만 처리한다. 겹치면 옛 규칙이 새 규칙을 덮을 수 있다.
let queue = Promise.resolve();
const inOrder = (fn) => (queue = queue.then(fn, fn));

const load = () => store.get({ locks: [], events: [], skew: 0, syncedAt: 0, tickAt: 0, blocking: [], guard: false, hits: {}, offline: false });

/**
 * 컴퓨터 시계와 인터넷 시각의 차이(skew)를 맞춘다.
 * 지난번 확인 뒤로 시계가 크게 건너뛰었는데 인터넷 시각을 못 받으면, 건너뛴 만큼은 지나지 않은 것으로 친다.
 * (시계를 돌린 것인지 컴퓨터가 꺼져 있던 것인지 가릴 수 없어서, 잠금이 일찍 풀리지 않는 쪽을 고른다.)
 */
async function sync(force = false) {
  const s = await load();
  const now = Date.now();
  const gap = s.tickAt ? now - s.tickAt : 0;
  const jumped = gap < -5000 || gap > MIN + 30_000;
  await store.set({ tickAt: now });
  if (!force && !jumped && now >= s.syncedAt && now - s.syncedAt <= SYNC_EVERY) return;
  const t = await netTime();
  if (t) await store.set({ skew: t.skew, syncedAt: t.at, offline: false });
  else await store.set({ offline: true, ...(jumped && { skew: s.skew - (gap < 0 ? gap : gap - MIN) }) });
}

/** 지금 막을 도메인을 계산해 크롬 규칙으로 넣고, 이미 열린 탭도 막는다. */
async function apply() {
  const s = await load();
  const now = Date.now() + s.skew;
  const on = s.locks.filter((l) => blocksNow(l, now));
  const blocking = [...new Set(on.flatMap((l) => l.sites))].sort();
  const guard = s.locks.some((l) => l.guardPage && isActive(l, now));
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [1],
    addRules: blocking.length ? [{
      id: 1,
      action: { type: 'redirect', redirect: { regexSubstitution: `${BLOCKED}#\\0` } },
      condition: { regexFilter: '^https?://.*', requestDomains: blocking, resourceTypes: ['main_frame'] },
    }] : [],
  });
  await store.set({ blocking, guard });
  const next = Math.min(...s.locks.flatMap((l) => (isActive(l, now) ? [l.endAt, blockedUntil(l, now), nextStart(l, now)] : [])).filter((t) => t > now));
  if (Number.isFinite(next)) chrome.alarms.create('edge', { when: next - s.skew + 200 });
  else chrome.alarms.clear('edge');
  await chrome.action.setBadgeBackgroundColor({ color: '#1f6b4f' });
  await chrome.action.setBadgeText({ text: on.length ? '잠금' : '' });
  for (const t of await chrome.tabs.query({})) await checkTab(t.id, t.url, blocking, guard);
}

async function checkTab(id, url, blocking, guard) {
  if (!url) return;
  let to;
  if (guard && EXT_PAGE.test(url)) to = `${BLOCKED}#extensions`;
  else if (/^https?:/.test(url)) {
    const host = new URL(url).hostname;
    if (blocking.some((d) => matches(host, d))) to = `${BLOCKED}#${url}`;
  }
  if (to) await chrome.tabs.update(id, { url: to }).catch(() => {}); // 그사이 닫힌 탭
}

// 사이트 안에서 주소만 바뀌는 이동처럼 크롬 규칙이 못 잡는 경우를 잡는다.
chrome.tabs.onUpdated.addListener(async (id, info, tab) => {
  if (!info.url && info.status !== 'loading') return;
  const { blocking, guard } = await load();
  await checkTab(id, info.url ?? tab.url, blocking, guard);
});

const refresh = async (force) => { await sync(force); await apply(); };
chrome.alarms.onAlarm.addListener(() => inOrder(() => refresh(false)));

async function boot() {
  if (!(await chrome.alarms.get('tick'))) await chrome.alarms.create('tick', { periodInMinutes: 1 });
  await chrome.runtime.setUninstallURL(''); // 서버를 쓰던 판이 남긴 주소를 지운다
  await refresh(true);
}

// 세션 저장소는 확장을 끄거나 크롬을 닫으면 비워진다. 비었는데 크롬 시작도 설치·업데이트도 아니면 껐다 켠 것이다.
let explained = false;
chrome.runtime.onStartup.addListener(() => { explained = true; });
chrome.runtime.onInstalled.addListener(() => { explained = true; });
(async () => {
  const { alive } = await chrome.storage.session.get('alive');
  if (alive) return;
  await chrome.storage.session.set({ alive: true });
  if (chrome.extension.inIncognitoContext) { await inOrder(boot); return; } // 시크릿 창은 시작 신호가 따로 오지 않는다
  // "시크릿 모드에서 허용"을 켜도 확장이 다시 뜬다. 더 막겠다는 것이니 기록하지 않는다. 끈 것은 기록한다.
  const incognito = await chrome.extension.isAllowedIncognitoAccess();
  const before = (await store.get({ incognito: false })).incognito;
  await store.set({ incognito });
  if (incognito && !before) explained = true;
  await inOrder(boot);
  await new Promise((r) => setTimeout(r, 2000));
  await inOrder(async () => {
    const s = await load();
    const now = Date.now() + s.skew;
    if (explained || !s.locks.some((l) => isActive(l, now))) return;
    await store.set({ events: [...s.events, { type: 'DISABLED', at: now }].slice(-200) });
  });
})();

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.type === 'refresh') inOrder(() => refresh(true)).then(() => reply(true));
  else if (msg.type === 'create') {
    inOrder(async () => {
      await sync();
      const s = await load();
      const now = Date.now() + s.skew;
      try {
        const lock = newLock(msg.lock, now, s.locks.filter((l) => isActive(l, now)).length);
        await store.set({ locks: [...s.locks, lock].slice(-500) });
        await apply();
        return { id: lock.id };
      } catch (e) { return { error: e.message }; }
    }).then(reply);
  } else if (msg.type === 'hit') {
    inOrder(async () => {
      const s = await load();
      const now = Date.now() + s.skew;
      for (const l of s.locks) {
        const d = blocksNow(l, now) && l.sites.find((x) => matches(msg.host, x));
        if (d) { const h = (s.hits[l.id] ??= {}); h[d] = (h[d] ?? 0) + 1; }
      }
      await store.set({ hits: s.hits });
    }).then(() => reply(true));
  } else return false;
  return true;
});
