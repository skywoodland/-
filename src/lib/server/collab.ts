/**
 * 함께 보는 코스 (2026-12-04, supabase-upgrade-13.sql). 서버 전용.
 * - 코스 주인이 공유 링크 권한을 정해요: 보기만(투표 가능) / 함께 편집
 * - 링크로 들어와 [함께 보기]를 누른 사람은 CourseMember가 되어 내 코스 목록에 같이 보여요
 * - 권한은 늘 지금 링크 설정(CourseShare.linkRole)을 따라요. 주인이 '보기만'으로 바꾸면 바로 편집이 막혀요
 * - 표가 없는 DB(13단계 전)에서도 앱이 멈추지 않게 모든 읽기는 실패하면 기본값이에요
 */
import { db } from "./db";
import { validShareToken } from "./share";
import type { CollabActivity, CollabMember, CollabRole, CollabVotes, EditorStop } from "@/lib/types";

export const MAX_MEMBERS = 20;

export interface ShareSettings {
  linkRole: "view" | "edit";
  allowVotes: boolean;
  ownerNotify: boolean;
  ownerSeenAt: Date;
}

const DEFAULT_SETTINGS = (): ShareSettings => ({ linkRole: "view", allowVotes: true, ownerNotify: true, ownerSeenAt: new Date(0) });

let readyCache: { ok: boolean; at: number } | null = null;

/** 13단계 표가 있는지 (1분 기억) */
export async function collabReady(): Promise<boolean> {
  if (readyCache && Date.now() - readyCache.at < 60_000) return readyCache.ok;
  let ok = false;
  try {
    await db().courseShare.findFirst({ select: { courseId: true } });
    ok = true;
  } catch {
    ok = false;
  }
  readyCache = { ok, at: Date.now() };
  return ok;
}

export async function readShareSettings(courseId: string): Promise<ShareSettings> {
  try {
    const r = await db().courseShare.findUnique({ where: { courseId } });
    return r ? { linkRole: r.linkRole === "edit" ? "edit" : "view", allowVotes: r.allowVotes, ownerNotify: r.ownerNotify, ownerSeenAt: r.ownerSeenAt } : DEFAULT_SETTINGS();
  } catch {
    return DEFAULT_SETTINGS();
  }
}

async function readMember(courseId: string, userId: string | null) {
  if (!userId) return null;
  try {
    return await db().courseMember.findUnique({ where: { courseId_userId: { courseId, userId } } });
  } catch {
    return null;
  }
}

/**
 * 이 사람이 코스에 대해 가진 권한.
 * owner = 주인 · edit/view = 함께 보는 사람(지금 링크 설정 기준) · link = 공유 링크로만 연 사람(아직 안 들어옴) · null = 없음
 */
export async function courseAccess(
  course: { id: string; userId: string },
  userId: string | null,
  token?: string | null,
): Promise<{ role: CollabRole | "link" | null; settings: ShareSettings; member: Awaited<ReturnType<typeof readMember>> }> {
  const settings = await readShareSettings(course.id);
  if (userId && course.userId === userId) return { role: "owner", settings, member: null };
  const member = await readMember(course.id, userId);
  if (member) return { role: settings.linkRole, settings, member };
  if (token && validShareToken(course.id, token)) return { role: "link", settings, member: null };
  return { role: null, settings, member: null };
}

/** 편집할 수 있는 코스인지 (주인 또는 '함께 편집' 링크로 들어온 사람) */
export async function canEditCourse(courseId: string, userId: string) {
  const c = await db().course.findUnique({ where: { id: courseId }, select: { id: true, userId: true, spots: true, region: true, title: true } });
  if (!c) return null;
  if (c.userId === userId) return { course: c, role: "owner" as const };
  const { role } = await courseAccess(c, userId);
  return role === "edit" ? { course: c, role } : null;
}

/** 활동 기록 (알림). 같은 사람의 편집은 10분 안이면 한 줄로 합쳐요. 표가 없으면 조용히 건너뛰어요 */
export async function logActivity(courseId: string, userId: string, type: "join" | "edit" | "vote", text: string) {
  try {
    const prisma = db();
    // 함께 보는 사람이 없으면 남길 필요가 없어요 (혼자 고치는 코스)
    const members = await prisma.courseMember.count({ where: { courseId } });
    if (!members) return;
    if (type === "edit" || type === "vote") {
      const recent = await prisma.courseActivity.findFirst({
        where: { courseId, userId, type, createdAt: { gte: new Date(Date.now() - 10 * 60_000) } },
        orderBy: { createdAt: "desc" },
      });
      if (recent) {
        await prisma.courseActivity.update({ where: { id: recent.id }, data: { text, createdAt: new Date() } });
        return;
      }
    }
    await prisma.courseActivity.create({ data: { courseId, userId, type, text: text.slice(0, 120) } });
  } catch (e) {
    console.warn("[collab] 활동 기록 실패", e instanceof Error ? e.message : e);
  }
}

