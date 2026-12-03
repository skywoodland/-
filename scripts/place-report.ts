/**
 * 장소 행동 리포트 (2026-12-03, 행동 기반 보정 3단계)
 *
 * PlaceFeedback 집계(장소 단위, 사람 정보 없음)를 읽어 아래를 출력해요.
 *  ① 바꾸기 비율 높은 장소 상위 (노출이 --min 이상인 곳, 베이지안 보정 비율 순) + 지금 행동 점수
 *  ② 분류별 · ③ 지역별 바꾸기 비율 상위
 *  ④ 노출 쏠림: 최근 7일 노출(감쇠) 상위 + 상위 10곳 비중 + 지금 노출 패널티
 *
 * 실행 (프로젝트 폴더에서, .env의 DATABASE_URL 사용):
 *   npx vite-node --config vitest.config.ts scripts/place-report.ts -- --min 5 --top 15 [--region 성수] [--json out.json]
 *
 * userId·코스 id는 읽지도 출력하지도 않아요. 표가 없으면(supabase-upgrade-10.sql 전) 안내만 하고 끝나요.
 */
import { existsSync, writeFileSync } from "node:fs";
import { BEHAVIOR, behaviorPart, exposurePenalty, type FeedbackStat } from "@/lib/server/score";
import { decayRecent } from "@/lib/server/placeEvents";

const argv = process.argv.slice(2);
const opt = (name: string, dflt: string) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : dflt;
};
const MIN = Number(opt("min", "5"));
const TOP = Number(opt("top", "15"));
const REGION = opt("region", "");
const JSON_OUT = opt("json", "");

interface Row extends FeedbackStat {
  id: string;
  name: string;
  category: string;
  region: string;
  /** 베이지안 보정 바꾸기 비율 (빼기는 절반 무게) */
  swapRate: number;
  keepRate: number;
  avgRating?: number;
  behavior: number;
  exposure: number;
}

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const pad = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s.padEnd(n));
/** "음식점 > 양식 > 이탈리안" → "양식", "문화,예술 > 문화시설 > 미술관" → "문화시설" */
const categoryOf = (c: string) => {
  const parts = c.split(">").map((x) => x.trim()).filter(Boolean);
  return parts[1] ?? parts[0] ?? "(분류 없음)";
};
/** "성수동, 강남역" → "성수동" (첫 지역) */
const regionOf = (r: string) => r.split(",")[0]?.trim() || "(지역 없음)";
const swapRateOf = (f: FeedbackStat) =>
  (f.swapped + BEHAVIOR.removedWeight * f.removed + BEHAVIOR.prior * BEHAVIOR.swapPrior) / (f.shown + BEHAVIOR.prior);

function group(rows: Row[], keyOf: (r: Row) => string) {
  const m = new Map<string, { key: string; places: number; shown: number; swapped: number; removed: number; kept: number }>();
  for (const r of rows) {
    const k = keyOf(r);
    const g = m.get(k) ?? { key: k, places: 0, shown: 0, swapped: 0, removed: 0, kept: 0 };
    g.places++;
    g.shown += r.shown;
    g.swapped += r.swapped;
    g.removed += r.removed;
    g.kept += r.kept;
    m.set(k, g);
  }
  return [...m.values()]
    .filter((g) => g.shown >= MIN)
    .map((g) => ({ ...g, rate: (g.swapped + BEHAVIOR.removedWeight * g.removed) / g.shown }))
    .sort((a, b) => b.rate - a.rate);
}

