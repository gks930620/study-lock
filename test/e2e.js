// 설치된 크롬(임시 프로필)에 확장을 올려 처음부터 끝까지 본다. 서버는 없다.
// 실행: npm run e2e   (SHOTS=폴더 를 주면 화면을 저장한다. 나눠 돌리기: ONLY=screens|time|offline|disable|incognito)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'study-lock-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
async function until(fn, label, ms = 15000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await Promise.resolve().then(fn).catch(() => null);
    if (v) return v;
    if (Date.now() > end) throw new Error(`시간 초과: ${label}`);
    await sleep(150);
  }
}

// 막을 사이트 노릇과 시각을 알려 주는 곳 노릇을 함께 한다(node 가 응답에 Date 를 붙인다).
const site = http.createServer((q, r) => r.setHeader('content-type', 'text/html').end(`<title>SITE ${q.headers.host}</title>ok`));
await new Promise((r) => site.listen(0, '127.0.0.1', r));
const timeUrl = `http://127.0.0.1:${site.address().port}/time`;
const deadUrl = `http://127.0.0.1:${await freePort()}/time`; // 아무도 듣지 않는 주소 = 인터넷이 끊긴 것

const browsers = [];
async function open(name, time = timeUrl) {
  const ext = path.join(work, `ext-${name}`);
  fs.cpSync(path.join(here, '../extension'), ext, { recursive: true });
  fs.writeFileSync(path.join(ext, 'config.js'), `export const TIME_URLS = ['${time}'];`);
  const browser = await puppeteer.launch({
    channel: 'chrome', headless: !process.env.HEADFUL, pipe: true, enableExtensions: true, userDataDir: path.join(work, name),
    defaultViewport: { width: 1000, height: 900 }, args: [`--host-resolver-rules=MAP *.test 127.0.0.1:${site.address().port}`],
  });
  browsers.push(browser);
  await browser.installExtension(ext);
  const target = await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().includes('/background.js'));
  const root = target.url().replace('background.js', '');
  const page = async (url) => { const p = await browser.newPage(); await p.goto(url).catch(() => {}); return p; };
  const worker = async () => (await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().startsWith(root))).worker();
  return { browser, id: root.split('/')[2], root, page, worker };
}
const shot = (p, n) => process.env.SHOTS && p.screenshot({ path: path.join(process.env.SHOTS, `${n}.png`), fullPage: true });
const check = (p, sel) => p.$eval(sel, (e) => e.click());
const pickSite = async (m, d) => { await m.type('#site', d); await m.click('#siteAdd'); };
const stored = (p, key) => p.evaluate(async (k) => (await chrome.storage.local.get(k))[k], key);
const ok = (t) => console.log(`통과  ${t}`);