/** 편집 전후를 비교한 한 줄 (알림 문구) */
export function describeEdit(prev: EditorStop[] | null, next: EditorStop[] | null, other: { title?: string; day?: string; startMin?: number }) {
  const name = (s: EditorStop) => s.options?.[s.selected]?.name ?? "";
  if (prev && next) {
    const before = new Map(prev.map((s) => [s.key, name(s)]));
    const after = new Map(next.map((s) => [s.key, name(s)]));
    const added = next.filter((s) => !before.has(s.key)).map(name);
    const removed = prev.filter((s) => !after.has(s.key)).map(name);
    const swapped = next.filter((s) => before.has(s.key) && before.get(s.key) !== name(s)).map(name);
    if (swapped.length) return `'${swapped[0]}'(으)로 바꿨어요${swapped.length > 1 ? ` 외 ${swapped.length - 1}곳` : ""}`;
    if (added.length) return `'${added[0]}'을(를) 넣었어요${added.length > 1 ? ` 외 ${added.length - 1}곳` : ""}`;
    if (removed.length) return `'${removed[0]}'을(를) 뺐어요${removed.length > 1 ? ` 외 ${removed.length - 1}곳` : ""}`;
    const order = prev.map((s) => s.key).join() !== next.map((s) => s.key).join();
    if (order) return "장소 순서를 바꿨어요";
    return "시간·메모를 고쳤어요";
  }
  if (other.title) return `제목을 '${other.title}'(으)로 바꿨어요`;
  if (other.day) return `요일을 ${other.day}요일로 바꿨어요`;
  if (typeof other.startMin === "number") return "시작 시각을 바꿨어요";
  return "코스를 고쳤어요";
}

/** 장소별 투표 집계 (+ 내가 한 투표) */
export async function readVotes(courseId: string, me: string | null): Promise<CollabVotes> {
  try {
    const rows = await db().courseVote.findMany({ where: { courseId }, include: { user: { select: { nickname: true } } } });
    const out: CollabVotes = {};
    for (const r of rows) {
      const v = (out[r.stopKey] ??= { up: 0, down: 0, mine: 0, upBy: [], downBy: [] });
      const nick = r.user.nickname ?? "알 수 없음";
      if (r.value > 0) {
        v.up++;
        v.upBy.push(nick);
      } else {
        v.down++;
        v.downBy.push(nick);
      }
      if (r.userId === me) v.mine = r.value > 0 ? 1 : -1;
    }
    return out;
  } catch {
    return {};
  }
}

export async function readMembers(course: { id: string; userId: string }): Promise<CollabMember[]> {
  const prisma = db();
  const [owner, members, settings] = await Promise.all([
    prisma.user.findUnique({ where: { id: course.userId }, select: { id: true, nickname: true } }),
    prisma.courseMember.findMany({ where: { courseId: course.id }, include: { user: { select: { nickname: true } } }, orderBy: { createdAt: "asc" } }).catch(() => []),
    readShareSettings(course.id),
  ]);
  return [
    { userId: course.userId, nickname: owner?.nickname ?? "주인", role: "owner" as const },
    ...members.map((m) => ({ userId: m.userId, nickname: m.user.nickname ?? "알 수 없음", role: settings.linkRole })),
  ];
}

export async function readActivity(courseId: string, me: string, seenAt: Date): Promise<CollabActivity[]> {
  try {
    const rows = await db().courseActivity.findMany({ where: { courseId }, orderBy: { createdAt: "desc" }, take: 30 });
    const users = await db().user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.userId))] } }, select: { id: true, nickname: true } });
    const nick = new Map(users.map((u) => [u.id, u.nickname ?? "알 수 없음"]));
    return rows.map((r) => ({
      id: r.id,
      type: r.type as CollabActivity["type"],
      text: r.text,
      nickname: r.userId === me ? "나" : (nick.get(r.userId) ?? "알 수 없음"),
      mine: r.userId === me,
      createdAt: r.createdAt.toISOString(),
      unread: r.userId !== me && r.createdAt > seenAt,
    }));
  } catch {
    return [];
  }
}

/** 내 코스 목록용: 내가 주인이거나 함께 보는 코스마다 함께 보는 사람 수·안 읽은 활동 수 */
export async function sharedSummaries(userId: string, ownCourseIds: string[]) {
  const out = new Map<string, { members: number; unread: number; notify: boolean }>();
  try {
    const prisma = db();
    const [memberships, ownShares, counts] = await Promise.all([
      prisma.courseMember.findMany({ where: { userId } }),
      prisma.courseShare.findMany({ where: { courseId: { in: ownCourseIds } } }),
      prisma.courseMember.groupBy({ by: ["courseId"], where: { course: { OR: [{ userId }, { members: { some: { userId } } }] } }, _count: { _all: true } }),
    ]);
    const memberCount = new Map(counts.map((c) => [c.courseId, c._count._all]));
    const seen = new Map<string, { at: Date; notify: boolean }>();
    for (const m of memberships) seen.set(m.courseId, { at: m.seenAt, notify: m.notify });
    for (const s of ownShares) if (memberCount.get(s.courseId)) seen.set(s.courseId, { at: s.ownerSeenAt, notify: s.ownerNotify });
    for (const id of ownCourseIds) if (memberCount.get(id) && !seen.has(id)) seen.set(id, { at: new Date(0), notify: true });
    await Promise.all(
      [...seen].map(async ([courseId, s]) => {
        const unread = s.notify
          ? await prisma.courseActivity.count({ where: { courseId, userId: { not: userId }, createdAt: { gt: s.at } } })
          : 0;
        out.set(courseId, { members: memberCount.get(courseId) ?? 0, unread, notify: s.notify });
      }),
    );
  } catch {
    /* 13단계 전 DB */
  }
  return out;
}

/** 활동을 봤다고 표시 (내 코스 목록의 빨간 점이 꺼져요) */
export async function markSeen(courseId: string, userId: string, role: CollabRole) {
  try {
    if (role === "owner") {
      await db().courseShare.upsert({ where: { courseId }, create: { courseId, ownerSeenAt: new Date() }, update: { ownerSeenAt: new Date() } });
    } else {
      await db().courseMember.update({ where: { courseId_userId: { courseId, userId } }, data: { seenAt: new Date() } });
    }
  } catch {
    /* 표가 없으면 건너뛰어요 */
  }
}
