import test from 'node:test';
import assert from 'node:assert/strict';
import { blockedUntil, blocksNow, everBlocks, nextStart, nextMidnight } from '../extension/lib/schedule.js';
import { matches, siteNames, toDomain } from '../extension/lib/sites.js';

const t = (s) => Date.parse(`${s}+09:00`);
const lock = (o) => ({ startAt: t('2026-12-21T00:00'), endAt: t('2026-12-28T00:00'), days: '0123456', fromMin: 0, toMin: 1440, unlockedAt: null, ...o });

test('평일 저녁만 막는다', () => {
  const l = lock({ days: '12345', fromMin: 1080, toMin: 1320 }); // 2026-12-21 은 월요일
  assert.equal(blocksNow(l, t('2026-12-21T17:59')), false);
  assert.equal(blocksNow(l, t('2026-12-21T18:00')), true);
  assert.equal(blocksNow(l, t('2026-12-21T22:00')), false);
  assert.equal(blocksNow(l, t('2026-12-26T19:00')), false);
  assert.equal(blockedUntil(l, t('2026-12-21T19:00')), t('2026-12-21T22:00'));
  assert.equal(nextStart(l, t('2026-12-21T23:00')), t('2026-12-22T18:00'));
  assert.equal(nextStart(l, t('2026-12-25T23:00')), null); // 남은 주말에는 막는 시간이 없다
});
test('밤을 넘기는 시간은 시작한 요일에 속한다', () => {
  const l = lock({ days: '1', fromMin: 1380, toMin: 360 });
  assert.equal(blocksNow(l, t('2026-12-22T05:59')), true);
  assert.equal(blocksNow(l, t('2026-12-22T06:00')), false);
  assert.equal(blocksNow(l, t('2026-12-21T05:00')), false);
  assert.equal(blockedUntil(l, t('2026-12-21T23:30')), t('2026-12-22T06:00'));
});
test('하루 종일은 자정에서 끊기지 않고, 시작 전·끝난 뒤·푼 뒤에는 안 막는다', () => {
  assert.equal(blockedUntil(lock(), t('2026-12-23T12:00')), t('2026-12-28T00:00'));
  assert.equal(blockedUntil(lock({ days: '23' }), t('2026-12-22T12:00')), t('2026-12-24T00:00'));
  assert.equal(blocksNow(lock(), t('2026-12-20T23:59')), false);
  assert.equal(blocksNow(lock(), t('2026-12-28T00:00')), false);
  assert.equal(blocksNow(lock({ unlockedAt: 1 }), t('2026-12-23T12:00')), false);
  assert.equal(nextStart(lock(), t('2026-12-01T00:00')), t('2026-12-21T00:00'));
});
test('막는 구간이 없는 기간을 알아낸다', () => {
  assert.equal(everBlocks(lock({ endAt: t('2026-12-22T00:00'), days: '2' })), false);
  assert.equal(everBlocks(lock()), true);
  assert.equal(nextMidnight(t('2026-12-21T23:59')), t('2026-12-22T00:00'));
});
test('주소를 도메인으로 바꾼다', () => {
  assert.equal(toDomain('https://www.youtube.com/watch?v=1'), 'youtube.com');
  assert.equal(toDomain('m.dcinside.com'), 'dcinside.com');
  assert.equal(toDomain('comic.naver.com/index'), 'comic.naver.com');
  assert.equal(toDomain('한글.kr'), 'xn--bj0bj06e.kr');
  for (const bad of ['', '유튜브', 'co.kr', 'www.co.kr', 'localhost', '127.0.0.1', 'chrome://extensions', 'a b.com']) assert.equal(toDomain(bad), null, bad);
  assert.equal(matches('music.youtube.com', 'youtube.com'), true);
  assert.equal(matches('notyoutube.com', 'youtube.com'), false);
  assert.deepEqual(siteNames(['youtu.be', 'youtube.com', 'a.com']), ['유튜브', 'a.com']);
});
test('잠금을 만들 때 값을 확인한다', async () => {
  const { newLock } = await import('../extension/lib/locks.js');
  const now = t('2026-12-21T12:00');
  const ok = { sites: ['https://www.youtube.com/x', 'youtu.be', 'youtube.com'], startAt: 0, endAt: now + 3_600_000, days: '0123456', fromMin: 0, toMin: 1440, guardPage: 1 };
  const l = newLock(ok, now, 0);
  assert.deepEqual([l.sites, l.startAt, l.endAt, l.guardPage, l.createdAt], [['youtube.com', 'youtu.be'], now, now + 3_600_000, true, now]);
  assert.equal(l.unlockedAt, undefined);
  for (const bad of [{ sites: [] }, { sites: ['co.kr'] }, { sites: ['a,b.com'] }, { sites: 'youtube.com' }, { endAt: now + 5 }, { endAt: now + 400 * 86_400_000 },
    { days: '11' }, { days: '' }, { days: '7' }, { toMin: 0 }, { fromMin: 1440 }, { fromMin: 600, toMin: 600 }, { fromMin: 1.5 }]) {
    assert.throws(() => newLock({ ...ok, ...bad }, now, 0), Error, JSON.stringify(bad));
  }
  assert.throws(() => newLock(ok, now, 50), /너무 많습니다/);
});
