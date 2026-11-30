"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Heart, MessageCircle, Plus, Share2, Hash, Send, Lock } from "lucide-react";
import { COMMUNITY_COURSES, TASTE_CARDS, courseFromCommunity, placeOf } from "@/lib/mock";
import { useApp } from "@/components/AppProvider";
import { BottomSheet, MockPhoto, SubHeader, VerifiedMark } from "@/components/ui";
import { CourseMap } from "@/components/CourseMap";
import type { PhotoTag } from "@/lib/types";
import { cn, formatCount, formatHHMM } from "@/lib/utils";

export default function CourseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const app = useApp();
  const course = COMMUNITY_COURSES.find((c) => c.id === id);
  const [openTag, setOpenTag] = useState<string | null>(null);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [draft, setDraft] = useState("");

  if (!course) {
    return (
      <div>
        <SubHeader title="코스" />
        <p className="py-24 text-center text-gray-400">코스를 찾을 수 없어요.</p>
      </div>
    );
  }

  const places = course.stops.map((s) => placeOf(course.region, s.slot, s.idx));
  const isLiked = !!app.liked[course.id];
  const likes = course.likes + (isLiked ? 1 : 0);
  const comments = app.comments[course.id] ?? [];

  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      app.toast("공유 링크를 복사했어요");
    } catch {
      app.toast("링크 복사에 실패했어요");
    }
  };

  const saveToMine = () =>
    app.requireLogin(async () => {
      try {
        const mine = await app.saveCourse({ ...courseFromCommunity(course), profileId: undefined });
        app.markSaved(course.id);
        app.toast("내 코스에 담았어요", { label: "편집하기", onClick: () => router.push(`/my-courses/${mine.id}`) });
      } catch (e) {
        app.toast(e instanceof Error ? e.message : "내 코스에 담지 못했어요");
      }
    });

  return (
    <div className="pb-24" onClick={() => setOpenTag(null)}>
      <SubHeader
        title={course.region}
        right={
          <button aria-label="공유" onClick={share} className="flex h-10 w-10 items-center justify-center rounded-full active:bg-gray-100">
            <Share2 size={20} />
          </button>
        }
      />

      <CourseMap points={places.map((p) => ({ emoji: p.emoji, name: p.name, x: p.x, y: p.y }))} />

      <section className="px-4 pt-5">
        <div className="flex items-start gap-1.5">
          <h1 className="flex-1 text-[21px] leading-snug font-extrabold">{course.title}</h1>
          {course.verified && <VerifiedMark className="text-2xl" />}
        </div>
        <p className="mt-2 text-[15px] text-gray-600">{course.summary}</p>
        {course.verified && (
          <p className="mt-2 inline-flex rounded-full bg-primary-soft px-2.5 py-1 text-xs font-semibold text-primary">
            🏅 작성자가 모든 장소를 실제로 방문해 사진으로 인증했어요
          </p>
        )}

        {/* 게시자 취향 카드 */}
        <div className="mt-5 rounded-2xl bg-gray-50 p-4">
          <div className="flex items-center gap-2">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-xl shadow-sm">
              {course.author.tastePublic && course.author.profile ? course.author.profile.emoji : "🙂"}
            </span>
            <div>
              <p className="text-sm font-bold">{course.author.nickname}</p>
              <p className="text-xs text-gray-500">
                {course.author.tastePublic && course.author.profile
                  ? `'${course.author.profile.name}' 프로필로 만든 코스`
                  : "게시자"}
              </p>
            </div>
          </div>
          {course.author.tastePublic && course.author.profile ? (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {course.author.profile.tasteCardIds.map((tid) => {
                const t = TASTE_CARDS.find((x) => x.id === tid);
                return t ? (
                  <span key={tid} className="rounded-full bg-white px-2.5 py-1 text-xs font-medium shadow-sm">
                    {t.emoji} {t.label}
                  </span>
                ) : null;
              })}
            </div>
          ) : (
            <p className="mt-3 flex items-center gap-1 text-xs text-gray-400">
              <Lock size={12} /> 게시자가 취향 카드를 비공개로 설정했어요
            </p>
          )}
        </div>
      </section>

      {/* 타임라인 */}
      <section className="mt-6 px-4">
        <h2 className="mb-1 text-[17px] font-bold">코스 타임라인</h2>
        <p className="mb-4 text-xs text-gray-400">사진 위 + 는 메뉴, # 는 스팟 정보예요. 눌러서 확인해 보세요.</p>
        <ol className="relative flex flex-col gap-7 border-l-2 border-dashed border-gray-200 pl-5">
          {places.map((p, i) => (
            <li key={p.id} className="relative">
              <span className="absolute top-0 -left-[31px] flex h-6 w-6 items-center justify-center rounded-full bg-primary text-xs font-bold text-white ring-4 ring-white">
                {i + 1}
              </span>
              <p className="text-xs font-semibold text-primary">{formatHHMM(course.stops[i].time)}</p>
              <p className="mt-0.5 text-base font-bold">
                {p.name} <span className="text-xs font-normal text-gray-400">{p.category}</span>
              </p>
              <MockPhoto place={p} className="mt-2 aspect-square rounded-2xl" emojiSize="text-8xl">
                {p.menuTags.map((t, ti) => (
                  <TagPin key={`m${ti}`} kind="menu" tag={t} id={`${i}-m${ti}`} open={openTag} setOpen={setOpenTag} />
                ))}
                {p.spotTags.map((t, ti) => (
                  <TagPin key={`s${ti}`} kind="spot" tag={t} id={`${i}-s${ti}`} open={openTag} setOpen={setOpenTag} />
                ))}
              </MockPhoto>
              <p className="mt-2 text-sm text-gray-600">{p.summary[0]}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* 하단 고정 바 */}
      <div className="fixed bottom-0 left-1/2 z-30 flex w-full max-w-[430px] -translate-x-1/2 items-center gap-2 border-t border-gray-100 bg-white px-4 pt-2.5 pb-[max(10px,env(safe-area-inset-bottom))]">
        <button
          onClick={(e) => {
            e.stopPropagation();
            app.toggleLike(course.id);
          }}
          className={cn("flex w-14 flex-col items-center text-[11px] font-medium", isLiked ? "text-primary" : "text-gray-500")}
          aria-pressed={isLiked}
        >
          <Heart size={24} fill={isLiked ? "currentColor" : "none"} />
          {formatCount(likes)}
        </button>
        <button
          onClick={(e) => {
            e.stopPropagation();
            setCommentsOpen(true);
          }}
          className="flex w-14 flex-col items-center text-[11px] font-medium text-gray-500"
        >
          <MessageCircle size={24} />
          {comments.length}
        </button>
        <button
          onClick={(e) => {
            e.stopPropagation();
            saveToMine();
          }}
          className="h-12 flex-1 rounded-xl bg-primary text-[15px] font-bold text-white active:bg-primary-strong"
        >
          내 코스로 담기
        </button>
      </div>

      <BottomSheet open={commentsOpen} onClose={() => setCommentsOpen(false)} title={`댓글 ${comments.length}`}>
        <ul className="flex flex-col gap-4 px-5 pb-4">
          {comments.map((c) => (
            <li key={c.id}>
              <p className="text-sm">
                <b className="mr-1.5">{c.nickname}</b>
                <span className="text-xs text-gray-400">{c.ago}</span>
              </p>
              <p className="mt-0.5 text-sm text-gray-700">{c.text}</p>
            </li>
          ))}
          {comments.length === 0 && <li className="py-6 text-center text-sm text-gray-400">첫 댓글을 남겨 보세요.</li>}
        </ul>
        <form
          className="sticky bottom-0 flex gap-2 border-t border-gray-100 bg-white px-4 py-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!draft.trim()) return;
            app.requireLogin(() => {
              app.addComment(course.id, draft.trim());
              setDraft("");
            });
          }}
        >
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="코스에 대한 생각을 남겨 주세요"
            className="h-11 flex-1 rounded-full bg-gray-100 px-4 text-sm outline-none focus:ring-2 focus:ring-primary"
          />
          <button aria-label="댓글 등록" className="flex h-11 w-11 items-center justify-center rounded-full bg-primary text-white">
            <Send size={18} />
          </button>
        </form>
      </BottomSheet>
    </div>
  );
}

