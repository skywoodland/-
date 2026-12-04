"use client";

import Link from "next/link";
import { X } from "lucide-react";
import { markBroken, photoSrc, usePlacePhoto } from "@/lib/placePhoto";
import { timeLabel, type RecentView } from "@/lib/recentViews";
import { cn } from "@/lib/utils";

/** 최근 본 글 한 줄: 썸네일 · [코스]/[직장인] · 제목 · 부제 · 본 시각 (+ 지우기) */
export function RecentViewRow({ v, onRemove, showTime = true }: { v: RecentView; onRemove?: () => void; showTime?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <Link href={v.href} className="flex min-w-0 flex-1 items-center gap-3 py-2">
        <Thumb v={v} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span
              className={cn(
                "shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold",
                v.kind === "course" ? "bg-primary-soft text-primary" : "bg-sage text-sage-ink",
              )}
            >
              {v.kind === "course" ? "코스" : "직장인"}
            </span>
            <span className="truncate text-[14px] font-semibold">{v.title}</span>
          </span>
          <span className="mt-0.5 block truncate text-[12px] text-stone">
            {v.sub}
            {showTime && <span className="font-num"> · {timeLabel(v.at)}</span>}
          </span>
        </span>
      </Link>
      {onRemove && (
        <button onClick={onRemove} aria-label={`${v.title} 기록 지우기`} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-stone/70 active:bg-sand">
          <X size={16} />
        </button>
      )}
    </div>
  );
}

function Thumb({ v }: { v: RecentView }) {
  const kid = v.placeId ? `kakao-${v.placeId}` : undefined;
  const kakao = usePlacePhoto(v.cover ? undefined : kid);
  const src = v.cover ? (v.kakao ? photoSrc(v.cover, "sm") : v.cover) : kakao ? photoSrc(kakao, "sm") : null;
  const external = !!(v.cover ? v.kakao : kakao);
  return (
    <span className="relative flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-sand">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt=""
          loading="lazy"
          referrerPolicy={external ? "no-referrer" : undefined}
          onError={() => kid && !v.cover && markBroken(kid)}
          className="h-full w-full object-cover"
        />
      ) : (
        <span className="text-2xl" aria-hidden>
          {v.emoji}
        </span>
      )}
    </span>
  );
}
