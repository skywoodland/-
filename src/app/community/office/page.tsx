"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Building2, ChevronDown, Globe, Loader2, MapPin, Plus, SlidersHorizontal } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { CommunityHeader, HeaderPill, Segmented, ToggleChip } from "@/components/CommunityHeader";
import { PostCard } from "@/components/office/cards";
import { GamesEntry } from "@/components/games/common";
import { CenterSheet, ChipFilterSheet, WorkplaceSheet } from "@/components/office/sheets";
import { centerQuery, useOfficeCenter, useWorkplace } from "@/components/office/hooks";
import { api } from "@/lib/api";
import { chipOfOffice, radiusLabel, type OfficeCenter, type OfficePostDto } from "@/lib/office";
import { cn } from "@/lib/utils";
import { PullToRefresh } from "@/components/PullToRefresh";
import { contentVersion, markRead, newFeedSeed, unreadFirst, useFeedSeen } from "@/lib/feedSeen";

const seenKey = (p: OfficePostDto) => `o:${p.id}`;
const versionOf = (p: OfficePostDto) => contentVersion([p.title, p.tip, p.tags.join(","), p.photos[0], p.photos.length, p.meta.rating]);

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
  /** 글마다 보여 줄 거리의 기준: 고른 기준 위치, [전체 보기]면 내 직장(등록했을 때) */
  const origin: OfficeCenter | null =
    center ?? (wp.workplace ? { source: "workplace", name: wp.workplace.areaName, x: wp.workplace.x, y: wp.workplace.y } : null);
  const [kind, setKind] = useState<KindFilter>("all");
  /** 고른 칩 (모두 가진 글만) */
  const [tags, setTags] = useState<string[]>([]);
  /** '맘대로 에디터'(운영팀) 글을 빼고 사용자가 올린 글만 */
  const [usersOnly, setUsersOnly] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  /** 종류를 바꾸면 그 종류에 없는 칩은 빼요 */
  const pickKind = (k: KindFilter) => {
    setKind(k);
    if (k !== "all") setTags((t) => t.filter((key) => chipOfOffice(k, key)));
  };
  const [centerOpen, setCenterOpen] = useState(false);
  const [workplaceOpen, setWorkplaceOpen] = useState(false);
  // 새로고침 (버튼·탭 다시 누르기·당겨서): tick을 올리면 피드가 다시 받고 onLoaded로 알려 줘요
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
      <CommunityHeader
        active="office"
        place={
          <HeaderPill onClick={() => setCenterOpen(true)} aria-label="기준 위치 고르기" on={!!center}>
            {center?.source === "workplace" ? (
              <Building2 size={15} className="shrink-0 text-primary" />
            ) : all ? (
              <Globe size={15} className="shrink-0 text-primary" />
            ) : (
              <MapPin size={15} className="shrink-0 text-primary" />
            )}
            <span className="max-w-36 truncate">{center ? center.name : all ? "전체" : "어디 근처?"}</span>
            {center && <span className="shrink-0 text-xs font-medium text-stone">· {radiusLabel(radius)}</span>}
            <ChevronDown size={15} className="shrink-0 text-stone" />
          </HeaderPill>
        }
        toggle={
          <ToggleChip on={usersOnly} onClick={() => setUsersOnly((v) => !v)}>
            👥 직장인 추천만
          </ToggleChip>
        }
      >
        <Segmented
          value={kind}
          onChange={pickKind}
          items={[
            ["all", "전체"],
            ["restaurant", "식당"],
            ["cafe", "카페"],
          ]}
        />
        <HeaderPill onClick={() => setFilterOpen(true)} on={tags.length > 0} aria-label="칩으로 거르기" className="ml-auto">
          <SlidersHorizontal size={14} className="shrink-0" />
          필터
          {tags.length > 0 && <span className="font-num flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-primary px-1 text-[11px] text-white">{tags.length}</span>}
        </HeaderPill>
      </CommunityHeader>

      {wp.notReady ? (
        <Empty emoji="🛠️" title="직장인 점심 커뮤니티를 준비하고 있어요" body="조금만 기다려 주세요. 곧 열려요!" />
      ) : !ready ? null : (
        <Feed
          // 기준 위치(내 직장·내 위치·동네)가 있을 때만 위치·반경이 바뀌면 다시 받아요. [전체 보기]는 전국이라 반경을 바꿔도 글이 그대로
          key={center ? `${center.x},${center.y},${radius}` : "all"}
          tick={tick}
          onLoaded={onLoaded}
          center={center}
          origin={origin}
          all={all}
          radius={radius}
          kind={kind}
          tags={tags}
          usersOnly={usersOnly}
          onClearFilters={() => {
            setTags([]);
            setUsersOnly(false);
            setKind("all");
          }}
          onPickCenter={() => setCenterOpen(true)}
          onWrite={write}
        />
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
      <ChipFilterSheet open={filterOpen} onClose={() => setFilterOpen(false)} kind={kind} value={tags} onApply={setTags} />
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
  kind,
  tags,
  usersOnly,
  onClearFilters,
  onPickCenter,
  onWrite,
  origin,
}: {
  tick: number;
  onLoaded: () => void;
  center: ReturnType<typeof useOfficeCenter>["center"];
  all: boolean;
  radius: number;
  kind: KindFilter;
  tags: string[];
  usersOnly: boolean;
  onClearFilters: () => void;
  onPickCenter: () => void;
  onWrite: () => void;
  origin: OfficeCenter | null;
}) {
  const app = useApp();
  const tagKey = tags.join(",");
  const filtered = tags.length > 0 || kind !== "all" || usersOnly;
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

  /** 반경은 기준 위치가 있을 때만 의미가 있어요 ([전체 보기]에서 반경을 바꿔도 다시 받지 않게) */
  const r = center ? radius : 0;
  const query = useCallback(
    (cursor: number) => {
      const p = new URLSearchParams(centerQuery(center, r));
      if (kind !== "all") p.set("kind", kind);
      if (tagKey) p.set("tags", tagKey);
      if (usersOnly) p.set("users", "1");
      p.set("sort", sort);
      if (sort === "mix") p.set("seed", seed);
      p.set("cursor", String(cursor));
      return `/api/office/posts?${p}`;
    },
    [center, r, kind, tagKey, usersOnly, sort, seed],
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

  return (
    <>
      <div className="flex items-center justify-between px-5 pt-3">
        <p className="min-w-0 truncate text-[12px] text-stone">
          {center ? `${center.name} ${radiusLabel(radius)} 안` : all ? "전국 직장인 추천" : "전체 지역"}
          {tags.length > 0 && ` · 칩 ${tags.length}개`}
        </p>
        <div className="flex shrink-0 gap-3 text-[12px] font-semibold">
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

      {/* 결정장애 해결 미니 게임 (글을 못 받아도 보여요) */}
      <div className="px-4 pt-3">
        <GamesEntry />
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
              <PostCard post={p} origin={origin} status={seen.statusOf(seenKey(p), p.createdAt, versionOf(p))} onOpen={() => markRead(seenKey(p), versionOf(p))} />
            </li>
          ))}
          {posts.length === 0 && (
            <li>
              <Empty
                emoji="🍱"
                title={filtered ? "조건에 맞는 추천이 아직 없어요" : center ? "아직 이 근처 추천이 없어요" : "아직 추천이 없어요"}
                body={filtered ? "필터를 바꿔 보세요" : "자주 가는 점심 맛집을 첫 번째로 알려 주세요!"}
                action={filtered ? { label: "필터 모두 풀기", onClick: onClearFilters } : { label: "첫 추천 남기기", onClick: onWrite }}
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
