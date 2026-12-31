import { blockedUntil, blocksNow, kstDate, nextStart, HOUR, MIN, DAY } from './schedule.js';
import { siteNames } from './sites.js';

export function el(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.filter((k) => k != null));
  return n;
}
const fmt = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', weekday: 'short', hour: 'numeric', minute: '2-digit' });
const fmtDay = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', weekday: 'short' });
const fmtTime = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', hour: 'numeric', minute: '2-digit' });
export const when = (t, now = Date.now()) => (kstDate(t) === kstDate(now) ? `오늘 ${fmtTime.format(t)}` : fmt.format(t));
export function left(ms) {
  if (ms < MIN) return '1분 미만';
  const d = Math.floor(ms / DAY), h = Math.floor((ms % DAY) / HOUR), m = Math.floor((ms % HOUR) / MIN);
  return [d && `${d}일`, h && `${h}시간`, !d && m && `${m}분`].filter(Boolean).join(' ');
}
export const clock = (min) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
export const day = (t) => fmtDay.format(t);
export const always = (l) => l.days.length === 7 && l.fromMin === 0 && l.toMin === 1440;
export function schedule(l) {
  const days = l.days.length === 7 ? '매일' : [...'1234560'].filter((d) => l.days.includes(d)).map((d) => '일월화수목금토'[d]).join('·');
  const time = l.fromMin === 0 && l.toMin === 1440 ? '하루 종일' : `${clock(l.fromMin)}부터 ${l.toMin <= l.fromMin ? '다음 날 ' : ''}${l.toMin === 1440 ? '자정' : clock(l.toMin)}까지`;
  return `${days} ${time}`;
}
export function siteLine(sites) {
  const n = siteNames(sites);
  return n.length > 4 ? `${n.slice(0, 4).join(', ')} 외 ${n.length - 4}곳` : n.join(', ');
}
export function status(l, now) {
  if (blocksNow(l, now)) { const t = blockedUntil(l, now); return { on: true, text: `${when(t, now)}까지 막힘`, sub: `${left(t - now)} 남음` }; }
  const t = nextStart(l, now);
  return { on: false, text: t ? `${when(t, now)}부터 막힘` : '이번 기간의 막는 시간이 끝남', sub: '지금은 열려 있음' };
}
