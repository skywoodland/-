"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpDown, Loader2, Pencil, Pin, Plus } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { BottomSheet, Modal, RouteThumb } from "@/components/ui";
import { ReorderSheet } from "@/components/ProfileSheets";
import { ProfileAvatar } from "@/components/ProfileAvatar";
import { chipLabels } from "@/lib/taste";
import { cn } from "@/lib/utils";

export default function MyCoursesPage() {
  const app = useApp();
  const router = useRouter();
  const [selected, setSelected] = useState<string | null>(null); // 기본 미선택
  const [actionOpen, setActionOpen] = useState(false);
  const [reorderOpen, setReorderOpen] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const press = useLongPress((id) => {
    navigator.vibrate?.(15);
    setDeleteId(id);
  });
  const deleteTarget = app.myCourses.find((c) => c.id === deleteId);

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await app.deleteCourse(deleteTarget.id);
      app.toast(`'${deleteTarget.title}' 코스를 삭제했어요`);
      setDeleteId(null);
    } catch (e) {
      fail(e, "코스를 삭제하지 못했어요");
    } finally {
      setDeleting(false);
    }
  };

  const selectedProfile = app.profiles.find((p) => p.id === selected) ?? null;
  const courses = [...app.myCourses].sort((a, b) => Number(b.pinned) - Number(a.pinned));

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
        <header className="px-4 pt-4 pb-2">
          <h1 className="text-[22px] font-extrabold">내 코스</h1>
        </header>
        <div className="flex min-h-[60dvh] flex-col items-center justify-center px-8 text-center">
          <p className="text-5xl">🗺️</p>
          <h2 className="mt-4 text-lg font-bold">로그인하고 나만의 코스를 모아 보세요</h2>
          <p className="mt-1 text-sm text-gray-500">취향 프로필을 만들고, AI 코스를 만들어 보관할 수 있어요.</p>
          {app.session.status === "error" && (
            <p className="mt-3 text-xs text-red-500">{app.session.error}</p>
          )}
          <button onClick={() => app.requireLogin(() => {})} className="mt-6 h-12 w-full rounded-xl bg-primary font-bold text-white">
            로그인 / 회원가입
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <header className="px-4 pt-4 pb-2">
        <h1 className="text-[22px] font-extrabold">내 코스</h1>
      </header>

      {/* 취향 프로필 (인스타그램 하이라이트 구조) */}
      <section className="no-scrollbar flex gap-4 overflow-x-auto px-4 py-3">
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
                "h-16 w-16 bg-gray-100 text-3xl ring-offset-2 transition",
                selected === p.id ? "ring-2 ring-primary" : "ring-1 ring-gray-200",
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
          <span className="flex h-16 w-16 items-center justify-center rounded-full border-2 border-dashed border-gray-300 text-gray-400">
            <Plus size={26} />
          </span>
          <span className="text-xs text-gray-400">추가</span>
        </button>
      </section>

      {/* 새 코스 만들기 */}
      <section className="px-4 pt-2 pb-5">
        <button
          onClick={() => app.requireLogin(() => router.push("/my-courses/new"))}
          className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-primary text-[16px] font-bold text-white shadow-[0_6px_16px_-6px_var(--primary)] active:bg-primary-strong"
        >
          <Plus size={22} strokeWidth={2.6} /> 새 코스 만들기
        </button>
      </section>

      {/* 내가 만든 코스 */}
      <section className="px-4 pb-8">
        <h2 className="mb-3 flex items-baseline gap-2 text-[15px] font-bold">
          <span>
            내가 만든 코스 <span className="text-gray-400">{courses.length}</span>
          </span>
          {courses.length > 0 && <span className="text-xs font-normal text-gray-400">길게 누르면 삭제할 수 있어요</span>}
        </h2>
        {courses.length === 0 ? (
          <p className="py-16 text-center text-sm text-gray-400">아직 만든 코스가 없어요.</p>
        ) : (
          <ul className="grid grid-cols-2 gap-x-3 gap-y-5">
            {courses.map((c) => (
              <li key={c.id} className="relative">
                <Link
                  href={`/my-courses/${c.id}`}
                  {...press.bind(c.id)}
                  className="block select-none [-webkit-touch-callout:none] active:opacity-80"
                >
                  {/* 인증 사진이 생기면 사진, 아니면 동선 지도 카드 */}
                  <RouteThumb
                    points={c.stops.map((s) => s.options[s.selected])}
                    className="aspect-square rounded-2xl ring-1 ring-black/5"
                  >
                    {c.coverPhotoUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={c.coverPhotoUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
                    )}
                    <span className="absolute bottom-2 left-2 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-semibold text-gray-700 shadow-sm">
                      {c.stops.length}곳 · {c.source === "ai" ? "AI 코스" : c.region}
                    </span>
                    {c.isNew && (
                      <span className="absolute top-2 left-2 rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-white">
                        NEW
                      </span>
                    )}
                  </RouteThumb>
                  <p className="mt-2 line-clamp-2 text-sm leading-snug font-semibold">
                    {c.verified && <span className="mr-0.5">🏅</span>}
                    {c.title}
                  </p>
                  <p className="mt-0.5 text-xs text-gray-400">
                    {c.region} · {c.day}요일 · {c.stops.length}곳{c.published ? " · 게시 중" : ""}
                  </p>
                </Link>
                <button
                  aria-label={c.pinned ? "상단 고정 해제" : "상단 고정"}
                  aria-pressed={c.pinned}
                  onClick={() => {
                    app.updateMyCourse(c.id, { pinned: !c.pinned });
                    app.toast(c.pinned ? "고정을 해제했어요" : "상단에 고정했어요");
                  }}
                  className={cn(
                    "absolute top-2 right-2 flex h-8 w-8 items-center justify-center rounded-full shadow",
                    c.pinned ? "bg-primary text-white" : "bg-white/85 text-gray-500",
                  )}
                >
                  <Pin size={15} fill={c.pinned ? "currentColor" : "none"} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 프로필 클릭 팝업 */}
      <BottomSheet open={actionOpen} onClose={closeAction}>
        {selectedProfile && (
          <div className="px-5 pb-5">
            <div className="flex items-center gap-3 pb-4">
              <ProfileAvatar emoji={selectedProfile.emoji} url={selectedProfile.avatarUrl} className="h-12 w-12 bg-gray-100 text-2xl" />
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
              className="flex w-full items-center gap-3 rounded-xl px-2 py-3.5 text-left active:bg-gray-50"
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
              className="flex w-full items-center gap-3 rounded-xl px-2 py-3.5 text-left active:bg-gray-50"
            >
              <ArrowUpDown size={20} className="text-gray-500" />
              <span className="font-semibold">순서 바꾸기</span>
            </button>
          </div>
        )}
      </BottomSheet>

      {/* 코스 길게 누르기 → 삭제 확인 */}
      <Modal open={!!deleteTarget} onClose={() => !deleting && setDeleteId(null)}>
        {deleteTarget && (
          <>
            <p className="text-center text-lg font-bold">이 코스를 삭제할까요?</p>
            <p className="mt-2 text-center text-sm break-keep text-gray-500">
              &apos;{deleteTarget.title}&apos;
              {deleteTarget.published ? " · 커뮤니티 게시글과 인증 사진도 함께 사라져요" : ""}
            </p>
            <div className="mt-5 flex gap-2">
              <button
                onClick={() => setDeleteId(null)}
                disabled={deleting}
                className="h-12 flex-1 rounded-xl bg-gray-100 font-semibold text-gray-600"
              >
                취소
              </button>
              <button
                onClick={confirmDelete}
                disabled={deleting}
                className="h-12 flex-1 rounded-xl bg-red-500 font-bold text-white disabled:opacity-50"
              >
                {deleting ? "삭제 중…" : "삭제하기"}
              </button>
            </div>
          </>
        )}
      </Modal>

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
