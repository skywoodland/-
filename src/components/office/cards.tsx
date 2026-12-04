"use client";

import Link from "next/link";
import { Bookmark, Building2, Images, LocateFixed, MapPin, MessageCircle, Star, ThumbsUp } from "lucide-react";
import { haversineMeters } from "@/lib/itinerary";
import {
  CATEGORY_EMOJI,
  anyChip,
  chipOfOffice,
  timeAgo,
  walkMinutes,
  type OfficeCategory,
  type OfficeCenter,
  type OfficeKind,
  type OfficePlaceDto,
  type OfficePostDto,
} from "@/lib/office";
import { markBroken, photoSrc, usePlacePhoto } from "@/lib/placePhoto";
import { NewDot, OfficialMark, ReadBadge } from "@/components/ui";
import type { SeenStatus } from "@/lib/feedSeen";
import { cn, formatCount } from "@/lib/utils";

/** 가게 사진: 카카오맵 대표 사진 → 없으면 분류 이모지 */
export function PlaceThumb({ id, category, className, size = "sm" }: { id: string; category: OfficeCategory; className?: string; size?: "sm" | "lg" }) {
  const kid = `kakao-${id}`;
  const url = usePlacePhoto(kid);
  return (
    <span className={cn("relative flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-sand", className)}>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photoSrc(url, size)} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => markBroken(kid)} className="h-full w-full object-cover" />
      ) : (
        <span className={size === "lg" ? "text-5xl" : "text-2xl"} aria-hidden>
          {CATEGORY_EMOJI[category]}
        </span>
      )}
    </span>
  );
}

/** 칩 한 개 (읽기 전용) */
export function TagPill({ kind, tag, count, className, small }: { kind?: OfficeKind; tag: string; count?: number; className?: string; small?: boolean }) {
  const c = kind ? chipOfOffice(kind, tag) : anyChip(tag);
  if (!c) return null;
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full bg-sand font-medium text-foreground/85", small ? "h-6 px-2 text-[11px]" : "h-7 px-2.5 text-[12px]", className)}>
      <span aria-hidden>{c.emoji}</span>
      {c.label}
      {count !== undefined && <span className="font-num ml-0.5 font-semibold text-primary">{count}</span>}
    </span>
  );
}

