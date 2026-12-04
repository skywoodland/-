"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useApp } from "@/components/AppProvider";
import { ChevronDown, Heart, Bookmark, Loader2, LocateFixed, MapPin, MessageCircle } from "lucide-react";
import { api } from "@/lib/api";
import { findMySpot, LOOSE_ACCURACY_M } from "@/lib/geo";
import type { FeedCourse } from "@/lib/types";
import { OfficialMark, RouteThumb, VerifiedMark } from "@/components/ui";
import { CommunityTabs } from "@/components/CommunityTabs";
import { AreaPicker } from "@/components/AreaPicker";
import { areaLabel, areaParam, type AreaPick, type AreaSido } from "@/lib/areas";
import { photoSrc } from "@/lib/placePhoto";
import { cn, formatCount } from "@/lib/utils";
import { PullToRefresh, RefreshButton } from "@/components/PullToRefresh";
import { contentVersion, markRead, newFeedSeed, unreadFirst, useFeedSeen, type SeenStatus } from "@/lib/feedSeen";
import { NewDot, ReadBadge } from "@/components/ui";

/** mix = 둘러보기(기본): 들어올 때·새로고침할 때마다 다른 순서, 안 읽은 글 먼저 */
type Sort = "mix" | "popular" | "latest";
const seenKey = (c: FeedCourse) => `c:${c.id}`;
const versionOf = (c: FeedCourse) => contentVersion([c.title, c.summary, c.coverPhotoUrl, c.points.map((p) => p.name).join(",")]);
const NO_AREA: AreaPick = {};
interface FeedResponse {
  courses: FeedCourse[];
  nextCursor: number | null;
  areas: AreaSido[];
}

