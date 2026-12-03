"use client";

import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, Loader2, Plus } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { SubHeader } from "@/components/ui";
import { PlaceThumb, PostCard } from "@/components/office/cards";
import { PostMenuSheet } from "@/components/office/sheets";
import { api } from "@/lib/api";
import { chipOfOffice, type OfficePlaceDto, type OfficePostDto } from "@/lib/office";

export default function OfficePlacePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const app = useApp();
  const router = useRouter();
  const [place, setPlace] = useState<OfficePlaceDto | null | undefined>(undefined);
  const [posts, setPosts] = useState<OfficePostDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [menuPost, setMenuPost] = useState<OfficePostDto | null>(null);

  useEffect(() => {
    let alive = true;
    Promise.all([
      api<{ place: OfficePlaceDto | null }>(`/api/office/places/${id}`),
      api<{ posts: OfficePostDto[] }>(`/api/office/posts?placeId=${id}&sort=popular`),
    ])
      .then(([p, l]) => {
        if (!alive) return;
        setPlace(p.place);
        setPosts(l.posts);
      })
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [id]);

  // 집계가 아직 안 됐으면(방금 쓴 글) 첫 글로 가게 정보를 채워요
  const first = posts?.[0]?.place;
  const info = place ?? (first ? { ...first, postCount: posts!.length, likeCount: 0, topTags: [], summary: null } : null);
  const maxCount = Math.max(1, ...(place?.topTags.map(([, n]) => n) ?? [1]));

  const like = (p: OfficePostDto) =>
    app.requireLogin(async () => {
      try {
        const r = await api<{ liked: boolean; likes: number }>(`/api/office/posts/${p.id}/like`, "POST");
        setPosts((l) => l?.map((x) => (x.id === p.id ? { ...x, likedByMe: r.liked, likes: r.likes } : x)) ?? null);
      } catch (e) {
        app.toast(e instanceof Error ? e.message : "나도 추천을 누르지 못했어요");
      }
    });

  const recommend = () =>
    app.requireLogin(() => {
      if (!info) return;
      const mine = posts?.find((p) => p.mine);
      if (mine) return router.push(`/community/office/write?edit=${mine.id}`);
      const q = new URLSearchParams({ place: info.id, name: info.name, x: String(info.x), y: String(info.y), kind: info.kind, category: info.category, sub: `${info.category} · ${info.address}` });
      router.push(`/community/office/write?${q}`);
    });

  if (error)
    return (
      <div>
        <SubHeader title="가게" />
        <p className="mx-5 mt-4 rounded-2xl bg-primary-soft px-3 py-2.5 text-sm text-primary-strong">{error}</p>
      </div>
    );
  if (place === undefined || !posts)
    return (
      <div>
        <SubHeader title="가게" />
        <div className="flex justify-center py-24">
          <Loader2 className="animate-spin text-gray-300" />
        </div>
      </div>
    );
  if (!info)
    return (
      <div>
        <SubHeader title="가게" />
        <p className="py-24 text-center text-sm text-stone">아직 이 가게에 남은 추천이 없어요</p>
      </div>
    );

  const myPost = posts.find((p) => p.mine);
  return (
    <div className="pb-28">
      <SubHeader title={info.name} />
      <PlaceThumb id={info.id} category={info.category} size="lg" className="aspect-[16/9] w-full rounded-none" />

      <section className="px-5 pt-4">
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-sage px-2 py-0.5 text-[11px] font-semibold text-sage-ink">{info.kind === "cafe" ? "카페" : "식당"}</span>
          <span className="text-[12px] text-stone">{info.category}</span>
        </div>
        <h1 className="mt-1.5 text-[22px] leading-tight font-extrabold tracking-[-0.03em]">{info.name}</h1>
        <p className="mt-1 text-[13px] text-stone">{info.address}</p>
        <div className="mt-3 flex gap-2">
          <a
            href={`https://place.map.kakao.com/${info.id}`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex h-10 items-center gap-1 rounded-full border border-line bg-surface px-3.5 text-[13px] font-semibold text-foreground"
          >
            카카오맵 <ExternalLink size={13} />
          </a>
        </div>
      </section>

      <section className="mx-4 mt-5 rounded-2xl bg-sand/70 px-4 py-3.5">
        <p className="text-[12px] font-semibold text-stone">
          직장인 <b className="font-num text-primary">{info.postCount}</b>명 추천
        </p>
        <p className="mt-1 text-[15px] leading-relaxed text-foreground">
          {info.summary ?? "추천이 더 모이면 근처 직장인들의 이야기를 한눈에 정리해 드려요."}
        </p>
      </section>

      {place && place.topTags.length > 0 && (
        <section className="px-5 pt-6">
          <h2 className="text-[16px] font-bold">이런 점이 좋았어요</h2>
          <ul className="mt-3 flex flex-col gap-1.5">
            {place.topTags.map(([k, n]) => {
              const c = chipOfOffice(place.kind, k);
              if (!c) return null;
              return (
                <li key={k} className="relative overflow-hidden rounded-xl border border-line bg-surface">
                  <span className="absolute inset-y-0 left-0 bg-primary-soft" style={{ width: `${Math.round((n / maxCount) * 100)}%` }} aria-hidden />
                  <span className="relative flex h-10 items-center gap-2 px-3 text-[14px]">
                    <span aria-hidden>{c.emoji}</span>
                    <span className="flex-1 font-medium">&ldquo;{c.label}&rdquo;</span>
                    <span className="font-num font-bold text-primary">{n}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="px-4 pt-7">
        <h2 className="px-1 text-[16px] font-bold">
          추천 글 <span className="font-num text-[13px] font-medium text-stone">{posts.length}</span>
        </h2>
        <ul className="mt-3 flex flex-col gap-3">
          {posts.map((p) => (
            <li key={p.id}>
              <PostCard post={p} onLike={like} onMore={setMenuPost} hidePlace />
            </li>
          ))}
        </ul>
      </section>

      <div className="fixed bottom-0 left-1/2 z-30 w-full max-w-[430px] -translate-x-1/2 border-t border-line bg-background/95 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur">
        <button onClick={recommend} className="flex h-12 w-full items-center justify-center gap-1 rounded-2xl bg-primary text-[15px] font-bold text-white active:bg-primary-strong">
          {myPost ? (
            "내 추천 고치기"
          ) : (
            <>
              <Plus size={18} /> 이 가게 추천하기
            </>
          )}
        </button>
      </div>
      <PostMenuSheet
        post={menuPost}
        onClose={() => setMenuPost(null)}
        onDeleted={(pid) => setPosts((l) => l?.filter((x) => x.id !== pid) ?? null)}
        onHidden={(pid) => setPosts((l) => l?.filter((x) => x.id !== pid) ?? null)}
      />
    </div>
  );
}
