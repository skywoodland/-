"use client";

import { use, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bookmark, ChevronRight, ExternalLink, Loader2, MessageCircle, MoreHorizontal, Send, Share2, ThumbsUp, Trash2 } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { BottomSheet, OfficialMark, SubHeader } from "@/components/ui";
import { CourseMap } from "@/components/CourseMap";
import { PostCover, Stars, TagPill } from "@/components/office/cards";
import { PostMenuSheet } from "@/components/office/sheets";
import { api } from "@/lib/api";
import { recordView } from "@/lib/recentViews";
import {
  CATEGORY_EMOJI,
  OFFICE_COMMENT_MAX,
  OFFICE_SITUATIONS,
  priceText,
  timeAgo,
  type OfficeCommentDto,
  type OfficePostDto,
} from "@/lib/office";
import { cn, formatCount } from "@/lib/utils";

export default function OfficePostPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const app = useApp();
  const router = useRouter();
  const [post, setPost] = useState<OfficePostDto | null>(null);
  const [social, setSocial] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState<OfficeCommentDto[] | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [zoom, setZoom] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api<{ post: OfficePostDto; social: boolean }>(`/api/office/posts/${id}`)
      .then((d) => {
        if (!alive) return;
        setPost(d.post);
        setSocial(d.social);
        // [내 계정] > 최근 본 글 (이 기기에만)
        const p = d.post;
        recordView({
          key: `o:${p.id}`,
          kind: "office",
          href: `/community/office/post/${p.id}`,
          title: p.title,
          sub: `${p.place.name} · ${p.place.category}`,
          cover: p.photos[0],
          placeId: p.photos.length ? undefined : p.place.id,
          emoji: CATEGORY_EMOJI[p.place.category],
        });
      })
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
    // 로그인 상태가 바뀌면 나도 추천·저장 여부를 다시 받아요
  }, [id, app.loggedIn]);

  // 댓글은 창을 처음 열 때 받아요
  useEffect(() => {
    if (!commentsOpen || comments || !social) return;
    api<{ comments: OfficeCommentDto[] }>(`/api/office/posts/${id}/comments`)
      .then((d) => setComments(d.comments))
      .catch((e: Error) => {
        app.toast(e.message);
        setComments([]);
      });
  }, [commentsOpen, comments, social, id, app]);

  if (!post)
    return (
      <div>
        <SubHeader title="점심 추천" />
        {error ? (
          <p className="py-24 text-center text-sm text-stone">{error}</p>
        ) : (
          <div className="flex justify-center py-24">
            <Loader2 className="animate-spin text-gray-300" />
          </div>
        )}
      </div>
    );

  const p = post.place;
  const meta = post.meta;
  const sits = OFFICE_SITUATIONS.filter((s) => meta.situations?.includes(s.id));

  const share = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title: post.title, text: `${p.name} · 직장인 점심 추천`, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      app.toast("공유 링크를 복사했어요");
    } catch (e) {
      if ((e as Error).name !== "AbortError") app.toast("링크 복사에 실패했어요");
    }
  };

  const notReady = () => app.toast("댓글·저장은 준비하고 있어요. 조금만 기다려 주세요");

  const like = () =>
    app.requireLogin(async () => {
      const prev = post;
      setPost({ ...post, likedByMe: !post.likedByMe, likes: post.likes + (post.likedByMe ? -1 : 1) });
      try {
        const r = await api<{ liked: boolean; likes: number }>(`/api/office/posts/${post.id}/like`, "POST");
        setPost((x) => (x ? { ...x, likedByMe: r.liked, likes: r.likes } : x));
      } catch (e) {
        setPost(prev);
        app.toast(e instanceof Error ? e.message : "나도 추천을 누르지 못했어요");
      }
    });

  const save = () =>
    app.requireLogin(async () => {
      if (!social) return notReady();
      const prev = post;
      setPost({ ...post, savedByMe: !post.savedByMe, saves: post.saves + (post.savedByMe ? -1 : 1) });
      try {
        const r = await api<{ saved: boolean; saves: number }>(`/api/office/posts/${post.id}/save`, "POST");
        setPost((x) => (x ? { ...x, savedByMe: r.saved, saves: r.saves } : x));
        if (r.saved)
          app.toast("저장했어요. [내 계정] > 저장한 점심에서 볼 수 있어요", { label: "보러 가기", onClick: () => router.push("/community/office/saved") });
      } catch (e) {
        setPost(prev);
        app.toast(e instanceof Error ? e.message : "저장하지 못했어요");
      }
    });

  const submitComment = () =>
    app.requireLogin(async () => {
      const text = draft.trim();
      if (!text || busy) return;
      setBusy(true);
      try {
        const { comment } = await api<{ comment: OfficeCommentDto }>(`/api/office/posts/${post.id}/comments`, "POST", { text });
        setComments((l) => [...(l ?? []), comment]);
        setPost((x) => (x ? { ...x, comments: x.comments + 1 } : x));
        setDraft("");
      } catch (e) {
        app.toast(e instanceof Error ? e.message : "댓글을 남기지 못했어요");
      } finally {
        setBusy(false);
      }
    });

  const deleteComment = async (cid: string) => {
    try {
      await api(`/api/office/posts/${post.id}/comments?commentId=${cid}`, "DELETE");
      setComments((l) => l?.filter((c) => c.id !== cid) ?? null);
      setPost((x) => (x ? { ...x, comments: Math.max(0, x.comments - 1) } : x));
    } catch (e) {
      app.toast(e instanceof Error ? e.message : "댓글을 지우지 못했어요");
    }
  };

  const leave = () => (window.history.length > 1 ? router.back() : router.replace("/community/office"));

  return (
    <div className="pb-24">
      <SubHeader
        title="점심 추천"
        right={
          <>
            <button aria-label="공유" onClick={share} className="flex h-10 w-10 items-center justify-center rounded-full active:bg-sand">
              <Share2 size={20} />
            </button>
            <button aria-label="더 보기" onClick={() => setMenuOpen(true)} className="flex h-10 w-10 items-center justify-center rounded-full active:bg-sand">
              <MoreHorizontal size={20} />
            </button>
          </>
        }
      />

      {/* 사진 (여러 장이면 옆으로 넘겨요) */}
      {post.photos.length > 0 ? (
        <PhotoStrip photos={post.photos} onZoom={setZoom} />
      ) : (
        <PostCover post={post} className="aspect-[4/3] w-full" />
      )}

      <section className="px-5 pt-5">
        <div className="flex items-center gap-2 text-[12px] text-stone">
          <span className="rounded-full bg-sage px-2 py-0.5 text-[11px] font-semibold text-sage-ink">{p.kind === "cafe" ? "카페" : "식당"}</span>
          <span>
            {CATEGORY_EMOJI[p.category]} {p.category}
          </span>
          <span className="ml-auto">{timeAgo(post.createdAt)}</span>
        </div>
        <h1 className="mt-2 text-[21px] leading-snug font-extrabold tracking-[-0.03em]">{post.title}</h1>
        <p className="mt-1 text-[14px] font-semibold text-foreground/80">📍 {p.name}</p>
        {meta.rating && (
          <p className="mt-2 flex items-center gap-1.5">
            <Stars value={meta.rating} size={16} />
            <span className="font-num text-[13px] font-semibold text-primary">{meta.rating}.0</span>
          </p>
        )}

        {post.tip && <p className="mt-3 rounded-2xl bg-sand/60 px-4 py-3 text-[14.5px] leading-relaxed whitespace-pre-line text-foreground/90">{post.tip}</p>}

        {(sits.length > 0 || (meta.hashtags?.length ?? 0) > 0) && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {sits.map((s) => (
              <span key={s.id} className="rounded-full bg-primary-soft px-2.5 py-1 text-xs font-semibold text-primary">
                {s.emoji} {s.label} 추천
              </span>
            ))}
            {meta.hashtags?.map((t) => (
              <span key={t} className="rounded-full bg-sand px-2.5 py-1 text-xs font-semibold text-foreground/75">
                #{t}
              </span>
            ))}
          </div>
        )}
      </section>

      {post.tags.length > 0 && (
        <section className="px-5 pt-6">
          <h2 className="text-[15px] font-bold">이런 점이 좋았어요</h2>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {post.tags.map((t) => (
              <TagPill key={t} kind={p.kind} tag={t} />
            ))}
          </div>
        </section>
      )}

      {meta.menus && meta.menus.length > 0 && (
        <section className="px-5 pt-6">
          <h2 className="text-[15px] font-bold">추천 메뉴</h2>
          <ul className="card mt-2.5 divide-y divide-dashed divide-line-strong px-4">
            {meta.menus.map((m, i) => (
              <li key={`${m.name}-${i}`} className="flex h-11 items-center gap-2 text-[14px]">
                <span className="font-ordinal w-5 text-stone">{String(i + 1).padStart(2, "0")}</span>
                <span className="min-w-0 flex-1 truncate font-medium">{m.name}</span>
                {m.price ? <span className="font-num shrink-0 text-stone">{priceText(m.price)}</span> : null}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* 글쓴이 */}
      <section className="px-4 pt-6">
        <div className="flex items-center gap-3 rounded-2xl bg-gray-50 p-4">
          <span
            className={cn(
              "flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[15px] font-bold",
              post.official ? "bg-ink text-white" : "bg-sage text-sage-ink",
            )}
            aria-hidden
          >
            {post.official ? "맘" : post.author.nickname.slice(0, 1)}
          </span>
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 truncate text-sm font-bold">
              {post.official ? <OfficialMark /> : post.author.nickname}
              {post.mine && <span className="ml-1 text-[11px] font-medium text-primary">· 내 글</span>}
            </p>
            <p className="truncate text-xs text-stone">{post.author.label}</p>
          </div>
        </div>
      </section>

      {/* 가게 */}
      <section className="px-4 pt-6">
        <h2 className="mb-2.5 px-1 text-[15px] font-bold">가게 정보</h2>
        <div className="card overflow-hidden">
          <CourseMap points={[{ emoji: CATEGORY_EMOJI[p.category], name: p.name, x: p.x, y: p.y, sub: p.category, url: `https://place.map.kakao.com/${p.id}` }]} />
          <div className="p-4">
            <p className="text-[15px] font-bold">{p.name}</p>
            <p className="mt-0.5 text-[13px] text-stone">{p.address}</p>
            <div className="mt-3 flex gap-2">
              <a
                href={`https://place.map.kakao.com/${p.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex h-10 items-center gap-1 rounded-full border border-line bg-surface px-3.5 text-[13px] font-semibold"
              >
                카카오맵 <ExternalLink size={13} />
              </a>
              <Link href={`/community/office/place/${p.id}`} className="flex h-10 min-w-0 flex-1 items-center justify-center gap-0.5 rounded-full bg-sand px-3.5 text-[13px] font-semibold">
                <span className="truncate">이 가게 추천 모아 보기</span> <ChevronRight size={15} className="shrink-0" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* 하단 고정 바 */}
      <div className="fixed bottom-0 left-1/2 z-30 flex w-full max-w-[430px] -translate-x-1/2 items-center gap-2 border-t border-line bg-background/92 px-4 pt-2.5 pb-[max(10px,env(safe-area-inset-bottom))] backdrop-blur">
        <button
          onClick={like}
          aria-pressed={post.likedByMe}
          aria-label="나도 추천"
          className={cn("flex w-16 flex-col items-center text-[11px] font-medium", post.likedByMe ? "text-primary" : "text-gray-500")}
        >
          <ThumbsUp size={23} fill={post.likedByMe ? "currentColor" : "none"} />
          <span className="font-num">나도 {formatCount(post.likes)}</span>
        </button>
        <button
          onClick={() => (social ? setCommentsOpen(true) : notReady())}
          aria-label="댓글"
          className="flex w-14 flex-col items-center text-[11px] font-medium text-gray-500"
        >
          <MessageCircle size={23} />
          <span className="font-num">{formatCount(post.comments)}</span>
        </button>
        <button
          onClick={save}
          aria-pressed={post.savedByMe}
          className={cn(
            "flex h-12 flex-1 items-center justify-center gap-1.5 rounded-2xl text-[15px] font-bold",
            post.savedByMe ? "border border-primary bg-primary-soft text-primary" : "bg-primary text-white active:bg-primary-strong",
          )}
        >
          <Bookmark size={18} fill={post.savedByMe ? "currentColor" : "none"} />
          {post.savedByMe ? "저장했어요" : "저장하기"}
        </button>
      </div>

      <BottomSheet open={commentsOpen} onClose={() => setCommentsOpen(false)} title={`댓글 ${post.comments}`}>
        <ul className="flex flex-col gap-4 px-5 pb-4">
          {!comments && (
            <li className="flex justify-center py-6">
              <Loader2 className="animate-spin text-gray-300" />
            </li>
          )}
          {comments?.map((c) => (
            <li key={c.id}>
              <p className="flex items-center text-sm">
                <b className="mr-1.5">{c.nickname}</b>
                <span className="min-w-0 truncate text-xs text-gray-400">
                  {c.label} · {timeAgo(c.createdAt)}
                </span>
                {c.mine && (
                  <button aria-label="댓글 삭제" onClick={() => deleteComment(c.id)} className="ml-auto flex h-8 w-8 shrink-0 items-center justify-center text-gray-300">
                    <Trash2 size={14} />
                  </button>
                )}
              </p>
              <p className="mt-0.5 text-sm break-words whitespace-pre-line text-gray-700">{c.text}</p>
            </li>
          ))}
          {comments?.length === 0 && <li className="py-6 text-center text-sm text-gray-400">첫 댓글을 남겨 보세요. 가 봤다면 꿀팁도 좋아요!</li>}
        </ul>
        <form
          className="sticky bottom-0 flex gap-2 border-t border-line bg-background/92 px-4 py-3 backdrop-blur"
          onSubmit={(e) => {
            e.preventDefault();
            submitComment();
          }}
        >
          <input
            value={draft}
            maxLength={OFFICE_COMMENT_MAX}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="이 가게에 대한 생각을 남겨 주세요"
            data-no-sheet-drag
            className="h-11 flex-1 rounded-full bg-gray-100 px-4 text-sm outline-none focus:ring-2 focus:ring-primary"
          />
          <button aria-label="댓글 등록" disabled={busy || !draft.trim()} className="flex h-11 w-11 items-center justify-center rounded-full bg-primary text-white disabled:opacity-50">
            <Send size={18} />
          </button>
        </form>
      </BottomSheet>

      <PostMenuSheet post={menuOpen ? post : null} onClose={() => setMenuOpen(false)} onDeleted={leave} onHidden={leave} />

      {zoom && (
        <button className="fixed inset-0 z-[70] flex items-center justify-center bg-black/85 p-4" onClick={() => setZoom(null)} aria-label="사진 닫기">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={zoom} alt="" className="max-h-full max-w-full rounded-xl object-contain" />
        </button>
      )}
    </div>
  );
}

/** 옆으로 넘기는 사진 (한 장씩 딱 맞게 멈춰요) + 몇 번째 사진인지 */
function PhotoStrip({ photos, onZoom }: { photos: string[]; onZoom: (u: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  return (
    <div className="relative">
      <div
        ref={ref}
        onScroll={() => {
          const el = ref.current;
          if (el) setIndex(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
        }}
        className="no-scrollbar flex aspect-[4/3] w-full snap-x snap-mandatory overflow-x-auto bg-sand"
      >
        {photos.map((u, i) => (
          <button key={u} onClick={() => onZoom(u)} className="h-full w-full shrink-0 snap-center" aria-label={`사진 ${i + 1} 크게 보기`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={u} alt="" loading={i ? "lazy" : "eager"} draggable={false} className="h-full w-full object-cover" />
          </button>
        ))}
      </div>
      {photos.length > 1 && (
        <span className="font-num absolute right-3 bottom-3 rounded-full bg-black/50 px-2.5 py-0.5 text-[12px] font-medium text-white">
          {index + 1} / {photos.length}
        </span>
      )}
    </div>
  );
}
