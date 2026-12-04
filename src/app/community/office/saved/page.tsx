"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { SubHeader } from "@/components/ui";
import { PostCard } from "@/components/office/cards";
import { useWorkplace } from "@/components/office/hooks";
import { api } from "@/lib/api";
import type { OfficePostDto } from "@/lib/office";

/** 저장한 점심 (최근 저장 순) */
export default function SavedLunchPage() {
  const app = useApp();
  const wp = useWorkplace();
  /** 내 직장에서 몇 m인지 글마다 */
  const origin = wp.workplace ? { source: "workplace" as const, name: wp.workplace.areaName, x: wp.workplace.x, y: wp.workplace.y } : null;
  const [posts, setPosts] = useState<OfficePostDto[] | null>(null);
  const [next, setNext] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);

  useEffect(() => {
    if (!app.loggedIn) return;
    let alive = true;
    api<{ posts: OfficePostDto[]; nextCursor: number | null }>("/api/office/saved")
      .then((d) => {
        if (!alive) return;
        setPosts(d.posts);
        setNext(d.nextCursor);
      })
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [app.loggedIn]);

  const loadMore = async () => {
    if (next === null) return;
    setMore(true);
    try {
      const d = await api<{ posts: OfficePostDto[]; nextCursor: number | null }>(`/api/office/saved?cursor=${next}`);
      setPosts((l) => [...(l ?? []), ...d.posts]);
      setNext(d.nextCursor);
    } catch (e) {
      app.toast(e instanceof Error ? e.message : "더 불러오지 못했어요");
    } finally {
      setMore(false);
    }
  };

  return (
    <div>
      <SubHeader title="저장한 점심" />
      {app.session.status === "loading" ? null : !app.loggedIn ? (
        <div className="flex min-h-[60dvh] flex-col items-center justify-center px-8 text-center">
          <p className="text-5xl">🔖</p>
          <h2 className="mt-4 text-lg font-bold">로그인하고 점심 맛집을 저장해 보세요</h2>
          <button onClick={() => app.requireLogin(() => {})} className="mt-6 h-12 w-full rounded-2xl bg-primary font-bold text-white active:bg-primary-strong">
            로그인 / 회원가입
          </button>
        </div>
      ) : error ? (
        <p className="mx-5 mt-4 rounded-2xl bg-primary-soft px-3 py-2.5 text-sm text-primary-strong">{error}</p>
      ) : !posts ? (
        <div className="flex justify-center py-24">
          <Loader2 className="animate-spin text-gray-300" />
        </div>
      ) : posts.length === 0 ? (
        <div className="flex flex-col items-center px-8 py-20 text-center">
          <p className="text-4xl">🔖</p>
          <p className="mt-3 text-[15px] font-bold">아직 저장한 점심이 없어요</p>
          <p className="mt-1 text-[13px] leading-relaxed text-stone">추천 글에서 [저장하기]를 누르면 여기에 모여요</p>
          <Link href="/community/office" className="mt-5 flex h-11 items-center rounded-full bg-primary px-5 text-sm font-bold text-white active:bg-primary-strong">
            직장인 점심 둘러보기
          </Link>
        </div>
      ) : (
        <ul className="flex flex-col gap-4 px-4 pt-4 pb-10">
          {posts.map((p) => (
            <li key={p.id}>
              <PostCard post={p} origin={origin} />
            </li>
          ))}
          {next !== null && (
            <li>
              <button onClick={loadMore} disabled={more} className="h-11 w-full rounded-full border border-line bg-surface text-sm font-semibold text-stone">
                {more ? "불러오는 중…" : "더 보기"}
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
