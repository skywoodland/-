"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpDown, Loader2, LogOut, Pencil, Pin, Plus, Trash2 } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { BottomSheet, NewDot, RouteThumb } from "@/components/ui";
import { DeleteCourseModal } from "@/components/DeleteCourseModal";
import { ReorderSheet } from "@/components/ProfileSheets";
import { ProfileAvatar } from "@/components/ProfileAvatar";
import { chipLabels } from "@/lib/taste";
import { cn } from "@/lib/utils";
import type { MyCourse } from "@/lib/types";

/** 다른 사람이 만든 코스를 공유 링크로 함께 보는 중 */
const joinedOnly = (c: MyCourse) => !!c.shared && c.shared.role !== "owner";

export default function MyCoursesPage() {
  const app = useApp();
  const router = useRouter();
  const [selected, setSelected] = useState<string | null>(null); // 기본 미선택
  const [actionOpen, setActionOpen] = useState(false);
  const [reorderOpen, setReorderOpen] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const press = useLongPress((id) => {
    navigator.vibrate?.(15);
    setDeleteId(id);
  });

  // 함께 보는 코스의 새 활동(빨간 점)을 최신으로
  const { loggedIn, refreshMe } = app;
  useEffect(() => {
    if (loggedIn) refreshMe();
  }, [loggedIn, refreshMe]);

  const selectedProfile = app.profiles.find((p) => p.id === selected) ?? null;
  const courses = [...app.myCourses].sort((a, b) => Number(b.pinned) - Number(a.pinned));
  // 공유 링크로 함께 보기에 들어간 코스는 따로 (내가 만든 코스와 섞지 않아요)
  const own = courses.filter((c) => !joinedOnly(c));
  const joined = courses.filter(joinedOnly);
  const renderCard = (c: (typeof courses)[number]) => {
    const joinedCard = joinedOnly(c);
    return (
      <li key={c.id} className="relative">
        <Link
          href={c.shared?.role === "view" ? `/community/${c.id}` : `/my-courses/${c.id}`}
          {...press.bind(c.id)}
          className="block select-none [-webkit-touch-callout:none]"
        >
          {/* 인증 사진이 생기면 사진, 아니면 동선 지도 카드 */}
          <RouteThumb points={c.stops.map((s) => s.options[s.selected])} className="aspect-square rounded-2xl border border-line">
            {c.coverPhotoUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={c.coverPhotoUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
            )}
            <span className="absolute bottom-2 left-2 rounded-full border border-line bg-white/90 px-2 py-0.5 text-[10px] font-medium text-stone">
              <span className="font-num">{c.stops.length}</span>곳{c.source === "ai" ? " · AI 코스" : ""}
            </span>
            {c.isNew && (
              <span className="absolute top-2 left-2 rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold tracking-wide text-white">
                NEW
              </span>
            )}
          </RouteThumb>
          <p className="mt-2.5 line-clamp-2 text-[14px] leading-snug font-bold tracking-[-0.02em]">
            {c.verified && <span className="mr-0.5">🏅</span>}
            {c.title}
          </p>
          <div className="mt-2 flex flex-wrap gap-1">
            <span className="rounded-full border border-line bg-surface px-2 py-0.5 text-[10.5px] text-stone">{c.region}</span>
            <span className="rounded-full border border-line bg-surface px-2 py-0.5 text-[10.5px] text-stone">{c.day}요일</span>
            {c.published && <span className="rounded-full bg-sage px-2 py-0.5 text-[10.5px] font-medium text-sage-ink">게시 중</span>}
            {c.shared && (
              <span className="rounded-full bg-primary-soft px-2 py-0.5 text-[10.5px] font-semibold text-primary">
                👥 {c.shared.role === "owner" ? `${c.shared.members}명과 함께` : c.shared.role === "edit" ? "함께 편집" : "보기·투표"}
                {c.shared.unread ? ` · 새 활동 ${c.shared.unread}` : ""}
              </span>
            )}
          </div>
          {joinedCard && c.shared?.ownerNickname && <p className="mt-1 truncate text-[11px] text-stone">by {c.shared.ownerNickname}</p>}
        </Link>
        {/* 다른 사람이 고치거나 투표했으면 빨간 점 (알림 받기를 켠 코스만) */}
        {!!c.shared?.unread && <NewDot status="updated" className="top-0 right-auto -left-1" />}
        {!joinedCard && (
          <button
            aria-label={c.pinned ? "상단 고정 해제" : "상단 고정"}
            aria-pressed={c.pinned}
            onClick={() => {
              app.updateMyCourse(c.id, { pinned: !c.pinned });
              app.toast(c.pinned ? "고정을 해제했어요" : "상단에 고정했어요");
            }}
            className={cn(
              "absolute top-2 right-2 flex h-8 w-8 items-center justify-center rounded-full border",
              c.pinned ? "border-primary bg-primary text-white" : "border-line bg-white/90 text-stone",
            )}
          >
            <Pin size={15} fill={c.pinned ? "currentColor" : "none"} />
          </button>
        )}
        <button
          aria-label={joinedCard ? `${c.title} 함께 보기에서 나가기` : `${c.title} 삭제`}
          onClick={() => setDeleteId(c.id)}
          className={cn(
            "absolute top-2 flex h-8 w-8 items-center justify-center rounded-full border border-line bg-white/90 text-stone active:bg-white",
            joinedCard ? "right-2" : "right-11",
          )}
        >
          {joinedCard ? <LogOut size={15} /> : <Trash2 size={15} />}
        </button>
      </li>
    );
  };

  const closeAction = () => {
    setActionOpen(false);
    setSelected(null);
  };
  const fail = (e: unknown, fallback: string) => app.toast(e instanceof Error ? e.message : fallback);

  if (app.session.status === "loading") {
    return (
      <div className="flex min-h-[70dvh] items-center justify-center">
        <Loader2 className="animate-spin text-gray-300" />
      </div>
    );
  }
  if (!app.loggedIn) {
    return (
      <div>
        <header className="px-5 pt-6 pb-2">
          <p className="font-num text-[11px] font-medium tracking-[0.18em] text-stone uppercase">My Courses</p>
          <h1 className="mt-0.5 text-[24px] font-extrabold tracking-[-0.03em]">내 코스</h1>
        </header>
        <div className="flex min-h-[60dvh] flex-col items-center justify-center px-8 text-center">
          <p className="text-5xl">🗺️</p>
          <h2 className="mt-4 text-lg font-bold">로그인하고 나만의 코스를 모아 보세요</h2>
          <p className="mt-1 text-sm text-gray-500">취향 프로필을 만들고, AI 코스를 만들어 보관할 수 있어요.</p>
          {app.session.status === "error" && (
            <p className="mt-3 text-xs text-red-500">{app.session.error}</p>
          )}
          <button onClick={() => app.requireLogin(() => {})} className="mt-6 h-12 w-full rounded-2xl bg-primary font-bold text-white active:bg-primary-strong">
            로그인 / 회원가입
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <header className="px-5 pt-6 pb-2">
        <p className="font-num text-[11px] font-medium tracking-[0.18em] text-stone uppercase">My Courses</p>
          <h1 className="mt-0.5 text-[24px] font-extrabold tracking-[-0.03em]">내 코스</h1>
      </header>

      {/* 취향 프로필 (인스타그램 하이라이트 구조) */}
      <section className="no-scrollbar flex gap-4 overflow-x-auto px-5 py-3">
        {app.profiles.map((p) => (
          <button
            key={p.id}
            onClick={() => {
              setSelected(p.id);
              setActionOpen(true);
            }}
            className="flex w-16 shrink-0 flex-col items-center gap-1.5"
          >
            <ProfileAvatar
              emoji={p.emoji}
              url={p.avatarUrl}
              className={cn(
                "h-16 w-16 bg-sand text-3xl ring-offset-2 ring-offset-background transition",
                selected === p.id ? "ring-2 ring-primary" : "ring-1 ring-line",
              )}
            />
            <span className="w-full truncate text-center text-xs font-medium text-gray-700">{p.name}</span>
          </button>
        ))}
        <button
          onClick={() => app.requireLogin(() => router.push("/profile/new"))}
          className="flex w-16 shrink-0 flex-col items-center gap-1.5"
          aria-label="프로필 추가"
        >
          <span className="flex h-16 w-16 items-center justify-center rounded-full border border-dashed border-line-strong bg-surface text-stone">
            <Plus size={26} />
          </span>
          <span className="text-xs text-gray-400">추가</span>
        </button>
      </section>

      {/* 새 코스 만들기 */}
      <section className="px-5 pt-2 pb-6">
        <button
          onClick={() => app.requireLogin(() => router.push("/my-courses/new"))}
          className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-primary text-[16px] font-bold tracking-[-0.02em] text-white active:bg-primary-strong"
        >
          <Plus size={22} strokeWidth={2.6} /> 새 코스 만들기
        </button>
      </section>

      {/* 내가 만든 코스 */}
      <section className="px-5 pb-10">
        <h2 className="mb-4 flex items-baseline gap-2 border-t border-line pt-5 text-[15px] font-bold">
          <span>
            내가 만든 코스 <span className="font-num font-medium text-stone">{String(own.length).padStart(2, "0")}</span>
          </span>
          {own.length > 0 && <span className="ml-auto text-[11px] font-normal tracking-normal text-stone/80">길게 누르면 삭제</span>}
        </h2>
        {own.length === 0 ? (
          <p className="py-16 text-center text-sm text-gray-400">아직 만든 코스가 없어요.</p>
        ) : (
          <ul className="grid grid-cols-2 gap-x-3 gap-y-6">
            {own.map(renderCard)}
          </ul>
        )}
      </section>

      {/* 공유 링크로 함께 보는 코스 (친구·연인이 보낸 코스) */}
      {joined.length > 0 && (
        <section className="px-5 pb-10">
          <h2 className="mb-1 flex items-baseline gap-2 border-t border-line pt-5 text-[15px] font-bold">
            함께 보는 코스 <span className="font-num font-medium text-stone">{String(joined.length).padStart(2, "0")}</span>
          </h2>
          <p className="mb-4 text-[12px] text-stone">친구가 공유한 원본 코스예요. 고치거나 투표하면 모두에게 보여요.</p>
          <ul className="grid grid-cols-2 gap-x-3 gap-y-6">{joined.map(renderCard)}</ul>
        </section>
      )}

      {/* 프로필 클릭 팝업 */}
      <BottomSheet open={actionOpen} onClose={closeAction}>
        {selectedProfile && (
          <div className="px-5 pb-5">
            <div className="flex items-center gap-3 pb-4">
              <ProfileAvatar emoji={selectedProfile.emoji} url={selectedProfile.avatarUrl} className="h-12 w-12 bg-sand text-2xl" />
              <div className="min-w-0">
                <p className="truncate font-bold">{selectedProfile.name}</p>
                <p className="truncate text-xs text-gray-500">{chipLabels(selectedProfile.tasteCardIds).slice(0, 4).join(" · ") || "취향을 골라 주세요"}</p>
              </div>
            </div>
            <button
              onClick={() => {
                setActionOpen(false);
                setSelected(null);
                router.push(`/profile/${selectedProfile.id}/edit`);
              }}
              className="flex w-full items-center gap-3 rounded-2xl px-2 py-3.5 text-left active:bg-sand"
            >
              <Pencil size={20} className="text-gray-500" />
              <span>
                <span className="block font-semibold">편집</span>
                <span className="text-xs text-gray-500">취향, 이름, 사진 바꾸기</span>
              </span>
            </button>
            <button
              onClick={() => {
                setActionOpen(false);
                setSelected(null);
                setReorderOpen(true);
              }}
              className="flex w-full items-center gap-3 rounded-2xl px-2 py-3.5 text-left active:bg-sand"
            >
              <ArrowUpDown size={20} className="text-gray-500" />
              <span className="font-semibold">순서 바꾸기</span>
            </button>
          </div>
        )}
      </BottomSheet>

      {/* 🗑️ 버튼·카드 길게 누르기 → 삭제 확인 */}
      <DeleteCourseModal courseId={deleteId} onClose={() => setDeleteId(null)} />

      <ReorderSheet
        open={reorderOpen}
        profiles={app.profiles}
        onClose={() => setReorderOpen(false)}
        onSave={async (list) => {
          setReorderOpen(false);
          try {
            await app.reorderProfiles(list);
            app.toast("순서를 바꿨어요");
          } catch (e) {
            fail(e, "순서를 저장하지 못했어요");
          }
        }}
      />
    </div>
  );
}

/** 0.5초 길게 누르면 onLong(id). 길게 누른 뒤에는 링크 이동(클릭)을 막고, 손가락이 움직이면(스크롤) 취소해요 */
function useLongPress(onLong: (id: string) => void, ms = 500) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const origin = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);
  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  return {
    bind: (id: string) => ({
      onPointerDown: (e: React.PointerEvent) => {
        fired.current = false;
        origin.current = { x: e.clientX, y: e.clientY };
        cancel();
        timer.current = setTimeout(() => {
          fired.current = true;
          onLong(id);
        }, ms);
      },
      onPointerMove: (e: React.PointerEvent) => {
        const o = origin.current;
        if (o && Math.hypot(e.clientX - o.x, e.clientY - o.y) > 10) cancel();
      },
      onPointerUp: cancel,
      onPointerCancel: cancel,
      onPointerLeave: cancel,
      // 휴대폰 기본 '링크 길게 누르기' 메뉴 대신 삭제 팝업
      onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
      onClick: (e: React.MouseEvent) => {
        if (fired.current) {
          e.preventDefault();
          fired.current = false;
        }
      },
    }),
  };
}
