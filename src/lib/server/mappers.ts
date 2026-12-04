import type { Course, Profile, User } from "@/generated/prisma/client";
import { readStoredTaste, tasteChipIds } from "@/lib/taste";
import type { EditorStop, Me, MyCourse, SharedInfo, TasteProfile } from "@/lib/types";

export function toProfile(p: Profile): TasteProfile {
  const st = readStoredTaste(p.tasteCards);
  return {
    id: p.id,
    emoji: p.emoji,
    name: p.name,
    tasteCardIds: st.legacyCards ?? tasteChipIds(st.taste),
    taste: st.taste,
    avatarUrl: st.avatar?.url,
    avatarKind: st.avatar?.kind ?? "emoji",
    avatarTitle: st.avatar?.title,
    avatarAnimal: st.avatar?.animal,
    avatarKey: st.avatarKey,
  };
}

/** publishMeta는 기본 조회에서 빠져 있어요 (db.ts omit) */
export function toMyCourse(c: Omit<Course, "publishMeta">, shared?: SharedInfo): MyCourse {
  return {
    id: c.id,
    title: c.title,
    region: c.region,
    day: c.dayOfWeek,
    timeSlot: c.timeSlot,
    startMin: c.startMin,
    profileId: c.profileId ?? undefined,
    pinned: c.isPinned,
    createdAt: c.createdAt.toISOString(),
    stops: (Array.isArray(c.spots) ? c.spots : []) as unknown as EditorStop[],
    summary: c.summary ?? undefined,
    source: c.source === "ai" || c.source === "mock" ? c.source : undefined,
    notices: Array.isArray(c.notices) ? (c.notices as string[]) : undefined,
    coverPhotoUrl: c.coverPhotoUrl ?? undefined,
    published: c.isPublic,
    verified: c.isVerified,
    showTasteCards: c.showTasteCards,
    remixedFromId: c.remixedFromId ?? undefined,
    ...(shared ? { shared } : {}),
  };
}

export function toMe(u: User): Me {
  return {
    id: u.id,
    nickname: u.nickname,
    email: u.email,
    image: u.image,
    authProvider: u.authProvider as "kakao" | "naver",
    freeFootprints: u.freeFootprints,
    inviteCode: u.inviteCode,
    termsAgreed: !!u.termsAgreedAt,
    marketingAgreed: u.marketingAgreed,
  };
}
