import type { Course, Profile, User } from "@/generated/prisma/client";
import type { EditorStop, Me, MyCourse, TasteProfile } from "@/lib/types";

export function toProfile(p: Profile): TasteProfile {
  return { id: p.id, emoji: p.emoji, name: p.name, tasteCardIds: Array.isArray(p.tasteCards) ? (p.tasteCards as string[]) : [] };
}

export function toMyCourse(c: Course): MyCourse {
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
