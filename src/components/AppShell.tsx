"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { CircleUserRound, Loader2, Route, TriangleAlert, Users, X } from "lucide-react";
import { useApp } from "./AppProvider";
import { BottomSheet } from "./ui";
import { DesktopDragScroll } from "./DesktopScroll";
import { lastCommunityPath } from "./CommunityTabs";
import { TAB_RETAP_EVENT } from "./PullToRefresh";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/my-courses", label: "내 코스", icon: Route },
  { href: "/community", label: "커뮤니티", icon: Users },
  { href: "/account", label: "내 계정", icon: CircleUserRound },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  // 상세/에디터·온보딩 같은 화면에서는 탭바를 숨깁니다. (직장인 점심 첫 화면은 커뮤니티 탭이라 보여요)
  const isSubPage =
    pathname !== "/community/office" && (pathname.split("/").filter(Boolean).length >= 2 || pathname.startsWith("/onboarding"));
  useOnboardingGate(pathname);

  return (
    <div className="relative mx-auto min-h-dvh w-full max-w-[430px] bg-background min-[431px]:border-x min-[431px]:border-line">
      <DesktopDragScroll />
      <CompletionBanner pathname={pathname} />
      <main className={cn(!isSubPage && "pb-20")}>{children}</main>
      {!isSubPage && <BottomNav pathname={pathname} />}
      <Toasts lifted={!isSubPage} />
      <LoginSheet />
    </div>
  );
}

/** 가입을 덜 마친 회원(약관·닉네임·첫 프로필)은 어느 화면에 있든 온보딩으로 */
function useOnboardingGate(pathname: string) {
  const { session, me, profiles } = useApp();
  const router = useRouter();
  const needs = session.status === "member" && !!me && (!me.termsAgreed || !me.nickname || profiles.length === 0);
  useEffect(() => {
    // 약관·닉네임까지 마쳤다면 첫 프로필은 /profile/new 에서 만들어요
    const makingFirstProfile = pathname === "/profile/new" && !!me?.termsAgreed && !!me?.nickname;
    if (needs && !makingFirstProfile && !pathname.startsWith("/onboarding") && !pathname.startsWith("/auth-error")) router.replace("/onboarding");
  }, [needs, pathname, router, me]);
}

