"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpDown, Loader2, Pencil, Pin, Plus } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { BottomSheet, RouteThumb } from "@/components/ui";
import { ProfileEditSheet, ReorderSheet } from "@/components/ProfileSheets";
import type { TasteProfile } from "@/lib/types";
import { cn } from "@/lib/utils";

export default function MyCoursesPage() {
  const app = useApp();
  const router = useRouter();
  const [selected, setSelected] = useState<string | null>(null); // 기본 미선택
  const [actionOpen, setActionOpen] = useState(false);
  const [editing, setEditing] = useState<{ open: boolean; profile: TasteProfile | null }>({ open: false, profile: null });
  const [reorderOpen, setReorderOpen] = useState(false);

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
            <span
              className={cn(
                "flex h-16 w-16 items-center justify-center rounded-full bg-gray-100 text-3xl ring-offset-2 transition",
                selected === p.id ? "ring-2 ring-primary" : "ring-1 ring-gray-200",
              )}
            >
              {p.emoji}
            </span>
            <span className="w-full truncate text-center text-xs font-medium text-gray-700">{p.name}</span>
          </button>
        ))}
        <button
          onClick={() => app.requireLogin(() => setEditing({ open: true, profile: null }))}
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
        <h2 className="mb-3 text-[15px] font-bold">
          내가 만든 코스 <span className="text-gray-400">{courses.length}</span>
        </h2>
        {courses.length === 0 ? (
          <p className="py-16 text-center text-sm text-gray-400">아직 만든 코스가 없어요.</p>
        ) : (
          <ul className="grid grid-cols-2 gap-x-3 gap-y-5">
            {courses.map((c) => (
              <li key={c.id} className="relative">
                <Link href={`/my-courses/${c.id}`} className="block active:opacity-80">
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
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-gray-100 text-2xl">{selectedProfile.emoji}</span>
              <div>
                <p className="font-bold">{selectedProfile.name}</p>
                <p className="text-xs text-gray-500">취향 카드 {selectedProfile.tasteCardIds.length}개</p>
              </div>
            </div>
            <button
              onClick={() => {
                setActionOpen(false);
                setEditing({ open: true, profile: selectedProfile });
              }}
              className="flex w-full items-center gap-3 rounded-xl px-2 py-3.5 text-left active:bg-gray-50"
            >
              <Pencil size={20} className="text-gray-500" />
              <span>
                <span className="block font-semibold">편집</span>
                <span className="text-xs text-gray-500">취향 카드, 이름, 이모지 바꾸기</span>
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

      <ProfileEditSheet
        open={editing.open}
        profile={editing.profile}
        onClose={() => {
          setEditing({ open: false, profile: null });
          setSelected(null);
        }}
        onSave={async (p) => {
          const exists = app.profiles.some((x) => x.id === p.id);
          try {
            if (exists) await app.updateProfile(p);
            else await app.createProfile({ emoji: p.emoji, name: p.name, tasteCardIds: p.tasteCardIds });
          } catch (e) {
            return fail(e, "프로필을 저장하지 못했어요");
          }
          setEditing({ open: false, profile: null });
          setSelected(null);
          app.toast(exists ? "프로필을 저장했어요" : `'${p.name}' 프로필을 만들었어요`);
        }}
        onDelete={
          app.profiles.length > 1
            ? async (id) => {
                try {
                  await app.deleteProfile(id);
                } catch (e) {
                  return fail(e, "프로필을 삭제하지 못했어요");
                }
                setEditing({ open: false, profile: null });
                setSelected(null);
                app.toast("프로필을 삭제했어요");
              }
            : undefined
        }
      />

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
