// 잠금 시간 계산. 컴퓨터의 시간대를 바꿔 피하지 못하게 항상 한국 시간으로 센다.
export const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const KST = 9 * HOUR;
const dayStart = (t) => Math.floor((t + KST) / DAY) * DAY - KST;
const weekday = (t) => new Date(t + KST).getUTCDay(); // 0 = 일요일

const isOpen = (l) => !l.unlockedAt;

/** t 근처에서 막는 구간들 [시작, 끝). 밤을 넘기는 시간은 시작한 요일에 속한다. */
function windows(l, t, daysAhead) {
  const out = [];
  for (let i = -1; i <= daysAhead; i++) {
    const d = dayStart(t) + i * DAY;
    if (!l.days.includes(String(weekday(d)))) continue;
    const from = Math.max(d + l.fromMin * MIN, l.startAt);
    const to = Math.min(d + (l.toMin > l.fromMin ? l.toMin : l.toMin + 1440) * MIN, l.endAt);
    if (from >= to) continue;
    const last = out.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

export const isActive = (l, t) => isOpen(l) && t < l.endAt; // 아직 끝나지 않은 잠금(지금 막는 시간이 아닐 수도 있다)
export const blocksNow = (l, t) => isActive(l, t) && windows(l, t, 1).some(([a, b]) => a <= t && t < b);

/** 지금 막는 중이면 이번에 풀리는 때 */
export function blockedUntil(l, t) {
  const daily = l.days.length === 7 && l.fromMin === 0 && l.toMin === 1440;
  if (daily) return l.endAt;
  return windows(l, t, 8).find(([a, b]) => a <= t && t < b)?.[1] ?? null;
}

/** 다음에 막기 시작하는 때 */
export function nextStart(l, t) {
  if (!isActive(l, t)) return null;
  return windows(l, Math.max(t, l.startAt), 8).find(([a]) => a > t)?.[0] ?? null;
}

/** 막는 구간이 한 번이라도 있는지(예: 월요일 하루인데 화요일만 고른 경우 없음) */
export const everBlocks = (l) => windows(l, l.startAt, 8).length > 0;

export const kstTime = (dateText, minutes) => Date.parse(`${dateText}T00:00:00+09:00`) + minutes * MIN;
export const kstDate = (t) => new Date(t + KST).toISOString().slice(0, 10);
export const nextMidnight = (t) => dayStart(t) + DAY;
