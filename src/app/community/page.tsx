"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronDown, Heart, Bookmark, MapPin } from "lucide-react";
import { COMMUNITY_COURSES, REGIONS, placeOf } from "@/lib/mock";
import { useApp } from "@/components/AppProvider";
import { MockPhoto, VerifiedMark } from "@/components/ui";
import { cn, formatCount } from "@/lib/utils";

type Sort = "popular" | "latest";

export default function CommunityPage() {
  const { liked, savedExtra } = useApp();
  const [region, setRegion] = useState<string>("전체");
  const [sort, setSort] = useState<Sort>("popular");
  const [verifiedOnly, setVerifiedOnly] = useState(false);

  const list = useMemo(() => {
    const filtered = COMMUNITY_COURSES.filter(
      (c) => (region === "전체" || c.region === region) && (!verifiedOnly || c.verified),
    );
    return [...filtered].sort((a, b) =>
      sort === "popular" ? b.monthlyScore - a.monthlyScore : b.createdAt.localeCompare(a.createdAt),
    );
  }, [region, sort, verifiedOnly]);

  return (
    <div>
      <header className="sticky top-0 z-20 bg-white/95 px-4 pt-3 pb-3 backdrop-blur">
        <div className="flex items-center justify-between">
          <h1 className="text-[22px] font-extrabold tracking-tight text-primary">맘대로</h1>
          <label className="relative flex items-center gap-1 rounded-full bg-gray-100 py-1.5 pr-3 pl-3 text-sm font-semibold">
            <MapPin size={15} className="text-primary" />
            <select
              aria-label="지역 선택"
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              className="appearance-none bg-transparent pr-4 outline-none"
            >
              <option value="전체">전체 지역</option>
              {REGIONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <ChevronDown size={15} className="pointer-events-none absolute right-2.5 text-gray-500" />
          </label>
        </div>
        <div className="mt-3 flex items-center gap-2">
          <div className="flex rounded-full bg-gray-100 p-1 text-[13px] font-semibold">
            {(
              [
                ["popular", "이달의 인기"],
                ["latest", "최신순"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                onClick={() => setSort(k)}
                className={cn(
                  "rounded-full px-3 py-1.5 transition",
                  sort === k ? "bg-white text-gray-900 shadow-sm" : "text-gray-500",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            onClick={() => setVerifiedOnly((v) => !v)}
            aria-pressed={verifiedOnly}
            className={cn(
              "ml-auto rounded-full border px-3 py-1.5 text-[13px] font-semibold transition",
              verifiedOnly ? "border-primary bg-primary-soft text-primary" : "border-gray-200 text-gray-600",
            )}
          >
            🏅 인증 코스만 보기
          </button>
        </div>
      </header>

      <ul className="flex flex-col gap-6 px-4 pt-2 pb-6">
        {list.map((c) => {
          const cover = placeOf(c.region, c.stops[0].slot, c.stops[0].idx);
          const likes = c.likes + (liked[c.id] ? 1 : 0);
          const saves = c.saves + (savedExtra[c.id] ?? 0);
          return (
            <li key={c.id}>
              <Link href={`/community/${c.id}`} className="block active:opacity-80">
                <MockPhoto place={cover} className="aspect-[4/3] rounded-2xl" emojiSize="text-7xl">
                  <span className="absolute top-3 left-3 rounded-full bg-black/40 px-2.5 py-1 text-xs font-medium text-white backdrop-blur">
                    {c.region} · 장소 {c.stops.length}곳
                  </span>
                </MockPhoto>
                <div className="mt-3 flex items-start gap-1">
                  <h2 className="flex-1 text-[17px] leading-snug font-bold">{c.title}</h2>
                  {c.verified && <VerifiedMark className="text-lg leading-snug" />}
                </div>
                <p className="mt-1 line-clamp-2 text-sm text-gray-500">{c.summary}</p>
                <div className="mt-2 flex items-center gap-3 text-[13px] text-gray-400">
                  <span className={cn("flex items-center gap-1", liked[c.id] && "text-primary")}>
                    <Heart size={14} fill={liked[c.id] ? "currentColor" : "none"} /> {formatCount(likes)}
                  </span>
                  <span className="flex items-center gap-1">
                    <Bookmark size={14} /> {formatCount(saves)}
                  </span>
                  <span className="ml-auto">by {c.author.nickname}</span>
                </div>
              </Link>
            </li>
          );
        })}
        {list.length === 0 && (
          <li className="py-20 text-center text-sm text-gray-400">
            조건에 맞는 코스가 아직 없어요.
            <br />
            지역이나 필터를 바꿔 보세요.
          </li>
        )}
      </ul>
    </div>
  );
}
