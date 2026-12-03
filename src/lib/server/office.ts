/**
 * 직장인 점심 커뮤니티 서버 로직 (prisma/supabase-upgrade-11.sql)
 * - 글 위치는 가게 좌표, 피드는 기준 위치(내 직장·내 위치·고른 동네) 반경 안
 * - 모아보기(OfficePlace)는 글을 쓰거나 지울 때 장소마다 다시 세고, AI 요약은 글이 쌓이면 다시 써요
 * 서버 전용.
 */
import { Prisma } from "@/generated/prisma/client";
import { haversineMeters } from "@/lib/itinerary";
import {
  MIN_PLACE_POSTS,
  OFFICE_TIP_MAX,
  OFFICE_CATEGORIES,
  authorLabel,
  autoOfficeTitle,
  chipOfOffice,
  cleanOfficeMeta,
  officeCategoryOf,
  officeKindOf,
  type OfficeCategory,
  type OfficeKind,
  type OfficeMeta,
  type OfficePlaceDto,
  type OfficePostDto,
} from "@/lib/office";
import { OFFICIAL_LUNCH_AUTHOR, officialLunchLabel, officialLunchOf } from "@/lib/officialOffice";
import { askQuickJson, aiProviders } from "./ai";
import { db } from "./db";
import { NextResponse } from "next/server";
import { keyword, type KakaoPlace } from "./kakao";

/** 11단계 SQL을 아직 안 돌린 DB (표가 없음) */
export function isMissingTable(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  return /does not exist|P2021|relation .* does not exist/i.test(msg);
}

export function notReady() {
  return NextResponse.json({ error: "직장인 점심 커뮤니티를 준비하고 있어요. 조금만 기다려 주세요", code: "OFFICE_NOT_READY" }, { status: 503 });
}

/** 표가 없으면 "준비 중"으로, 그 밖의 오류는 위로 (withUser·호출한 곳이 처리) */
export async function officeGuard(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (e) {
    if (isMissingTable(e)) {
      console.warn("[office] 표가 없어요 (prisma/supabase-upgrade-11.sql 실행 필요)");
      return notReady();
    }
    throw e;
  }
}

/** 좌표 반경을 감싸는 위도·경도 상자 (DB에서 먼저 거르고, 정확한 거리는 그다음에) */
export function boxWhere(x: number, y: number, radiusM: number) {
  const dLat = radiusM / 111_000;
  const dLng = radiusM / (111_000 * Math.cos((y * Math.PI) / 180));
  return { lat: { gte: y - dLat, lte: y + dLat }, lng: { gte: x - dLng, lte: x + dLng } };
}

export function parseCenter(q: URLSearchParams): { x: number; y: number } | null {
  const x = Number(q.get("x"));
  const y = Number(q.get("y"));
  return x >= 124 && x <= 132 && y >= 33 && y <= 39 ? { x, y } : null;
}

export function parseRadius(q: URLSearchParams) {
  const r = Number(q.get("r"));
  return r === 500 || r === 2000 ? r : 1000;
}

/* ---------- 장소 확인 ---------- */

export interface VerifiedPlace {
  id: string;
  name: string;
  kind: OfficeKind;
  category: OfficeCategory;
  categoryName: string;
  address: string;
  x: number;
  y: number;
}

/**
 * 화면에서 고른 가게가 실제 카카오 장소인지, 식당·카페인지 확인해요.
 * 카카오는 id로 바로 찾는 API가 없어서, 그 좌표 근처에서 이름으로 찾아 id가 같은 곳을 써요.
 */
export async function verifyOfficePlace(p: { id: string; name: string; x: number; y: number }): Promise<VerifiedPlace | string> {
  const key = process.env.KAKAO_REST_API_KEY;
  if (!key) return "KAKAO_REST_API_KEY가 설정되지 않았어요";
  const id = p.id.replace(/^kakao-/, "");
  let found: KakaoPlace | undefined;
  try {
    const near = await keyword(key, p.name, { size: 15, x: p.x, y: p.y, radius: 300, sort: "distance" });
    found = near.find((k) => k.id === id);
  } catch {
    return "카카오맵에서 가게를 확인하지 못했어요. 잠시 뒤 다시 시도해 주세요";
  }
  if (!found) return "카카오맵에서 이 가게를 찾지 못했어요. 목록에서 다시 골라 주세요";
  const kind = officeKindOf(found.groupCode, found.categoryName);
  if (!kind) return "식당과 카페만 추천할 수 있어요";
  return {
    id: found.id,
    name: found.name,
    kind,
    category: officeCategoryOf(kind, found.categoryName),
    categoryName: found.categoryName,
    address: found.address,
    x: found.x,
    y: found.y,
  };
}