/** 거리 기준 이름: 내 직장 · 내 위치 · 고른 동네 */
export const originLabel = (o: OfficeCenter) => (o.source === "workplace" ? "내 직장" : o.source === "here" ? "내 위치" : o.name);
/** 350m · 1.2km (10m 단위) */
export const meterText = (m: number) => (m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)}m` : `${(m / 1000).toFixed(1)}km`);

/** 글 카드의 "🏢 내 직장에서 350m · 도보 5분" (기준 위치에서 가게까지, 화면에서 계산) */
export function OriginDistance({ origin, place, className }: { origin: OfficeCenter; place: { x: number; y: number }; className?: string }) {
  const m = haversineMeters(origin, place);
  const Icon = origin.source === "workplace" ? Building2 : origin.source === "here" ? LocateFixed : MapPin;
  return (
    <span className={cn("flex min-w-0 items-center gap-1 text-[12px] font-medium text-foreground/70", className)}>
      <Icon size={12} className="shrink-0 text-primary" />
      <span className="truncate">{originLabel(origin)}에서</span>
      <span className="font-num shrink-0">
        {meterText(m)}
        {m < 2000 && ` · 도보 ${walkMinutes(m)}분`}
      </span>
    </span>
  );
}

export const distanceText = (m?: number) => (m === undefined ? "" : m < 1000 ? `도보 ${walkMinutes(m)}분` : `${(m / 1000).toFixed(1)}km`);

/** 글 커버: 내가 올린 첫 사진 → 없으면 카카오맵 대표 사진('카카오맵' 표시) → 없으면 분류 이모지 */
export function PostCover({ post, className, children }: { post: Pick<OfficePostDto, "photos" | "place">; className?: string; children?: React.ReactNode }) {
  const kid = `kakao-${post.place.id}`;
  const kakao = usePlacePhoto(post.photos.length ? undefined : kid);
  const mine = post.photos[0];
  return (
    <div className={cn("relative flex items-center justify-center overflow-hidden bg-sand", className)}>
      {mine ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={mine} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
      ) : kakao ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photoSrc(kakao, "lg")} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => markBroken(kid)} className="absolute inset-0 h-full w-full object-cover" />
          <span className="absolute right-2.5 bottom-2.5 rounded-full bg-black/45 px-2 py-0.5 text-[10px] font-medium text-white">카카오맵</span>
        </>
      ) : (
        <span className="text-6xl" aria-hidden>
          {CATEGORY_EMOJI[post.place.category]}
        </span>
      )}
      {children}
    </div>
  );
}

/** 별점 (읽기 전용) */
export function Stars({ value, size = 14, className }: { value: number; size?: number; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-0.5", className)} role="img" aria-label={`별점 ${value}점`}>
      {[1, 2, 3, 4, 5].map((k) => (
        <Star key={k} size={size} className={k <= value ? "fill-primary text-primary" : "text-line-strong"} />
      ))}
    </span>
  );
}

/** 피드의 추천 글 (코스 커뮤니티 카드처럼: 큰 사진 → 제목·소개 → 칩 → 나도 추천·댓글·저장 수). 누르면 글 상세 */
export function PostCard({
  post,
  hidePlace,
  status = null,
  onOpen,
  origin,
}: {
  post: OfficePostDto;
  /** 거리 기준 (내 직장·내 위치·고른 동네). 있으면 가게 줄에 "내 직장에서 350m" */
  origin?: OfficeCenter | null;
  /** 가게 상세 화면처럼 이미 가게를 보고 있으면 가게 줄을 빼요 */
  hidePlace?: boolean;
  /** 피드의 읽음 · 새 글 · 업데이트 (src/lib/feedSeen.ts) */
  status?: SeenStatus;
  onOpen?: () => void;
}) {
  const p = post.place;
  const badge = [p.category, !origin && post.distance !== undefined ? distanceText(post.distance) : ""].filter(Boolean).join(" · ");
  return (
    <Link href={`/community/office/post/${post.id}`} onClick={onOpen} className="card relative block p-2.5 pb-4">
      {(status === "new" || status === "updated") && <NewDot status={status} />}
      <PostCover post={post} className="aspect-[4/3] rounded-xl">
        <span className="absolute top-2.5 left-2.5 rounded-full border border-line bg-white/92 px-2.5 py-1 text-[11px] font-medium text-stone">
          {p.kind === "cafe" ? "☕" : "🍚"} {badge}
        </span>
        {post.official && <OfficialMark className="absolute top-2.5 right-2.5" />}
        {status === "read" && <ReadBadge className="absolute bottom-2.5 left-2.5" />}
        {post.photos.length > 1 && (
          <span className="font-num absolute right-2.5 bottom-2.5 flex items-center gap-1 rounded-full bg-black/45 px-2 py-0.5 text-[11px] font-medium text-white">
            <Images size={12} /> {post.photos.length}
          </span>
        )}
      </PostCover>
      <div className="mt-3.5 flex items-start gap-2 px-1.5">
        <h2 className="min-w-0 flex-1 text-[17px] leading-snug font-bold">{post.title}</h2>
        {post.meta.rating && <Stars value={post.meta.rating} size={13} className="mt-1 shrink-0" />}
      </div>
      {!hidePlace && (
        <div className="mt-0.5 flex items-center gap-2 px-1.5 text-[13px] text-stone">
          <p className="min-w-0 truncate">
            📍 {p.name}
            {post.mine && <span className="ml-1 text-[11px] font-medium text-primary">· 내 글</span>}
          </p>
          {origin && <OriginDistance origin={origin} place={p} className="ml-auto max-w-[60%] shrink-0" />}
        </div>
      )}
      {post.tip && <p className="mt-1.5 line-clamp-2 px-1.5 text-sm leading-relaxed text-foreground/80">{post.tip}</p>}
      {post.tags.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5 px-1.5">
          {post.tags.slice(0, 3).map((t) => (
            <TagPill key={t} kind={p.kind} tag={t} small />
          ))}
          {post.tags.length > 3 && <span className="font-num self-center text-[11px] text-stone">+{post.tags.length - 3}</span>}
        </div>
      )}
      <div className="font-num mt-3 flex items-center gap-3 px-1.5 text-[12px] text-stone/80">
        <span className={cn("flex items-center gap-1", post.likedByMe && "text-primary")}>
          <ThumbsUp size={14} fill={post.likedByMe ? "currentColor" : "none"} /> {formatCount(post.likes)}
        </span>
        <span className="flex items-center gap-1">
          <MessageCircle size={14} /> {formatCount(post.comments)}
        </span>
        <span className={cn("flex items-center gap-1", post.savedByMe && "text-primary")}>
          <Bookmark size={14} fill={post.savedByMe ? "currentColor" : "none"} /> {formatCount(post.saves)}
        </span>
        <span className="ml-auto min-w-0 truncate">
          by {post.author.nickname} · {timeAgo(post.createdAt)}
        </span>
      </div>
    </Link>
  );
}

/** 모아보기의 가게 카드 */
export function PlaceCard({ place }: { place: OfficePlaceDto }) {
  return (
    <Link href={`/community/office/place/${place.id}`} className="card flex gap-3 p-3 active:bg-sand/40">
      <PlaceThumb id={place.id} category={place.category} className="h-[76px] w-[76px]" />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate text-[15px] font-bold">{place.name}</span>
          {place.distance !== undefined && <span className="shrink-0 text-[11px] font-medium text-stone">{distanceText(place.distance)}</span>}
        </span>
        <span className="mt-0.5 block text-[12px] text-stone">
          {place.category} · 직장인 추천 <b className="font-num text-primary">{place.postCount}</b>
        </span>
        {place.topTags.length > 0 && (
          <span className="mt-1.5 flex flex-wrap gap-1">
            {place.topTags.slice(0, 3).map(([k, n]) => {
              const c = chipOfOffice(place.kind, k);
              return c ? (
                <span key={k} className="inline-flex h-6 items-center gap-0.5 rounded-full bg-sand px-2 text-[11px] font-medium text-foreground/80">
                  {c.emoji} {c.label} <b className="font-num ml-0.5 text-primary">{n}</b>
                </span>
              ) : null;
            })}
          </span>
        )}
        {place.summary && <span className="mt-1.5 line-clamp-2 block text-[13px] leading-snug text-foreground/85">{place.summary}</span>}
      </span>
    </Link>
  );
}
