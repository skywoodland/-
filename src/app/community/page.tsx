"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useApp } from "@/components/AppProvider";
import { ChevronDown, Heart, Bookmark, Loader2, MapPin, MessageCircle } from "lucide-react";
import { api } from "@/lib/api";
import type { FeedCourse } from "@/lib/types";
import { OfficialMark, RouteThumb, VerifiedMark } from "@/components/ui";
import { CommunityTabs } from "@/components/CommunityTabs";
import { photoSrc } from "@/lib/placePhoto";
import { cn, formatCount } from "@/lib/utils";

type Sort = "popular" | "latest";
interface FeedResponse {
  courses: FeedCourse[];
  nextCursor: number | null;
  regions: string[];
}

export default function CommunityPage() {
  const app = useApp();
  const router = useRouter();
  const [region, setRegion] = useState("");
  const [sort, setSort] = useState<Sort>("popular");
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [list, setList] = useState<FeedCourse[] | null>(null);
  const [regions, setRegions] = useState<string[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const query = (cursor = 0) =>
    `/api/community?sort=${sort}&region=${encodeURIComponent(region)}${verifiedOnly ? "&verified=1" : ""}&cursor=${cursor}`;

  useEffect(() => {
    let alive = true;
    setList(null);
    setError(null);
    api<FeedResponse>(query())
      .then((d) => {
        if (!alive) return;
        setList(d.courses);
        setNext(d.nextCursor);
        setRegions((r) => (r.length ? r : d.regions));
      })
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [region, sort, verifiedOnly]);

  const loadMore = async () => {
    if (next === null) return;
    setLoadingMore(true);
    try {
      const d = await api<FeedResponse>(query(next));
      setList((l) => [...(l ?? []), ...d.courses]);
      setNext(d.nextCursor);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div>
      <header className="sticky top-0 z-20 border-b border-line/70 bg-background/90 px-5 pt-4 pb-3 backdrop-blur">
        <div className="flex items-center justify-between">
          <h1 className="flex items-baseline gap-1 text-[24px] font-extrabold tracking-[-0.04em] text-foreground">
            맘대로<span className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden />
          </h1>
          <label className="relative flex items-center gap-1 rounded-full border border-line bg-surface py-1.5 pr-3 pl-3 text-sm font-semibold">
            <MapPin size={15} className="text-primary" />
            <select
              aria-label="지역 선택"
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              className="max-w-32 appearance-none truncate bg-transparent pr-4 outline-none"
            >
              <option value="">전체 지역</option>
              {regions.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <ChevronDown size={15} className="pointer-events-none absolute right-2.5 text-gray-500" />
          </label>
        </div>
        <div className="mt-2.5">
          <CommunityTabs active="course" />
        </div>
        <div className="mt-2.5 flex items-center gap-2">
          <div className="flex rounded-full bg-sand p-1 text-[13px] font-semibold">
            {(
              [
                ["popular", "인기순"],
                ["latest", "최신순"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                onClick={() => setSort(k)}
                className={cn(
                  "rounded-full px-3 py-1.5 transition",
                  sort === k ? "bg-surface text-foreground shadow-sm" : "text-stone",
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
              verifiedOnly ? "border-primary bg-primary-soft text-primary" : "border-line bg-surface text-stone",
            )}
          >
            🏅 인증 코스만 보기
          </button>
        </div>
      </header>

      {error && <p className="mx-5 mt-3 rounded-2xl bg-primary-soft px-3 py-2.5 text-sm text-primary-strong">{error}</p>}
      {!list && !error && (
        <div className="flex justify-center py-24">
          <Loader2 className="animate-spin text-gray-300" />
        </div>
      )}

      {list && (
        <ul className="flex flex-col gap-4 px-4 pt-4 pb-8">
          {list.map((c) => (
            <li key={c.id}>
              <FeedCard c={c} />
            </li>
          ))}
          {list.length === 0 && (
            <li className="py-20 text-center text-sm leading-relaxed text-gray-400">
              {region || verifiedOnly ? (
                <>
                  조건에 맞는 코스가 아직 없어요.
                  <br />
                  지역이나 필터를 바꿔 보세요.
                </>
              ) : (
                <>
                  아직 게시된 코스가 없어요.
                  <br />
                  AI로 내 취향 코스를 만들고, 다녀와서 첫 코스를 올려 보세요!
                  <br />
                  <button
                    onClick={() => app.requireLogin(() => router.push("/my-courses/new"))}
                    className="mt-4 inline-block rounded-full bg-primary px-4 py-2 font-semibold text-white active:bg-primary-strong"
                  >
                    AI로 코스 만들어 보기
                  </button>
                </>
              )}
            </li>
          )}
          {next !== null && (
            <li>
              <button onClick={loadMore} disabled={loadingMore} className="h-11 w-full rounded-full border border-line bg-surface text-sm font-semibold text-stone">
                {loadingMore ? "불러오는 중…" : "더 보기"}
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

function FeedCard({ c }: { c: FeedCourse }) {
  return (
    <Link href={`/community/${c.id}`} className="card block p-2.5 pb-4">
      <RouteThumb points={c.points} className="aspect-[4/3] rounded-xl">
        {c.coverPhotoUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={c.official ? photoSrc(c.coverPhotoUrl, "lg") : c.coverPhotoUrl}
            alt=""
            loading="lazy"
            referrerPolicy={c.official ? "no-referrer" : undefined}
            className="absolute inset-0 h-full w-full object-cover"
          />
        )}
        <span className="absolute top-2.5 left-2.5 rounded-full border border-line bg-white/92 px-2.5 py-1 text-[11px] font-medium text-stone">
          {c.region} · 장소 <span className="font-num">{c.points.length}</span>곳
        </span>
        {c.official && <OfficialMark className="absolute top-2.5 right-2.5" />}
        {c.official && c.coverPhotoUrl && (
          <span className="absolute right-2.5 bottom-2.5 rounded-full bg-black/45 px-2 py-0.5 text-[10px] font-medium text-white">카카오맵</span>
        )}
      </RouteThumb>
      <div className="mt-3.5 flex items-start gap-1 px-1.5">
        <h2 className="flex-1 text-[17px] leading-snug font-bold">{c.title}</h2>
        {c.verified && !c.official && <VerifiedMark className="text-lg leading-snug" />}
      </div>
      {c.summary && <p className="mt-1 line-clamp-2 px-1.5 text-sm leading-relaxed text-stone">{c.summary}</p>}
      <div className="font-num mt-3 flex items-center gap-3 px-1.5 text-[12px] text-stone/80">
        <span className={cn("flex items-center gap-1", c.likedByMe && "text-primary")}>
          <Heart size={14} fill={c.likedByMe ? "currentColor" : "none"} /> {formatCount(c.likes)}
        </span>
        <span className="flex items-center gap-1">
          <MessageCircle size={14} /> {formatCount(c.comments)}
        </span>
        <span className="flex items-center gap-1">
          <Bookmark size={14} /> {formatCount(c.saves)}
        </span>
        <span className="ml-auto truncate">
          {c.official ? "운영팀이 고른 코스" : `${c.author.profile ? `${c.author.profile.emoji} ` : ""}by ${c.author.nickname}`}
        </span>
      </div>
    </Link>
  );
}