/* ---------- 글 ---------- */

export const postInclude = {
  user: { select: { nickname: true, workplace: { select: { showCompany: true, companyName: true, areaName: true } } } },
} satisfies Prisma.OfficePostInclude;
// meta는 기본 조회에서 빠져 있어요 (db.ts omit)
type PostRow = Omit<Prisma.OfficePostGetPayload<{ include: typeof postInclude }>, "meta">;

const asCategory = (c: string): OfficeCategory => ((OFFICE_CATEGORIES as readonly string[]).includes(c) ? (c as OfficeCategory) : "기타");
const asKind = (k: string): OfficeKind => (k === "cafe" ? "cafe" : "restaurant");

/** 글 하나에 붙는 것들 (12단계 SQL 전이면 비어 있어요) */
export interface PostExtras {
  liked: Set<string>;
  metas: Map<string, OfficeMeta>;
  comments: Map<string, number>;
  saves: Map<string, number>;
  saved: Set<string>;
}

export function toPostDto(r: PostRow, viewerId: string | null, x: Partial<PostExtras> = {}, center?: { x: number; y: number } | null): OfficePostDto {
  const kind = asKind(r.placeKind);
  const tags = r.tags.filter((t) => chipOfOffice(kind, t));
  const meta = x.metas?.get(r.id) ?? {};
  const editor = officialLunchOf(r.id);
  return {
    id: r.id,
    title: meta.title || autoOfficeTitle(kind, tags, r.placeName),
    meta,
    place: { id: r.placeId, name: r.placeName, kind, category: asCategory(r.category), address: r.address, x: r.lng, y: r.lat },
    tags,
    tip: r.tip,
    photos: r.photos,
    likes: r.likesCount,
    likedByMe: !!x.liked?.has(r.id),
    comments: x.comments?.get(r.id) ?? 0,
    saves: x.saves?.get(r.id) ?? 0,
    savedByMe: !!x.saved?.has(r.id),
    mine: !!viewerId && r.userId === viewerId,
    author: editor
      ? { nickname: OFFICIAL_LUNCH_AUTHOR, label: officialLunchLabel(editor) }
      : { nickname: r.user.nickname ?? "직장인", label: authorLabel(r.user.workplace) },
    ...(editor ? { official: true } : {}),
    createdAt: r.createdAt.toISOString(),
    ...(center ? { distance: haversineMeters(center, { x: r.lng, y: r.lat }) } : {}),
  };
}

/** 소개글: 줄바꿈은 두 줄까지 살리고 300자 */
export function cleanOfficeBody(v: unknown) {
  if (typeof v !== "string") return "";
  return v
    .replace(/\r/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, OFFICE_TIP_MAX);
}

/** 꾸미기 읽기 (12단계 SQL 전이면 빈 Map) */
export async function readOfficeMetas(ids: string[]): Promise<Map<string, OfficeMeta>> {
  const out = new Map<string, OfficeMeta>();
  if (!ids.length) return out;
  try {
    const rows = await db().officePost.findMany({ where: { id: { in: ids } }, select: { id: true, meta: true } });
    for (const r of rows) if (r.meta) out.set(r.id, cleanOfficeMeta(r.meta));
  } catch {
    // 칸이 아직 없어요
  }
  return out;
}

/** 꾸미기 저장 (12단계 SQL 전이면 false) */
export async function writeOfficeMeta(id: string, meta: OfficeMeta): Promise<boolean> {
  try {
    const value = Object.keys(meta).length ? (meta as Prisma.InputJsonObject) : Prisma.DbNull;
    await db().officePost.update({ where: { id }, data: { meta: value }, select: { id: true } });
    return true;
  } catch (e) {
    console.warn("[office] 꾸미기 저장 실패 (supabase-upgrade-12.sql 실행 필요?)", e instanceof Error ? e.message : e);
    return false;
  }
}