async function screens() {
  const b = await open('a');
  const [already, other] = [await b.page('http://sub.block.test/page?a=1'), await b.page('http://fine.test/')];
  const m = await b.page(`${b.root}manager.html#add=block.test`);
  await m.waitForSelector('#presets input[data-domains="block.test"]:checked');
  await shot(m, '1-add');
  await check(m, '#guard');
  assert.match(await m.$eval('#confirmBox', (e) => e.innerText), /block\.test[\s\S]*풀 수 없습니다/);
  await m.click('#submit');
  await m.waitForSelector('#nowList .lock');
  await shot(m, '2-now');
  await until(() => already.url().includes('blocked.html'), '이미 열린 탭 막기');
  assert.equal(other.url(), 'http://fine.test/');
  ok('잠그면 이미 열려 있던 탭과 하위 도메인까지 막힌다');

  const fresh = await b.page('http://block.test/new');
  await until(() => fresh.url().includes('blocked.html'), '새로 여는 주소 막기');
  await fresh.waitForFunction(() => /번째/.test(document.getElementById('count').textContent));
  await shot(fresh, '3-blocked');
  assert.equal((await b.page('http://fine.test/x')).url(), 'http://fine.test/x');
  ok('새로 열어도 막히고 다른 사이트는 열린다');

  const mgmt = await b.page('chrome://extensions/');
  await until(() => mgmt.url().includes('blocked.html#extensions'), '확장 관리 화면 막기');
  ok('확장 관리 화면이 막힌다');

  await m.bringToFront();
  assert.equal(await m.$('#nowList button, #nowList input'), null, '진행 중인 잠금에 풀기 버튼이 있으면 안 된다');
  await m.click('nav a[href="#history"]');
  await m.waitForFunction(() => /진행 중[\s\S]*막힌 횟수: block\.test \d번/.test(document.getElementById('historyList').innerText));
  await shot(m, '4-history');
  ok('풀 방법이 없고 막힌 횟수가 기록에 남는다');

  // 기본값은 오늘 하루, 지금부터 1시간이고 요일은 묻지 않는다
  const first = (await stored(m, 'locks'))[0];
  assert.ok(Math.abs(first.endAt - first.startAt - 3_600_000) <= 60_000, '기본 잠금은 1시간');
  await m.click('nav a[href="#add"]');
  await m.waitForSelector('#add:not([hidden])');
  assert.equal(await m.$('[name=mode], #perSite, #quick'), null, '지금부터 바로·사이트마다 시간은 뺐다');
  assert.deepEqual(await m.evaluate(() => [fromDate.value === toDate.value, times.hidden, daysBox.hidden, [fromH, fromM, toH, toM].every((i) => /^\d\d$/.test(i.value))]), [true, false, true, true]);
  await pickSite(m, 'tiktok.com');
  await check(m, '#allDay');
  await m.waitForFunction(() => times.hidden && /하루 종일\(밤 12시까지\)/.test(summary.textContent));
  await check(m, '#allDay');
  // 시각은 숫자로 적는다
  const type = async (id, v) => { await m.click(id, { clickCount: 3 }); await m.type(id, v); };
  await type('#fromH', '25');
  await m.waitForFunction(() => submit.disabled && /시각을 다시 확인/.test(summary.textContent));
  await type('#fromH', '00'); await type('#fromM', '00'); await type('#toH', '24'); await type('#toM', '00');
  await m.waitForFunction(() => !submit.disabled && /하루 종일/.test(summary.textContent));
  await type('#toH', '23'); await type('#toM', '59');
  await m.waitForFunction(() => /00:00부터 23:59까지/.test(summary.textContent));
  // 여러 날을 고르면 요일을 고를 수 있다
  await m.evaluate(() => { const d = new Date(toDate.value); d.setUTCDate(d.getUTCDate() + 6); toDate.value = d.toISOString().slice(0, 10); toDate.dispatchEvent(new Event('input', { bubbles: true })); });
  await m.waitForFunction(() => !daysBox.hidden && /부터[\s\S]*까지 매일/.test(summary.textContent));
  assert.equal(await m.$eval('#submit', (e) => e.disabled), false);
  await shot(m, '5-days');
  await m.setViewport({ width: 400, height: 800 });
  await shot(m, '6-narrow');
  assert.ok(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '좁은 화면에서 옆으로 넘침');
  const pop = await b.page(`${b.root}popup.html`);
  await shot(pop, '7-popup');
  ok('기본은 오늘 1시간이고, 하루 종일·여러 날·요일을 고를 수 있다');
  await b.browser.close();
}

async function ready(name, time) {
  const b = await open(name, time);
  const m = await b.page(`${b.root}manager.html#add`);
  const lock = async (sites, ms) => {
    const r = await m.evaluate((s, d) => chrome.runtime.sendMessage({ type: 'create', lock: { sites: s, startAt: 0, endAt: Date.now() + d, days: '0123456', fromMin: 0, toMin: 1440, guardPage: false } }), sites, ms);
    assert.ok(r.id, JSON.stringify(r));
  };
  return { b, m, lock };
}
const shiftClock = (sw, hours) => sw.evaluate((h) => { const real = Date.now.bind(Date); self.realNow = real; Date.now = () => real() + h * 3_600_000; }, hours);
const blocking = (sw, d) => sw.evaluate(async (x) => (await chrome.storage.local.get('blocking')).blocking.includes(x), d);

