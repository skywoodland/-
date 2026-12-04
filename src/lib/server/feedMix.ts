/**
 * 커뮤니티 '둘러보기' 순서 (2026-12-04)
 *
 * 들어올 때마다(새로고침할 때마다) 시드가 바뀌어 맨 위 글이 매번 달라요.
 * 무작위지만 인기(추천·저장·댓글)와 새 글일수록 위에 올 가능성이 높아요 (가중 무작위 순서, Efraimidis–Spirakis).
 * 글마다 난수를 `시드|글 id`로 정해서, 그사이 새 글이 올라와도 [더 보기](cursor)로 이어 볼 때 순서가 흔들리지 않아요.
 */
import { hashSeed } from "./rng";

const DAY = 86400_000;

export interface MixInput {
  id: string;
  /** 추천·좋아요 + 저장 + 댓글 같은 인기 신호 */
  popularity: number;
  /** 올린 시각 */
  at: Date;
}

/** 무게: 인기 log 보정 × 새 글 가산(열흘 지나면 거의 사라짐) */
export function mixWeight({ popularity, at }: Pick<MixInput, "popularity" | "at">, now = Date.now()) {
  const ageDays = Math.max(0, (now - at.getTime()) / DAY);
  return (1 + Math.log1p(Math.max(0, popularity))) * (1 + 2 * Math.exp(-ageDays / 10));
}

export function cleanSeed(v: string | null) {
  return (v ?? "").replace(/[^a-z0-9]/gi, "").slice(0, 16) || "default";
}

/** 시드로 가중 무작위 순서를 만들어요 (원본은 그대로) */
export function mixOrder<T>(rows: T[], seed: string, input: (r: T) => MixInput): T[] {
  const now = Date.now();
  return rows
    .map((r) => {
      const m = input(r);
      const u = (hashSeed(`${seed}|${m.id}`) + 0.5) / 4294967296;
      return { r, k: -Math.log(u) / mixWeight(m, now) };
    })
    .sort((a, b) => a.k - b.k)
    .map((o) => o.r);
}