/** 12단계(댓글·저장·꾸미기) 표가 있는지 (서버마다 한 번 확인하고 기억, 없으면 1분 뒤 다시) */
let socialReadyAt: { ok: boolean; at: number } | null = null;
export async function officeSocialReady(): Promise<boolean> {
  if (socialReadyAt && (socialReadyAt.ok || Date.now() - socialReadyAt.at < 60_000)) return socialReadyAt.ok;
  let ok = false;
  try {
    await db().officeSave.findFirst({ select: { id: true } });
    ok = true;
  } catch {
    ok = false;
  }
  socialReadyAt = { ok, at: Date.now() };
  return ok;
}

/** 나도 추천·꾸미기·댓글 수·저장 수·내가 저장했는지를 한 번에 */
export async function postExtras(ids: string[], me: string | null): Promise<PostExtras> {
  const prisma = db();
  const empty: PostExtras = { liked: new Set(), metas: new Map(), comments: new Map(), saves: new Map(), saved: new Set() };
  if (!ids.length) return empty;
  const ready = await officeSocialReady();
  const [liked, metas, social] = await Promise.all([
    me
      ? prisma.officePostLike.findMany({ where: { userId: me, postId: { in: ids } }, select: { postId: true } }).then((l) => new Set(l.map((x) => x.postId)))
      : Promise.resolve(new Set<string>()),
    ready ? readOfficeMetas(ids) : Promise.resolve(new Map<string, OfficeMeta>()),
    ready
      ? Promise.all([
          prisma.officeComment.groupBy({ by: ["postId"], where: { postId: { in: ids } }, _count: { _all: true } }),
          prisma.officeSave.groupBy({ by: ["postId"], where: { postId: { in: ids } }, _count: { _all: true } }),
          me ? prisma.officeSave.findMany({ where: { userId: me, postId: { in: ids } }, select: { postId: true } }) : Promise.resolve([]),
        ]).catch(() => null)
      : Promise.resolve(null),
  ]);
  if (!social) return { ...empty, liked, metas };
  const [c, s, mine] = social;
  return {
    liked,
    metas,
    comments: new Map(c.map((r) => [r.postId, r._count._all])),
    saves: new Map(s.map((r) => [r.postId, r._count._all])),
    saved: new Set(mine.map((r) => r.postId)),
  };
}

/** 목록·상세 공용: 행 → 화면 모양 */
export async function toPostDtos(rows: PostRow[], me: string | null, center?: { x: number; y: number } | null) {
  const x = await postExtras(
    rows.map((r) => r.id),
    me,
  );
  return rows.map((r) => toPostDto(r, me, x, center));
}

/* ---------- 모아보기 집계 ---------- */

/** 장소 하나의 글을 다시 세서 OfficePlace에 저장 (글이 없으면 지워요). 응답 뒤(after)에 불러요 */
export async function refreshOfficePlace(placeId: string) {
  try {
    const prisma = db();
    const posts = await prisma.officePost.findMany({
      where: { placeId, hidden: false },
      select: { placeName: true, placeKind: true, category: true, categoryName: true, address: true, lat: true, lng: true, tags: true, likesCount: true, createdAt: true },
      orderBy: { createdAt: "desc" },
    });
    if (!posts.length) {
      await prisma.officePlace.deleteMany({ where: { id: placeId } });
      return;
    }
    const latest = posts[0];
    const tagCounts: Record<string, number> = {};
    for (const p of posts) for (const t of p.tags) tagCounts[t] = (tagCounts[t] ?? 0) + 1;
    const data = {
      name: latest.placeName,
      placeKind: latest.placeKind,
      category: latest.category,
      categoryName: latest.categoryName,
      address: latest.address,
      lat: latest.lat,
      lng: latest.lng,
      postCount: posts.length,
      likeCount: posts.reduce((a, p) => a + p.likesCount, 0),
      tagCounts,
      updatedAt: new Date(),
    };
    await prisma.officePlace.upsert({ where: { id: placeId }, create: { id: placeId, ...data }, update: data });
  } catch (e) {
    console.warn("[office] 장소 집계 실패", placeId, e instanceof Error ? e.message : e);
  }
}

type PlaceRow = Prisma.OfficePlaceGetPayload<object>;

export function topTagsOf(tagCounts: unknown, kind: OfficeKind): [string, number][] {
  const o = tagCounts && typeof tagCounts === "object" ? (tagCounts as Record<string, unknown>) : {};
  return Object.entries(o)
    .filter(([k, v]) => chipOfOffice(kind, k) && typeof v === "number" && v > 0)
    .map(([k, v]) => [k, v as number] as [string, number])
    .sort((a, b) => b[1] - a[1]);
}

