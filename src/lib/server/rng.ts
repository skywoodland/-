/**
 * 시드 난수 (코스 생성의 다양성 + 재현). 서버 전용.
 *
 * - 시드 = userId + 날짜 + 다시 만들기 횟수. 같은 시드면 검색어·후보 순서가 똑같이 나와서 로그의 시드로 재현할 수 있어요
 * - 단계마다 `rngFor(seed, "search")`처럼 따로 뽑아 써요. 한 단계에서 난수를 더 쓰거나 덜 써도 다른 단계 결과가 흔들리지 않게
 */

/** 0 이상 1 미만의 난수를 돌려주는 함수 */
export type Rng = () => number;

/** 문자열 → 32비트 정수 (FNV-1a + 섞기) */
export function hashSeed(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return h >>> 0;
}

/** mulberry32: 작고 빠른 32비트 시드 난수 */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 시드 문자열 + 단계 이름으로 난수 함수 */
export function rngFor(seed: string, stage = ""): Rng {
  return mulberry32(hashSeed(stage ? `${seed}#${stage}` : seed));
}

/** 한국 시간 기준 오늘 날짜 "YYYY-MM-DD" */
export function kstDate(now = Date.now()) {
  return new Date(now + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

/**
 * 코스 생성 시드: "userId|날짜|다시 만들기 횟수".
 * 횟수가 없으면(화면이 안 보냄) 무작위 값을 넣어 매번 다르게 나오게 해요. 어느 쪽이든 로그에 남기면 재현돼요.
 */
export function courseSeed(input: { userId?: string; date?: string; attempt?: number }) {
  const attempt = Number.isInteger(input.attempt) ? String(input.attempt) : `r${Math.floor(Math.random() * 1e9).toString(36)}`;
  return `${input.userId || "anon"}|${input.date || kstDate()}|${attempt}`;
}

/** 목록에서 하나 (빈 목록이면 undefined) */
export function pickOne<T>(list: readonly T[], rng: Rng): T {
  return list[Math.floor(rng() * list.length)];
}

/** 피셔-예이츠 셔플 (새 배열) */
export function shuffle<T>(list: readonly T[], rng: Rng): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * 가중치 셔플 (Efraimidis–Spirakis): 가중치가 클수록 앞에 올 확률이 높아요.
 * 가중치 0 이하는 맨 뒤로 (원래 순서 유지).
 */
export function weightedShuffle<T>(list: readonly T[], weight: (item: T, index: number) => number, rng: Rng): T[] {
  const keyed = list.map((item, i) => {
    const w = weight(item, i);
    // u^(1/w) 대신 log(u)/w로 비교 (같은 순서, 언더플로 없음)
    const key = w > 0 ? Math.log(Math.max(rng(), 1e-12)) / w : -Infinity;
    return { item, key, i };
  });
  keyed.sort((a, b) => b.key - a.key || a.i - b.i);
  return keyed.map((k) => k.item);
}

/** 가중치 비복원 샘플링 k개 */
export function weightedSample<T>(list: readonly T[], k: number, weight: (item: T, index: number) => number, rng: Rng): T[] {
  return weightedShuffle(list, weight, rng).slice(0, Math.max(0, k));
}

/**
 * 검색 순위 가중치: 1위 1, 3위 0.5, 9위 0.2, 45위 약 0.04.
 * 앞 순위가 여전히 잘 뽑히지만, 뒤 순위도 가끔 앞으로 올라와요
 */
export const rankWeight = (index: number) => 1 / (1 + index / 2);