async function main() {
  for (const f of [".env.local", ".env"]) {
    if (process.env.DATABASE_URL || !existsSync(f)) continue;
    try {
      (process as unknown as { loadEnvFile?: (p: string) => void }).loadEnvFile?.(f);
    } catch {
      /* 무시 */
    }
  }
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL이 없어요 (.env.local 또는 .env를 확인해 주세요)");
    process.exit(1);
  }
  const { db } = await import("@/lib/server/db");
  let raw;
  try {
    raw = await db().placeFeedback.findMany({
      where: REGION ? { region: { contains: REGION } } : undefined,
      // 사람 정보는 이 표에 없어요. 그래도 필요한 칸만
      select: {
        id: true, name: true, category: true, region: true, shownCount: true, keptCount: true, swappedCount: true, removedCount: true,
        wonCount: true, verifiedCount: true, ratingSum: true, ratingCount: true, recentShown7d: true, recentAt: true,
      },
    });
  } catch (e) {
    console.error("PlaceFeedback 표를 읽지 못했어요. prisma/supabase-upgrade-10.sql을 실행했는지 확인해 주세요.", e instanceof Error ? e.message : e);
    process.exit(1);
  }
  const now = Date.now();
  const rows: Row[] = raw.map((r) => {
    const f: FeedbackStat = {
      shown: r.shownCount,
      kept: r.keptCount,
      swapped: r.swappedCount,
      removed: r.removedCount,
      won: r.wonCount,
      verified: r.verifiedCount,
      ratingSum: r.ratingSum,
      ratingCount: r.ratingCount,
      recentShown7d: decayRecent(r.recentShown7d, r.recentAt.getTime(), now),
    };
    return {
      ...f,
      id: r.id,
      name: r.name ?? `(이름 없음 ${r.id})`,
      category: r.category ?? "",
      region: r.region ?? "",
      swapRate: swapRateOf(f),
      keepRate: f.shown ? f.kept / f.shown : 0,
      ...(f.ratingCount ? { avgRating: f.ratingSum / f.ratingCount } : {}),
      behavior: behaviorPart(f),
      exposure: exposurePenalty(f),
    };
  });

  const totalShown = rows.reduce((a, r) => a + r.shown, 0);
  console.log(`\n=== 장소 행동 리포트${REGION ? ` (지역: ${REGION})` : ""} ===`);
  console.log(`장소 ${rows.length}곳 · 누적 노출 ${totalShown} · 바꿈 ${rows.reduce((a, r) => a + r.swapped, 0)} · 뺌 ${rows.reduce((a, r) => a + r.removed, 0)} · 남김 ${rows.reduce((a, r) => a + r.kept, 0)} · 우승 ${rows.reduce((a, r) => a + r.won, 0)} · 인증 ${rows.reduce((a, r) => a + r.verified, 0)} · 별점 ${rows.reduce((a, r) => a + r.ratingCount, 0)}개`);
  if (!rows.length) return console.log("아직 기록이 없어요.");

  console.log(`\n① 바꾸기 비율 높은 장소 (노출 ${MIN}회 이상, 비율은 가상 표본 ${BEHAVIOR.prior}개로 보정)`);
  const bySwap = rows.filter((r) => r.shown >= MIN).sort((a, b) => b.swapRate - a.swapRate).slice(0, TOP);
  if (!bySwap.length) console.log("   (해당 없음)");
  for (const r of bySwap) {
    console.log(
      `   ${pad(r.name, 22)} ${pad(categoryOf(r.category), 8)} ${pad(regionOf(r.region), 8)} 노출 ${String(r.shown).padStart(4)} · 바꿈 ${r.swapped} · 뺌 ${r.removed} · 보정 ${pct(r.swapRate)} · 행동 점수 ${r.behavior.toFixed(3)}`,
    );
  }

  for (const [title, keyOf] of [
    ["② 분류별 바꾸기 비율", (r: Row) => categoryOf(r.category)],
    ["③ 지역별 바꾸기 비율", (r: Row) => regionOf(r.region)],
  ] as const) {
    console.log(`\n${title} (노출 ${MIN}회 이상, 빼기는 절반 무게)`);
    const gs = group(rows, keyOf).slice(0, TOP);
    if (!gs.length) console.log("   (해당 없음)");
    for (const g of gs) console.log(`   ${pad(g.key, 14)} 장소 ${String(g.places).padStart(3)}곳 · 노출 ${String(g.shown).padStart(5)} · 바꿈 ${g.swapped} · 뺌 ${g.removed} · ${pct(g.rate)} · 남김 ${pct(g.kept / g.shown)}`);
  }

  const recent = [...rows].sort((a, b) => b.recentShown7d - a.recentShown7d);
  const recentSum = recent.reduce((a, r) => a + r.recentShown7d, 0);
  const top10 = recent.slice(0, 10).reduce((a, r) => a + r.recentShown7d, 0);
  console.log(`\n④ 노출 쏠림 (최근 7일, 감쇠) — 상위 10곳 비중 ${recentSum ? pct(top10 / recentSum) : "n/a"} · 패널티는 ${BEHAVIOR.exposureFree}회 넘으면 회당 ${BEHAVIOR.exposurePer}, 최대 ${BEHAVIOR.exposureMax}`);
  for (const r of recent.slice(0, TOP).filter((r) => r.recentShown7d >= 0.5)) {
    console.log(`   ${pad(r.name, 22)} ${pad(categoryOf(r.category), 8)} ${pad(regionOf(r.region), 8)} 최근 ${r.recentShown7d.toFixed(1).padStart(5)} · 누적 ${r.shown} · 패널티 ${r.exposure.toFixed(3)}`);
  }

  if (JSON_OUT) {
    writeFileSync(JSON_OUT, JSON.stringify({ at: new Date(now).toISOString(), region: REGION || undefined, places: rows }, null, 2));
    console.log(`\n저장: ${JSON_OUT}`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => setTimeout(() => process.exit(), 50));
