"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Building2, ChevronDown, Globe, Loader2, MapPin, Plus } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { CommunityTabs } from "@/components/CommunityTabs";
import { HScroll } from "@/components/DesktopScroll";
import { PlaceCard, PostCard } from "@/components/office/cards";
import { CenterSheet, WorkplaceSheet } from "@/components/office/sheets";
import { centerQuery, useOfficeCenter, useWorkplace } from "@/components/office/hooks";
import { api } from "@/lib/api";
import {
  CATEGORY_EMOJI,
  OFFICE_CATEGORIES,
  QUICK_FILTERS,
  anyChip,
  radiusLabel,
  type OfficeCategory,
  type OfficePlaceDto,
  type OfficePostDto,
} from "@/lib/office";
import { cn } from "@/lib/utils";
import { PullToRefresh, RefreshButton } from "@/components/PullToRefresh";
import { contentVersion, markRead, newFeedSeed, unreadFirst, useFeedSeen } from "@/lib/feedSeen";

const seenKey = (p: OfficePostDto) => `o:${p.id}`;
const versionOf = (p: OfficePostDto) => contentVersion([p.title, p.tip, p.tags.join(","), p.photos[0], p.photos.length, p.meta.rating]);

type View = "feed" | "places";
type KindFilter = "all" | "restaurant" | "cafe";
/** mix = 둘러보기(기본): 기준 위치 안에서 들어올 때·새로고침할 때마다 다른 순서, 안 읽은 글 먼저 */
type Sort = "mix" | "latest" | "popular" | "near";

export default function OfficePage() {
  return (
    <Suspense fallback={null}>
      <OfficeCommunity />
    </Suspense>
  );
}