/** AI 요약이 없을 때: 많이 받은 칩으로 한 문장 */
export function fallbackSummary(kind: OfficeKind, top: [string, number][], postCount: number) {
  const labels = top.slice(0, 3).map(([k]) => chipOfOffice(kind, k)?.label).filter(Boolean) as string[];
  if (!labels.length) return null;
  return `직장인 ${postCount}명이 추천했어요. ${labels.join(" · ")}`;
}

export function toPlaceDto(r: PlaceRow, center?: { x: number; y: number } | null): OfficePlaceDto {
  const kind = asKind(r.placeKind);
  const top = topTagsOf(r.tagCounts, kind);
  return {
    id: r.id,
    name: r.name,
    kind,
    category: asCategory(r.category),
    address: r.address,
    x: r.lng,
    y: r.lat,
    postCount: r.postCount,
    likeCount: r.likeCount,
    topTags: top,
    summary: r.aiSummary ?? fallbackSummary(kind, top, r.postCount),
    ...(center ? { distance: haversineMeters(center, { x: r.lng, y: r.lat }) } : {}),
  };
}

const SUMMARY_COOLDOWN_MS = 6 * 3600_000;
const SUMMARY_PER_REQUEST = 4;

/** 요약을 다시 써야 하는 곳: 처음이거나, 새 글이 3개 쌓였거나, 새 글이 있고 6시간이 지났거나 */
export function needsSummary(r: Pick<PlaceRow, "postCount" | "summaryPosts" | "summaryAt" | "aiSummary">, now = Date.now()) {
  if (r.postCount < MIN_PLACE_POSTS) return false;
  if (!r.aiSummary || !r.summaryAt) return true;
  const grown = r.postCount - r.summaryPosts;
  if (grown >= 3) return true;
  return grown !== 0 && now - r.summaryAt.getTime() > SUMMARY_COOLDOWN_MS;
}

const SUMMARY_SYSTEM =
  "너는 직장인 점심 커뮤니티의 편집자야. 실제 직장인들이 남긴 칩 집계와 소개글만 근거로, 점심시간에 이 가게를 고를 때 도움이 되는 요약을 써. 없는 사실(메뉴 이름·가격)을 지어내지 마. 과장·광고 문구 금지. 존댓말 '~요'체. JSON으로만 답해.";

/** 응답 뒤(after)에: 요약이 필요한 곳을 몇 곳만 AI로 다시 써요 (AI가 안 되면 건너뜀 → 화면은 칩 요약) */
export async function refreshSummaries(rows: PlaceRow[]) {
  if (!aiProviders().length) return;
  const targets = rows.filter((r) => needsSummary(r)).slice(0, SUMMARY_PER_REQUEST);
  for (const r of targets) {
    try {
      const prisma = db();
      const kind = asKind(r.placeKind);
      const tips = await prisma.officePost.findMany({
        where: { placeId: r.id, hidden: false, tip: { not: null } },
        select: { tip: true },
        orderBy: { likesCount: "desc" },
        take: 20,
      });
      const tags = topTagsOf(r.tagCounts, kind)
        .slice(0, 8)
        .map(([k, n]) => `${chipOfOffice(kind, k)!.label} ${n}명`)
        .join(", ");
      const prompt = [
        `가게: ${r.name} (${r.categoryName}, ${kind === "cafe" ? "카페" : "식당"})`,
        `추천한 직장인 수: ${r.postCount}명`,
        `칩 집계: ${tags || "없음"}`,
        `직장인들이 쓴 소개글:\n${tips.map((t) => `- ${(t.tip ?? "").replace(/\s+/g, " ").slice(0, 160)}`).join("\n") || "- 없음"}`,
        "",
        '위 내용만 보고 두 문장 이내(80자 안팎)로 요약해. 형식: JSON {"summary": "..."}',
      ].join("\n");
      const out = await askQuickJson<{ summary?: string }>(SUMMARY_SYSTEM, prompt, 9000);
      const summary = typeof out.summary === "string" ? out.summary.trim().slice(0, 140) : "";
      if (!summary) continue;
      await prisma.officePlace.update({ where: { id: r.id }, data: { aiSummary: summary, summaryPosts: r.postCount, summaryAt: new Date() } });
    } catch (e) {
      console.warn("[office] AI 요약 실패", r.id, e instanceof Error ? e.message : e);
    }
  }
}