function BottomNav({ pathname }: { pathname: string }) {
  // [커뮤니티] 탭은 마지막으로 본 쪽(코스 / 직장인 점심)으로 열어요
  const [communityHref, setCommunityHref] = useState("/community");
  // 함께 보는 코스에 안 본 활동(편집·투표)이 있으면 [내 코스] 탭에 빨간 점
  const { myCourses } = useApp();
  const sharedUnread = myCourses.some((c) => !!c.shared?.unread);
  useEffect(() => setCommunityHref(lastCommunityPath()), [pathname]);
  return (
    <nav className="fixed bottom-0 left-1/2 z-30 w-full max-w-[430px] -translate-x-1/2 border-t border-line bg-background/92 pb-[env(safe-area-inset-bottom)] backdrop-blur">
      <ul className="grid grid-cols-3">
        {TABS.map(({ href, label, icon: Icon }) => {
          const active = pathname.startsWith(href);
          return (
            <li key={href}>
              <Link
                href={href === "/community" && !active ? communityHref : href}
                onClick={(e) => {
                  // 지금 보고 있는 탭 첫 화면에서 한 번 더 누르면 이동 대신 맨 위로 + 새로고침
                  // (커뮤니티는 코스·직장인 점심 둘 다 탭 첫 화면)
                  const home = href === "/community" ? pathname === "/community" || pathname === "/community/office" : pathname === href;
                  if (!home) return;
                  e.preventDefault();
                  window.scrollTo({ top: 0, behavior: "smooth" });
                  window.dispatchEvent(new Event(TAB_RETAP_EVENT));
                }}
                className={cn(
                  "flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-semibold tracking-[-0.02em]",
                  active ? "text-primary" : "text-stone/70",
                )}
              >
                <span className="relative">
                  <Icon size={23} strokeWidth={active ? 2.2 : 1.6} />
                  {href === "/my-courses" && sharedUnread && (
                    <span className="absolute -top-0.5 -right-1 h-2.5 w-2.5 rounded-full bg-alert ring-2 ring-background" aria-label="함께 보는 코스에 새 활동" />
                  )}
                </span>
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function CompletionBanner({ pathname }: { pathname: string }) {
  const { generation, clearGeneration, cancelGeneration } = useApp();
  const router = useRouter();
  // 생성 화면에서 기다리는 중이면 그 화면이 직접 결과로 이동합니다.
  if (pathname === "/my-courses/new") return null;
  if (generation.status === "pending") {
    return (
      <div className="fixed top-3 left-1/2 z-50 -translate-x-1/2 animate-drop-in">
        <div className="flex max-w-[calc(100vw-32px)] items-center gap-2 rounded-full bg-gray-900/90 py-2 pr-2 pl-4 text-[13px] font-medium text-white shadow-lg">
          <Loader2 size={15} className="shrink-0 animate-spin" />
          <span className="truncate">{generation.retryNote ?? "AI가 코스를 만드는 중이에요"}</span>
          {generation.retryNote && (
            <button aria-label="코스 만들기 그만하기" className="shrink-0 rounded-full p-1 text-white/70" onClick={cancelGeneration}>
              <X size={14} />
            </button>
          )}
        </div>
      </div>
    );
  }
  if (generation.status === "error") {
    return (
      <div className="fixed top-3 left-1/2 z-50 w-[calc(100%-32px)] max-w-[398px] -translate-x-1/2 animate-drop-in">
        <div className="flex items-start gap-2 rounded-2xl bg-[#b4432c] py-3 pr-2 pl-4 text-white shadow-xl">
          <TriangleAlert size={18} className="mt-0.5 shrink-0" />
          <div className="flex-1 text-[13px]">
            <p className="font-bold">코스를 만들지 못했어요</p>
            <p className="mt-0.5 text-white/90">{generation.error}</p>
            <button
              className="mt-2 rounded-full bg-white/20 px-3 py-1 text-xs font-semibold"
              onClick={() => {
                clearGeneration();
                router.push("/my-courses/new");
              }}
            >
              다시 만들기
            </button>
          </div>
          <button aria-label="닫기" className="p-1.5 text-white/70" onClick={clearGeneration}>
            <X size={18} />
          </button>
        </div>
      </div>
    );
  }
  if (generation.status !== "done" || !generation.notify || !generation.courseId) return null;
  const id = generation.courseId;
  return (
    <div className="fixed top-3 left-1/2 z-50 w-[calc(100%-32px)] max-w-[398px] -translate-x-1/2 animate-drop-in">
      <div className="flex items-center gap-2 rounded-2xl bg-gray-900 py-3 pr-2 pl-4 text-white shadow-xl">
        <button
          className="flex flex-1 items-center gap-2 text-left text-[15px] font-semibold"
          onClick={() => {
            clearGeneration();
            router.push(`/my-courses/${id}`);
          }}
        >
          <span className="text-xl">🎉</span>
          코스 완성!
          <span className="ml-auto rounded-full bg-primary px-3 py-1.5 text-[13px]">보러 가기</span>
        </button>
        <button aria-label="닫기" className="p-1.5 text-gray-400" onClick={clearGeneration}>
          <X size={18} />
        </button>
      </div>
    </div>
  );
}

function Toasts({ lifted }: { lifted: boolean }) {
  const { toasts } = useApp();
  if (!toasts.length) return null;
  return (
    <div
      className={cn(
        "pointer-events-none fixed left-1/2 z-[60] flex w-[calc(100%-32px)] max-w-[398px] -translate-x-1/2 flex-col gap-2",
        lifted ? "bottom-24" : "bottom-24",
      )}
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className="pointer-events-auto flex animate-pop-in items-center justify-between gap-3 rounded-2xl bg-gray-900/95 px-4 py-3 text-sm text-white shadow-lg"
        >
          <span>{t.message}</span>
          {t.action && (
            <button className="shrink-0 font-semibold text-primary-soft underline" onClick={t.action.onClick}>
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

function LoginSheet() {
  const { loginSheetOpen, closeLoginSheet, login, session } = useApp();
  const has = (p: "kakao" | "naver") => session.providers.includes(p);
  return (
    <BottomSheet open={loginSheetOpen} onClose={closeLoginSheet}>
      <div className="px-5 pt-2 pb-6 text-center">
        <p className="text-3xl">👣</p>
        <h2 className="mt-2 text-lg font-bold">로그인하고 내 코스를 만들어 보세요</h2>
        <p className="mt-1 text-sm text-gray-500">코스 만들기, 담기, 게시하기는 로그인 후 쓸 수 있어요.</p>
        {!session.configured && (
          <p className="mt-4 rounded-2xl bg-sand px-3 py-2.5 text-left text-xs leading-relaxed text-amber-800">
            <TriangleAlert size={14} className="mr-1 inline -translate-y-px" />
            서버에 {session.missing.join(", ")}이(가) 설정되지 않아서 지금은 로그인할 수 없어요.
          </p>
        )}
        <div className="mt-6 flex flex-col gap-2">
          <button
            disabled={!session.configured || !has("kakao")}
            onClick={() => login("kakao")}
            className="h-12 rounded-2xl bg-[#FEE500] font-semibold text-[#191919] disabled:opacity-40"
          >
            카카오로 시작하기
          </button>
          <button
            disabled={!session.configured || !has("naver")}
            onClick={() => login("naver")}
            className="h-12 rounded-2xl bg-[#03C75A] font-semibold text-white disabled:opacity-40"
          >
            네이버로 시작하기
          </button>
        </div>
        <p className="mt-3 text-xs text-gray-400">처음이면 약관 동의와 닉네임 설정 후 바로 시작할 수 있어요.</p>
      </div>
    </BottomSheet>
  );
}
