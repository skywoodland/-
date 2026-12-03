import type { Course, Profile, StopPhoto, User } from "@/generated/prisma/client";
import { readStoredTaste, tasteChipIds } from "@/lib/taste";
import type { CourseDetail, EditorStop, FeedCourse, StopPhotoData, StoredTag } from "@/lib/types";
import { stopStartTimes } from "@/lib/utils";
import { OFFICIAL_AUTHOR, OFFICIAL_SOURCE } from "@/lib/officialCourses";
import { cleanPublishMeta } from "./publishMeta";

type Row = Omit<Course, "publishMeta"> & { user: Pick<User, "nickname">; profile: Pick<Profile, "emoji" | "name" | "tasteCards"> | null };

export const feedInclude = {
  user: { select: { nickname: true } },
  profile: { select: { emoji: true, name: true, tasteCards: true } },
} as const;

/** 피드에 보여 줄 게시자 프로필 (사진 아바타는 S3 주소일 때만 — 임시 저장(DataURL)은 너무 커서 이모지로 대신) */
function publicProfile(p: Pick<Profile, "emoji" | "name" | "tasteCards">) {
  const st = readStoredTaste(p.tasteCards);
  const url = st.avatar?.url;
  return {
    emoji: p.emoji,
    name: p.name,
    tasteCardIds: st.legacyCards ?? tasteChipIds(st.taste),
    avatarUrl: url?.startsWith("https://") ? url : undefined,
  };
}

function stopsOf(c: Omit<Course, "publishMeta">) {
  return (Array.isArray(c.spots) ? c.spots : []) as unknown as EditorStop[];
}

export function toFeed(c: Row, likedByMe: boolean): FeedCourse {
  const stops = stopsOf(c);
  const official = c.source === OFFICIAL_SOURCE;
  return {
    id: c.id,
    title: c.title,
    region: c.region,
    summary: c.summary ?? undefined,
    verified: c.isVerified,
    ...(official ? { official: true } : {}),
    likes: c.likesCount,
    saves: c.savesCount,
    comments: c.commentsCount,
    likedByMe,
    coverPhotoUrl: c.coverPhotoUrl ?? undefined,
    publishedAt: (c.publishedAt ?? c.createdAt).toISOString(),
    author: {
      nickname: official ? OFFICIAL_AUTHOR : (c.user.nickname ?? "알 수 없음"),
      profile:
        c.showTasteCards && c.profile
          ? publicProfile(c.profile)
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
  o: { likedByMe: boolean; isMine: boolean; comments: CourseDetail["commentList"]; meta?: unknown },
): CourseDetail {
  const stops = stopsOf(c);
  // 게시 꾸미기: 공개 항목(시간표·비용·메모)은 게시자가 켠 것만, 별점·한줄평·추가 사진은 그 장소가 그대로일 때만
  const meta = cleanPublishMeta(o.meta, stops.length);
  const show = meta.show ?? { times: true, cost: false, memo: false };
  return {
    ...toFeed(c, o.likedByMe),
    isMine: o.isMine,
    published: c.isPublic,
    showTasteCards: c.showTasteCards,
    day: c.dayOfWeek,
    timeSlot: c.timeSlot,
    startMin: c.startMin,
    stops: stops.map((s, i) => {
      const place = s.options[s.selected];
      const m = meta.stops?.[String(i)];
      const mine = m && m.placeId === place.id ? m : undefined;
      return {
        place,
        duration: s.duration,
        ...(show.memo && s.note ? { note: s.note } : {}),
        ...(show.cost && typeof s.cost === "number" ? { cost: s.cost } : {}),
        ...(mine?.rating ? { rating: mine.rating } : {}),
        ...(mine?.review ? { review: mine.review } : {}),
        ...(mine?.photos?.length ? { extraPhotos: mine.photos } : {}),
      };
    }),
    times: show.times ? stopStartTimes(c.startMin, stops) : undefined,
    intro: meta.intro,
    hashtags: meta.hashtags,
    audience: meta.audience,
    meta: o.isMine ? meta : undefined,
    photos: c.photos.map(toPhoto).sort((a, b) => a.stopIndex - b.stopIndex),
    commentList: o.comments,
  };
}