async function time() {
  const { b, m, lock } = await ready('time');
  await lock(['short.test'], 35_000);
  await lock(['long.test'], 3_600_000);
  const short = await b.page('http://short.test/');
  await until(() => short.url().includes('blocked.html'), '짧은 잠금');

  // 컴퓨터 시계를 3시간 뒤로 돌린 것처럼 확장의 시각을 바꾼다
  const sw = await b.worker();
  await shiftClock(sw, 3);
  await until(() => sw.evaluate(async () => (await chrome.storage.local.get('skew')).skew < -10_000_000), '시계 변경 알아채기', 75_000);
  await sleep(500);
  assert.equal(await blocking(sw, 'long.test'), true);
  ok('컴퓨터 시계를 앞으로 돌려도 풀리지 않는다');
  await sw.evaluate(() => { Date.now = self.realNow; });
  await m.evaluate(() => chrome.runtime.sendMessage({ type: 'refresh' }));
  await until(() => short.url() === 'http://short.test/', '시간이 끝나 저절로 풀림', 45_000);
  ok('시간이 지나면 저절로 풀리고 원래 주소로 넘어간다');
  await b.browser.close();
}

async function offline() {
  const { b, m, lock } = await ready('offline', deadUrl);
  await lock(['long.test'], 3_600_000);
  await m.waitForSelector('#offline:not([hidden])');
  const sw = await b.worker();
  await shiftClock(sw, 3);
  await until(() => sw.evaluate(async () => (await chrome.storage.local.get('skew')).skew < -10_000_000), '끊긴 채로 시계 변경 알아채기', 75_000);
  await sleep(500);
  assert.equal(await blocking(sw, 'long.test'), true);
  ok('인터넷을 끊고 시계를 돌려도 풀리지 않는다');
  await b.browser.close();
}

async function disable() {
  const { b, lock } = await ready('disable');
  await lock(['long.test'], 3_600_000);
  const mgmt = await b.page('chrome://extensions/');
  const enable = (on) => mgmt.evaluate((id, v) => new Promise((r) => { chrome.management.setEnabled(id, v, r); }), b.id, on);
  await enable(false);
  await sleep(500);
  await enable(true);
  await sleep(1000);
  const h = await b.page(`${b.root}manager.html#history`); // 확장을 끄면 열려 있던 화면은 닫힌다
  await h.waitForFunction(() => /꺼졌다가 다시 켜짐/.test(document.getElementById('historyList').innerText), { timeout: 15000 });
  assert.equal(await blocking(await b.worker(), 'long.test'), true);
  ok('확장을 껐다 켜면 기록에 남고 다시 막는다');
  await b.browser.close();
}

async function incognito() {
  const { b, lock } = await ready('incognito');
  await lock(['long.test'], 3_600_000);
  const mgmt = await b.page('chrome://extensions/');
  // 개발자 모드가 꺼져 있으면 크롬이 압축해제 확장을 다시 띄우지 않는다
  await mgmt.evaluate(() => void chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }));
  await mgmt.evaluate((id) => void chrome.developerPrivate.updateExtensionConfiguration({ extensionId: id, incognitoAccess: true }), b.id);
  await sleep(1500);
  const again = await b.page(`${b.root}manager.html`); // 크롬이 확장을 다시 띄우면서 열려 있던 화면은 닫힌다
  await sleep(3000);
  assert.deepEqual(await stored(again, 'events') ?? [], [], '시크릿 허용을 켠 것을 꺼짐으로 적으면 안 된다');
  await again.evaluate(() => void chrome.windows.create({ incognito: true, url: 'http://long.test/secret' }));
  await until(() => b.browser.targets().some((t) => t.url().includes('blocked.html#http://long.test/secret')), '시크릿 창');
  ok('허용해 두면 시크릿 창에서도 막힌다');
  await b.browser.close();
}

let failed = false;
const only = process.env.ONLY;
const jobs = Object.entries({ screens, time, offline, disable, incognito }).filter(([n]) => !only || n === only);
for (const [i, r] of (await Promise.allSettled(jobs.map(([n, f]) => Promise.race([f(), sleep(110_000).then(() => { throw new Error(`${n}: 110초 초과`); })])))).entries()) {
  if (r.status === 'rejected') { failed = true; console.log(`실패  [${jobs[i][0]}]`, r.reason); }
}
for (const b of browsers) if (b.connected) b.process()?.kill(); // 실패해도 이 테스트가 띄운 크롬은 남기지 않는다
site.close();
process.exit(failed ? 1 : 0);
