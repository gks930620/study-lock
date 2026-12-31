import { TIME_URLS } from '../config.js';

/** 인터넷의 시각과 컴퓨터 시계의 차이. 어디에도 닿지 않으면 null */
export async function netTime() {
  for (const url of TIME_URLS) {
    try {
      const sent = Date.now();
      const res = await fetch(url, { method: 'HEAD', cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(8000) });
      const got = Date.now();
      const there = Date.parse(res.headers.get('date'));
      // Date 값은 초 단위로 잘려 있어 평균 0.5초를 더한다.
      if (Number.isFinite(there)) return { skew: there + 500 - Math.round((sent + got) / 2), at: got };
    } catch { /* 다음 주소로 */ }
  }
  return null;
}
