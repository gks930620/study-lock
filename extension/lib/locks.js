import { DAY } from './schedule.js';
import { toDomain } from './sites.js';

export const MAX_SITES = 100, MAX_ACTIVE = 50, MAX_LENGTH = 366 * DAY;

/** 화면에서 온 값을 확인해 저장할 잠금으로 만든다. 못 쓰는 값이면 화면에 보여 줄 말로 오류를 던진다. */
export function newLock(r, now, activeCount) {
  const sites = [...new Set((Array.isArray(r?.sites) ? r.sites : []).map((s) => (typeof s === 'string' ? toDomain(s) : null)))];
  if (!sites.length || sites.length > MAX_SITES || sites.includes(null)) throw new Error('막을 사이트를 1개에서 100개까지 골라 주세요.');
  const startAt = Math.max(Number(r.startAt) || 0, now), endAt = Number(r.endAt);
  if (!(endAt > startAt + 30_000) || endAt > now + MAX_LENGTH) throw new Error('끝나는 때는 지금부터 1년 안이어야 하고 시작보다 늦어야 합니다.');
  const minute = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  if (typeof r.days !== 'string' || !/^(?!.*(.).*\1)[0-6]{1,7}$/.test(r.days) || !minute(r.fromMin, 0, 1439) || !minute(r.toMin, 1, 1440) || r.fromMin === r.toMin) {
    throw new Error('요일과 시간을 다시 확인해 주세요.');
  }
  if (activeCount >= MAX_ACTIVE) throw new Error('진행 중인 잠금이 너무 많습니다.');
  return { id: crypto.randomUUID(), sites, startAt, endAt, days: r.days, fromMin: r.fromMin, toMin: r.toMin, guardPage: !!r.guardPage, createdAt: now };
}