function OfficeCommunity() {
  const app = useApp();
  const router = useRouter();
  const search = useSearchParams();
  const wp = useWorkplace();
  const { ready, center, radius, all, setCenter, setRadius } = useOfficeCenter(wp.workplace, wp.loading);
  const [view, setView] = useState<View>("feed");
  const [centerOpen, setCenterOpen] = useState(false);
  const [workplaceOpen, setWorkplaceOpen] = useState(false);
  // 새로고침 (버튼·탭 다시 누르기·당겨서): tick을 올리면 보고 있는 피드·모아보기가 다시 받고 onLoaded로 알려 줘요
  const [tick, setTick] = useState(0);
  const doneRef = useRef<(() => void) | null>(null);
  const refresh = () =>
    new Promise<void>((resolve) => {
      doneRef.current?.();
      doneRef.current = resolve;
      setTick((t) => t + 1);
      setTimeout(resolve, 6000);
    });
  const onLoaded = useCallback(() => {
    doneRef.current?.();
    doneRef.current = null;
  }, []);

  // [내 계정] > 내 직장에서 들어오면 바로 등록 창
  useEffect(() => {
    if (search.get("workplace") === "1" && app.loggedIn) {
      setWorkplaceOpen(true);
      router.replace("/community/office");
    }
  }, [search, app.loggedIn, router]);

  const write = () =>
    app.requireLogin(() => {
      if (wp.notReady) return app.toast("직장인 점심 커뮤니티를 준비하고 있어요");
      if (!wp.workplace) {
        app.toast("추천을 남기려면 내 직장을 먼저 등록해 주세요");
        setWorkplaceOpen(true);
        return;
      }
      router.push("/community/office/write");
    });

  return (
    <div>
      <PullToRefresh onRefresh={refresh} />
      <header className="sticky top-0 z-20 border-b border-line/70 bg-background/90 px-5 pt-4 pb-3 backdrop-blur">
        <div className="flex items-center justify-between gap-3">
          <h1 className="flex shrink-0 items-baseline gap-1 text-[24px] font-extrabold tracking-[-0.04em] text-foreground">
            맘대로<span className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden />
          </h1>
          <button
            onClick={() => setCenterOpen(true)}
            className="flex min-w-0 items-center gap-1 rounded-full border border-line bg-surface py-1.5 pr-2.5 pl-3 text-sm font-semibold"
          >
            {center?.source === "workplace" ? (
              <Building2 size={15} className="shrink-0 text-primary" />
            ) : all ? (
              <Globe size={15} className="shrink-0 text-primary" />
            ) : (
              <MapPin size={15} className="shrink-0 text-primary" />
            )}
            <span className="truncate">{center ? center.name : all ? "전체" : "어디 근처?"}</span>
            {center && <span className="shrink-0 text-xs font-medium text-stone">· {radiusLabel(radius)}</span>}
            <ChevronDown size={15} className="shrink-0 text-gray-500" />
          </button>
        </div>
        <div className="mt-2.5 flex items-end justify-between">
          <div className="flex items-center gap-1">
            <CommunityTabs active="office" />
            <RefreshButton className="-mt-1.5" />
          </div>
          <div className="mb-1 flex rounded-full bg-sand p-0.5 text-[12px] font-semibold">
            {(
              [
                ["feed", "피드"],
                ["places", "모아보기"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                onClick={() => setView(k)}
                aria-pressed={view === k}
                className={cn("rounded-full px-3 py-1 transition", view === k ? "bg-surface text-foreground shadow-sm" : "text-stone")}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </header>

      {wp.notReady ? (
        <Empty emoji="🛠️" title="직장인 점심 커뮤니티를 준비하고 있어요" body="조금만 기다려 주세요. 곧 열려요!" />
      ) : !ready ? null : view === "feed" ? (
        <Feed key={`${center?.x},${center?.y},${radius}`} tick={tick} onLoaded={onLoaded} center={center} all={all} radius={radius} onPickCenter={() => setCenterOpen(true)} onWrite={write} />
      ) : (
        <Places key={`${center?.x},${center?.y},${radius}`} tick={tick} onLoaded={onLoaded} center={center} all={all} radius={radius} onPickCenter={() => setCenterOpen(true)} onWrite={write} />
      )}

      {/* 추천 남기기 (탭바 위) */}
      {!wp.notReady && (
        <div className="pointer-events-none fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] left-1/2 z-20 flex w-full max-w-[430px] -translate-x-1/2 justify-end px-4">
          <button
            onClick={write}
            className="pointer-events-auto flex h-12 items-center gap-1 rounded-full bg-primary pr-4 pl-3.5 text-[14px] font-bold text-white shadow-[0_6px_16px_-6px_rgba(232,93,63,0.6)] active:bg-primary-strong"
          >
            <Plus size={18} strokeWidth={2.4} /> 추천하기
          </button>
        </div>
      )}

      <CenterSheet
        open={centerOpen}
        onClose={() => setCenterOpen(false)}
        center={center}
        radius={radius}
        all={all}
        workplace={wp.workplace}
        onPick={setCenter}
        onRadius={setRadius}
        onSetupWorkplace={() => {
          setCenterOpen(false);
          setWorkplaceOpen(true);
        }}
      />
      <WorkplaceSheet open={workplaceOpen} onClose={() => setWorkplaceOpen(false)} workplace={wp.workplace} onSave={wp.save} onRemove={wp.remove} />
    </div>
  );
}

/* ---------------- 피드 ---------------- */

function Feed({
  tick,
  onLoaded,
  center,
  all,
  radius,
  onPickCenter,
  onWrite,
}: {
  tick: number;
  onLoaded: () => void;
  center: ReturnType<typeof useOfficeCenter>["center"];
  all: boolean;
  radius: number;
  onPickCenter: () => void;
  onWrite: () => void;
}) {
  const app = useApp();
  const [kind, setKind] = useState<KindFilter>("all");
  const [tag, setTag] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>("mix");
  const [seed, setSeed] = useState(newFeedSeed);
  const seen = useFeedSeen();
  /** 새로고침이면 보던 목록을 남겨 둔 채 받아요 */
  const softRef = useRef(false);
  const firstTick = useRef(tick);
  useEffect(() => {
    if (tick === firstTick.current) return;
    softRef.current = true;
    setSeed(newFeedSeed());
  }, [tick]);
  const arrange = useCallback((list: OfficePostDto[]) => (sort === "mix" ? unreadFirst(list, seenKey, versionOf) : list), [sort]);
  const [posts, setPosts] = useState<OfficePostDto[] | null>(null);
  const [next, setNext] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);

  const query = useCallback(
    (cursor: number) => {
      const p = new URLSearchParams(centerQuery(center, radius));
      if (kind !== "all") p.set("kind", kind);
      if (tag) p.set("tag", tag);
      p.set("sort", sort);
      if (sort === "mix") p.set("seed", seed);
      p.set("cursor", String(cursor));
      return `/api/office/posts?${p}`;
    },
    [center, radius, kind, tag, sort, seed],
  );

  useEffect(() => {
    let alive = true;
    const soft = softRef.current;
    softRef.current = false;
    if (!soft) setPosts(null);
    setError(null);
    api<{ posts: OfficePostDto[]; nextCursor: number | null }>(query(0))
      .then((d) => {
        if (!alive) return;
        setPosts(arrange(d.posts));
        setNext(d.nextCursor);
      })
      .catch((e: Error) => {
        if (!alive) return;
        if (soft) app.toast(e.message || "새로고침하지 못했어요");
        else setError(e.message);
      })
      .finally(() => alive && onLoaded());
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const loadMore = async () => {
    if (next === null) return;
    setMore(true);
    try {
      const d = await api<{ posts: OfficePostDto[]; nextCursor: number | null }>(query(next));
      setPosts((l) => {
        const have = new Set((l ?? []).map((p) => p.id));
        return [...(l ?? []), ...arrange(d.posts.filter((p) => !have.has(p.id)))];
      });
      setNext(d.nextCursor);
    } catch (e) {
      app.toast(e instanceof Error ? e.message : "더 불러오지 못했어요");
    } finally {
      setMore(false);
    }
  };

  const quick = QUICK_FILTERS[kind];

  return (
    <>
      <HScroll className="no-scrollbar flex items-center gap-1.5 overflow-x-auto px-4 pt-3">
        {(
          [
            ["all", "전체"],
            ["restaurant", "🍚 식당"],
            ["cafe", "☕ 카페"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            onClick={() => {
              setKind(k);
              setTag(null);
            }}
            aria-pressed={kind === k}
            className={cn(
              "h-9 shrink-0 rounded-full border px-3.5 text-[13px] font-semibold",
              kind === k ? "border-foreground bg-foreground text-white" : "border-line bg-surface text-stone",
            )}
          >
            {label}
          </button>
        ))}
        <span className="mx-1 h-4 w-px shrink-0 bg-line-strong" aria-hidden />
        {quick.map((k) => {
          const c = anyChip(k);
          if (!c) return null;
          const on = tag === k;
          return (
            <button
              key={k}
              onClick={() => setTag(on ? null : k)}
              aria-pressed={on}
              className={cn(
                "h-9 shrink-0 rounded-full border px-3 text-[13px] font-medium",
                on ? "border-primary bg-primary-soft text-primary" : "border-line bg-surface text-stone",
              )}
            >
              {c.emoji} {c.label}
            </button>
          );
        })}
      </HScroll>
      <div className="flex items-center justify-between px-5 pt-3">
        <p className="text-[12px] text-stone">{center ? `${center.name} ${radiusLabel(radius)} 안` : "전체 지역"}</p>
        <div className="flex gap-3 text-[12px] font-semibold">
          {(
            [
              ["mix", "둘러보기"],
              ["latest", "최신순"],
              ["popular", "추천순"],
              ...(center ? ([["near", "가까운 순"]] as const) : []),
            ] as const
          ).map(([k, label]) => (
            <button key={k} onClick={() => setSort(k as Sort)} className={cn(sort === k ? "text-foreground" : "text-stone/60")}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && <p className="mx-5 mt-3 rounded-2xl bg-primary-soft px-3 py-2.5 text-sm text-primary-strong">{error}</p>}
      {!posts && !error && (
        <div className="flex justify-center py-24">
          <Loader2 className="animate-spin text-gray-300" />
        </div>
      )}
      {posts && (
        <ul className="flex flex-col gap-4 px-4 pt-3 pb-28">
          {!center && !all && (
            <li>
              <button onClick={onPickCenter} className="flex w-full items-center gap-3 rounded-2xl border border-dashed border-line-strong px-4 py-3 text-left">
                <span className="text-2xl">🏢</span>
                <span className="flex-1">
                  <span className="block text-[14px] font-bold">우리 회사 근처를 볼까요?</span>
                  <span className="block text-[12px] text-stone">내 직장·내 위치·검색으로 고르면 걸어갈 수 있는 곳만 모아 보여 줘요</span>
                </span>
              </button>
            </li>
          )}
          {posts.map((p) => (
            <li key={p.id}>
              <PostCard post={p} status={seen.statusOf(seenKey(p), p.createdAt, versionOf(p))} onOpen={() => markRead(seenKey(p), versionOf(p))} />
            </li>
          ))}
          {posts.length === 0 && (
            <li>
              <Empty
                emoji="🍱"
                title={tag || kind !== "all" ? "조건에 맞는 추천이 아직 없어요" : center ? "아직 이 근처 추천이 없어요" : "아직 추천이 없어요"}
                body={tag || kind !== "all" ? "필터를 바꿔 보세요" : "자주 가는 점심 맛집을 첫 번째로 알려 주세요!"}
                action={tag || kind !== "all" ? undefined : { label: "첫 추천 남기기", onClick: onWrite }}
              />
            </li>
          )}
          {next !== null && (
            <li>
              <button onClick={loadMore} disabled={more} className="h-11 w-full rounded-full border border-line bg-surface text-sm font-semibold text-stone">
                {more ? "불러오는 중…" : "더 보기"}
              </button>
            </li>
          )}
        </ul>
      )}
    </>
  );
}

/* ---------------- 모아보기 ---------------- */

function Places({
  tick,
  onLoaded,
  center,
  all,
  radius,
  onPickCenter,
  onWrite,
}: {
  tick: number;
  onLoaded: () => void;
  center: ReturnType<typeof useOfficeCenter>["center"];
  all: boolean;
  radius: number;
  onPickCenter: () => void;
  onWrite: () => void;
}) {
  const [places, setPlaces] = useState<OfficePlaceDto[] | null>(null);
  const [pending, setPending] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [cat, setCat] = useState<OfficeCategory | "all">("all");

  useEffect(() => {
    if (!center && !all) return onLoaded();
    let alive = true;
    api<{ places: OfficePlaceDto[]; pending: number }>(`/api/office/places?${centerQuery(center, radius)}`)
      .then((d) => {
        if (!alive) return;
        setError(null);
        setPlaces(d.places);
        setPending(d.pending);
      })
      .catch((e: Error) => alive && setError(e.message))
      .finally(() => alive && onLoaded());
    return () => {
      alive = false;
    };
  }, [center, all, radius, tick, onLoaded]);

  const groups = useMemo(() => {
    const m = new Map<OfficeCategory, OfficePlaceDto[]>();
    for (const p of places ?? []) m.set(p.category, [...(m.get(p.category) ?? []), p]);
    return OFFICE_CATEGORIES.filter((c) => m.has(c)).map((c) => ({ cat: c, list: m.get(c)! }));
  }, [places]);

  if (!center && !all)
    return (
      <Empty
        emoji="🗺️"
        title="어디 근처를 모아 볼까요?"
        body="내 직장이나 내 위치를 고르면, 근처 직장인들이 추천한 식당·카페를 종류별로 정리해 보여 줘요"
        action={{ label: "기준 위치 고르기", onClick: onPickCenter }}
      />
    );
  if (error) return <p className="mx-5 mt-4 rounded-2xl bg-primary-soft px-3 py-2.5 text-sm text-primary-strong">{error}</p>;
  if (!places)
    return (
      <div className="flex justify-center py-24">
        <Loader2 className="animate-spin text-gray-300" />
      </div>
    );
  if (!places.length)
    return (
      <Empty
        emoji="🌱"
        title={center ? "이 근처는 아직 데이터가 모이는 중이에요" : "아직 데이터가 모이는 중이에요"}
        body={
          pending
            ? `추천이 1개뿐인 곳이 ${pending}곳 있어요. 2명 이상 추천한 곳부터 여기에 정리돼요`
            : "직장인 2명 이상이 추천한 곳부터 종류별로 정리돼요"
        }
        action={{ label: "추천 남기기", onClick: onWrite }}
      />
    );

  const shown = cat === "all" ? groups : groups.filter((g) => g.cat === cat);
  return (
    <>
      <HScroll className="no-scrollbar flex gap-1.5 overflow-x-auto px-4 pt-3">
        <CatChip on={cat === "all"} onClick={() => setCat("all")} label={`전체 ${places.length}`} />
        {groups.map((g) => (
          <CatChip key={g.cat} on={cat === g.cat} onClick={() => setCat(g.cat)} label={`${CATEGORY_EMOJI[g.cat]} ${g.cat} ${g.list.length}`} />
        ))}
      </HScroll>
      <p className="px-5 pt-3 text-[12px] text-stone">
        {center ? `${center.name} ${radiusLabel(radius)} 안` : "전체 지역"} · 직장인 2명 이상이 추천한 곳
      </p>
      <div className="flex flex-col gap-6 px-4 pt-3 pb-28">
        {shown.map((g) => (
          <section key={g.cat}>
            <h2 className="mb-2 px-1 text-[15px] font-bold">
              {CATEGORY_EMOJI[g.cat]} {g.cat} <span className="font-num text-[13px] font-medium text-stone">{g.list.length}곳</span>
            </h2>
            <ul className="flex flex-col gap-2">
              {g.list.map((p) => (
                <li key={p.id}>
                  <PlaceCard place={p} />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}

function CatChip({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={on}
      className={cn("h-9 shrink-0 rounded-full border px-3.5 text-[13px] font-semibold", on ? "border-foreground bg-foreground text-white" : "border-line bg-surface text-stone")}
    >
      {label}
    </button>
  );
}

function Empty({ emoji, title, body, action }: { emoji: string; title: string; body: string; action?: { label: string; onClick: () => void } }) {
  return (
    <div className="flex flex-col items-center px-8 py-16 text-center">
      <p className="text-4xl">{emoji}</p>
      <p className="mt-3 text-[15px] font-bold">{title}</p>
      <p className="mt-1 text-[13px] leading-relaxed text-stone">{body}</p>
      {action && (
        <button onClick={action.onClick} className="mt-5 h-11 rounded-full bg-primary px-5 text-sm font-bold text-white active:bg-primary-strong">
          {action.label}
        </button>
      )}
    </div>
  );
}
