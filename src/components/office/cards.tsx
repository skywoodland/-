"use client";

import Link from "next/link";
import { useState } from "react";
import { MoreHorizontal, ThumbsUp } from "lucide-react";
import {
  CATEGORY_EMOJI,
  anyChip,
  chipOfOffice,
  timeAgo,
  walkMinutes,
  type OfficeCategory,
  type OfficeKind,
  type OfficePlaceDto,
  type OfficePostDto,
} from "@/lib/office";
import { markBroken, photoSrc, usePlacePhoto } from "@/lib/placePhoto";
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
export function TagPill({ kind, tag, count, className }: { kind?: OfficeKind; tag: string; count?: number; className?: string }) {
  const c = kind ? chipOfOffice(kind, tag) : anyChip(tag);
  if (!c) return null;
  return (
    <span className={cn("inline-flex h-7 items-center gap-1 rounded-full bg-sand px-2.5 text-[12px] font-medium text-foreground/85", className)}>
      <span aria-hidden>{c.emoji}</span>
      {c.label}
      {count !== undefined && <span className="font-num ml-0.5 font-semibold text-primary">{count}</span>}
    </span>
  );
}

export const distanceText = (m?: number) => (m === undefined ? "" : m < 1000 ? `도보 ${walkMinutes(m)}분` : `${(m / 1000).toFixed(1)}km`);

/** 피드의 추천 글 */
export function PostCard({
  post,
  onLike,
  onMore,
  hidePlace,
}: {
  post: OfficePostDto;
  onLike: (p: OfficePostDto) => void;
  onMore: (p: OfficePostDto) => void;
  /** 가게 상세 화면처럼 이미 가게를 보고 있으면 가게 줄을 빼요 */
  hidePlace?: boolean;
}) {
  const [zoom, setZoom] = useState<string | null>(null);
  const p = post.place;
  return (
    <article className="card p-4">
      <header className="flex items-center gap-2">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sage text-[13px] font-bold text-sage-ink" aria-hidden>
          {post.author.nickname.slice(0, 1)}
        </span>
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate text-[13px] font-semibold">
            {post.author.nickname}
            {post.mine && <span className="ml-1 text-[11px] font-medium text-primary">· 내 글</span>}
          </p>
          <p className="truncate text-[11px] text-stone">
            {post.author.label} · {timeAgo(post.createdAt)}
          </p>
        </div>
        <button aria-label="더 보기" onClick={() => onMore(post)} className="-mr-2 flex h-9 w-9 items-center justify-center rounded-full text-stone active:bg-sand">
          <MoreHorizontal size={18} />
        </button>
      </header>

      {!hidePlace && (
        <Link href={`/community/office/place/${p.id}`} className="mt-3 flex items-center gap-3 rounded-xl border border-line px-2.5 py-2 active:bg-sand/60">
          <PlaceThumb id={p.id} category={p.category} className="h-12 w-12" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-bold">{p.name}</span>
            <span className="block truncate text-[12px] text-stone">
              {p.category}
              {post.distance !== undefined && ` · ${distanceText(post.distance)}`}
            </span>
          </span>
          <span className="shrink-0 rounded-full bg-sage px-2 py-0.5 text-[11px] font-semibold text-sage-ink">{p.kind === "cafe" ? "카페" : "식당"}</span>
        </Link>
      )}

      <div className="mt-3 flex flex-wrap gap-1.5">
        {post.tags.map((t) => (
          <TagPill key={t} kind={p.kind} tag={t} />
        ))}
      </div>
      {post.tip && <p className="mt-2.5 text-[14px] leading-relaxed whitespace-pre-line text-foreground/90">{post.tip}</p>}

      {post.photos.length > 0 && (
        <div className="no-scrollbar -mx-4 mt-3 flex gap-2 overflow-x-auto px-4">
          {post.photos.map((u) => (
            <button key={u} onClick={() => setZoom(u)} className="shrink-0" aria-label="사진 크게 보기">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={u} alt="" loading="lazy" className="h-24 w-24 rounded-xl object-cover" />
            </button>
          ))}
        </div>
      )}

      <footer className="mt-3 flex items-center">
        <button
          onClick={() => onLike(post)}
          aria-pressed={post.likedByMe}
          className={cn(
            "flex h-9 items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold transition-colors",
            post.likedByMe ? "border-primary bg-primary-soft text-primary" : "border-line text-stone",
          )}
        >
          <ThumbsUp size={14} fill={post.likedByMe ? "currentColor" : "none"} />
          나도 추천 <span className="font-num">{formatCount(post.likes)}</span>
        </button>
      </footer>

      {zoom && (
        <button className="fixed inset-0 z-[70] flex items-center justify-center bg-black/85 p-4" onClick={() => setZoom(null)} aria-label="사진 닫기">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={zoom} alt="" className="max-h-full max-w-full rounded-xl object-contain" />
        </button>
      )}
    </article>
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