export default function CommunityPage() {
  const app = useApp();
  const router = useRouter();
  const [area, setArea] = useState<AreaPick>({});
  const [pickerOpen, setPickerOpen] = useState(false);
  const [sort, setSort] = useState<Sort>("mix");
  const [seed, setSeed] = useState(newFeedSeed);
  const seen = useFeedSeen();
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [list, setList] = useState<FeedCourse[] | null>(null);
  const [areas, setAreas] = useState<AreaSido[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  /** [📍 내 위치]: 고르면 지역 대신 이 좌표(100m 단위) 5km 안의 코스만 */
  const [near, setNear] = useState<{ x: number; y: number; name: string } | null>(null);
  const [locating, setLocating] = useState(false);

  const query = (cursor = 0, s = seed) =>
    `/api/community?sort=${sort}&seed=${s}${near ? `&near=${near.x},${near.y}` : `&area=${encodeURIComponent(areaParam(area))}`}${verifiedOnly ? "&verified=1" : ""}&cursor=${cursor}`;

  const toggleNear = () => {
    if (near) {
      setNear(null);
      return;
    }
    if (locating) return;
    app.requireLogin(async () => {
      setLocating(true);
      try {
        const spot = await findMySpot();
        setArea({});
        setNear({ x: spot.x, y: spot.y, name: spot.name });
        if (spot.accuracy > LOOSE_ACCURACY_M) app.toast("위치가 정확하지 않을 수 있어요");
      } catch (e) {
        app.toast(e instanceof Error ? e.message.replace(" [직접 입력]으로 골라 주세요", "") : "지금 위치를 찾지 못했어요");
      } finally {
        setLocating(false);
      }
    });
  };

  useEffect(() => {
    let alive = true;
    setList(null);
    setError(null);
    api<FeedResponse>(query())
      .then((d) => {
        if (!alive) return;
        setList(arrange(d.courses));
        setNext(d.nextCursor);
        if (d.areas) setAreas(d.areas);
      })
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [area, near, sort, verifiedOnly]);

  /** 둘러보기면 받은 쪽 안에서 이미 읽은 글을 뒤로 */
  const arrange = (courses: FeedCourse[]) => (sort === "mix" ? unreadFirst(courses, seenKey, versionOf) : courses);

  /** 새로고침 (버튼·탭 다시 누르기·당겨서): 새 시드로 첫 쪽부터. 보던 목록은 받을 때까지 그대로 */
  const refresh = async () => {
    const s = newFeedSeed();
    setSeed(s);
    try {
      const d = await api<FeedResponse>(query(0, s));
      setError(null);
      setList(arrange(d.courses));
      setNext(d.nextCursor);
      if (d.areas) setAreas(d.areas);
    } catch (e) {
      app.toast(e instanceof Error ? e.message : "새로고침하지 못했어요");
    }
  };

  const loadMore = async () => {
    if (next === null) return;
    setLoadingMore(true);
    try {
      const d = await api<FeedResponse>(query(next));
      setList((l) => {
        const have = new Set((l ?? []).map((c) => c.id));
        return [...(l ?? []), ...arrange(d.courses.filter((c) => !have.has(c.id)))];
      });
      setNext(d.nextCursor);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div>
      <PullToRefresh onRefresh={refresh} />
      <header className="sticky top-0 z-20 border-b border-line/70 bg-background/90 px-5 pt-4 pb-3 backdrop-blur">
        <div className="flex items-center justify-between">
          <h1 className="flex items-baseline gap-1 text-[24px] font-extrabold tracking-[-0.04em] text-foreground">
            맘대로<span className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden />
          </h1>
          <div className="flex items-center gap-1.5">
          <button
            onClick={() => setPickerOpen(true)}
            aria-label="지역 고르기"
            className={cn(
              "flex items-center gap-1 rounded-full border py-1.5 pr-2.5 pl-3 text-sm font-semibold transition",
              !near && area.sido ? "border-primary bg-primary-soft text-primary" : "border-line bg-surface text-foreground",
            )}
          >
            <MapPin size={15} className="text-primary" />
            <span className="max-w-28 truncate">{near ? "전체 지역" : areaLabel(area)}</span>
            <ChevronDown size={15} className="text-stone" />
          </button>
          <button
            onClick={toggleNear}
            aria-pressed={!!near}
            aria-label={near ? `내 위치(${near.name}) 근처 코스 보기 끄기` : "내 위치 근처 코스 보기"}
            className={cn(
              "flex items-center gap-1 rounded-full border py-1.5 pr-3 pl-2.5 text-sm font-semibold transition",
              near ? "border-primary bg-primary-soft text-primary" : "border-line bg-surface text-foreground",
            )}
          >
            {locating ? <Loader2 size={15} className="animate-spin text-primary" /> : <LocateFixed size={15} className="text-primary" />}
            <span className="max-w-20 truncate">{near ? near.name : "내 위치"}</span>
          </button>
          </div>
        </div>
        <div className="mt-2.5 flex items-center justify-between">
          <CommunityTabs active="course" />
          <RefreshButton className="-mt-1.5" />
        </div>
        <div className="mt-2.5 flex items-center gap-2">
          <div className="flex rounded-full bg-sand p-1 text-[13px] font-semibold">
            {(
              [
                ["mix", "둘러보기"],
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
      {/* 머리(backdrop-blur) 안에 두면 fixed 창이 머리 안에 갇혀서 밖에 둬요 */}
      <AreaPicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        areas={areas}
        value={near ? NO_AREA : area}
        onPick={(p) => {
          setNear(null);
          setArea(p);
        }}
      />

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
              <FeedCard c={c} status={seen.statusOf(seenKey(c), c.publishedAt, versionOf(c))} onOpen={() => markRead(seenKey(c), versionOf(c))} />
            </li>
          ))}
          {list.length === 0 && (
            <li className="py-20 text-center text-sm leading-relaxed text-gray-400">
              {near ? (
                <>
                  {near.name} 근처 5km 안의 코스가 아직 없어요.
                  <br />
                  지역을 직접 골라 보세요.
                </>
              ) : area.sido || verifiedOnly ? (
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

function FeedCard({ c, status, onOpen }: { c: FeedCourse; status: SeenStatus; onOpen: () => void }) {
  return (
    <Link href={`/community/${c.id}`} onClick={onOpen} className="card relative block p-2.5 pb-4">
      {(status === "new" || status === "updated") && <NewDot status={status} />}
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
        {status === "read" && <ReadBadge className="absolute bottom-2.5 left-2.5" />}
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
