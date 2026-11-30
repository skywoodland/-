import type { Course, Profile, StopPhoto, User } from "@/generated/prisma/client";
import type { CourseDetail, EditorStop, FeedCourse, StopPhotoData, StoredTag } from "@/lib/types";

type Row = Course & { user: Pick<User, "nickname">; profile: Pick<Profile, "emoji" | "name" | "tasteCards"> | null };

export const feedInclude = {
  user: { select: { nickname: true } },
  profile: { select: { emoji: true, name: true, tasteCards: true } },
} as const;

function stopsOf(c: Course) {
  return (Array.isArray(c.spots) ? c.spots : []) as unknown as EditorStop[];
}

export function toFeed(c: Row, likedByMe: boolean): FeedCourse {
  const stops = stopsOf(c);
  return {
    id: c.id,
    title: c.title,
    region: c.region,
    summary: c.summary ?? undefined,
    verified: c.isVerified,
    likes: c.likesCount,
    saves: c.savesCount,
    comments: c.commentsCount,
    likedByMe,
    coverPhotoUrl: c.coverPhotoUrl ?? undefined,
    publishedAt: (c.publishedAt ?? c.createdAt).toISOString(),
    author: {
      nickname: c.user.nickname ?? "알 수 없음",
      profile:
        c.showTasteCards && c.profile
          ? { emoji: c.profile.emoji, name: c.profile.name, tasteCardIds: (c.profile.tasteCards as string[]) ?? [] }
          : undefined,
    },
    points: stops.map((s) => {
      const p = s.options[s.selected];
      return { name: p.name, emoji: p.emoji, x: p.x, y: p.y };
    }),
  };
}

export function toPhoto(p: StopPhoto): StopPhotoData {
  return {
    stopIndex: p.stopIndex,
    placeId: p.placeId,
    placeName: p.placeName,
    photoUrl: p.photoUrl,
    tags: (Array.isArray(p.tags) ? p.tags : []) as unknown as StoredTag[],
    bookingProvider: (p.bookingProvider as StopPhotoData["bookingProvider"]) ?? undefined,
    bookingUrl: p.bookingUrl ?? undefined,
  };
}

export function toDetail(
  c: Row & { photos: StopPhoto[] },
  o: { likedByMe: boolean; isMine: boolean; comments: CourseDetail["commentList"] },
): CourseDetail {
  const stops = stopsOf(c);
  return {
    ...toFeed(c, o.likedByMe),
    isMine: o.isMine,
    published: c.isPublic,
    showTasteCards: c.showTasteCards,
    day: c.dayOfWeek,
    timeSlot: c.timeSlot,
    startMin: c.startMin,
    stops: stops.map((s) => ({ place: s.options[s.selected], duration: s.duration })),
    photos: c.photos.map(toPhoto).sort((a, b) => a.stopIndex - b.stopIndex),
    commentList: o.comments,
  };
}
