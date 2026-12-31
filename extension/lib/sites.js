export const PRESETS = [
  ['유튜브', ['youtube.com', 'youtu.be']],
  ['인스타그램', ['instagram.com']],
  ['틱톡', ['tiktok.com']],
  ['X(트위터)', ['x.com', 'twitter.com']],
  ['페이스북', ['facebook.com']],
  ['넷플릭스', ['netflix.com']],
  ['티빙', ['tving.com']],
  ['치지직', ['chzzk.naver.com']],
  ['SOOP', ['sooplive.co.kr', 'sooplive.com']],
  ['트위치', ['twitch.tv']],
  ['디시인사이드', ['dcinside.com', 'dcinside.co.kr']],
  ['에펨코리아', ['fmkorea.com']],
  ['네이버 웹툰', ['comic.naver.com']],
  ['카카오페이지', ['page.kakao.com', 'webtoon.kakao.com']],
  ['디스코드', ['discord.com']],
  ['로블록스', ['roblox.com']],
];
const TOO_WIDE = new Set(['co.kr', 'or.kr', 'go.kr', 'ac.kr', 'ne.kr', 're.kr', 'pe.kr', 'hs.kr', 'ms.kr', 'es.kr', 'co.jp', 'co.uk', 'com.cn']);

/** 주소나 도메인을 막을 도메인으로. 못 쓰는 값이면 null */
export function toDomain(text) {
  const t = text.trim();
  if (!t || /\s/.test(t)) return null;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `https://${t}`);
    if (!/^https?:$/.test(u.protocol)) return null;
    const host = u.hostname.replace(/^(www|m)\.(?=.+\.)/, '').replace(/\.$/, '');
    return /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(host) && !TOO_WIDE.has(host) ? host : null;
  } catch { return null; }
}

export const matches = (host, domain) => host === domain || host.endsWith(`.${domain}`);

/** 도메인 목록을 사람이 읽는 이름으로 */
export function siteNames(sites) {
  const left = new Set(sites), names = [];
  for (const [name, domains] of PRESETS) {
    if (domains.every((d) => left.has(d))) { names.push(name); domains.forEach((d) => left.delete(d)); }
  }
  return [...names, ...left];
}