function TagPin({
  kind,
  tag,
  id,
  open,
  setOpen,
}: {
  kind: "menu" | "spot";
  tag: PhotoTag;
  id: string;
  open: string | null;
  setOpen: (v: string | null) => void;
}) {
  const isOpen = open === id;
  const Icon = kind === "menu" ? Plus : Hash;
  const below = tag.y < 45;
  return (
    <div className="absolute" style={{ left: `${tag.x}%`, top: `${tag.y}%` }}>
      <button
        aria-label={`${kind === "menu" ? "메뉴" : "스팟"} 태그: ${tag.label}`}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(isOpen ? null : id);
        }}
        className={cn(
          "flex h-7 -translate-x-1/2 -translate-y-1/2 items-center gap-0.5 rounded-full px-2 text-xs font-bold shadow-md ring-2 ring-white/70",
          kind === "menu" ? "bg-white text-gray-900" : "bg-gray-900/80 text-white",
        )}
      >
        <Icon size={13} strokeWidth={3} />
        {kind === "menu" ? "메뉴" : "스팟"}
      </button>
      {isOpen && (
        <div
          onClick={(e) => e.stopPropagation()}
          className={cn(
            "absolute z-10 w-48 animate-pop-in rounded-xl bg-white p-3 text-left shadow-xl",
            below ? "top-5" : "bottom-5",
          )}
          style={tag.x > 60 ? { right: -16 } : tag.x < 40 ? { left: -16 } : { left: -96 }}
        >
          <p className="text-[11px] font-semibold text-primary">{kind === "menu" ? "+ 메뉴 태그" : "# 스팟 태그"}</p>
          <p className="mt-0.5 text-sm font-bold">{tag.label}</p>
          <p className="mt-0.5 text-xs text-gray-500">{tag.detail}</p>
        </div>
      )}
    </div>
  );
}
