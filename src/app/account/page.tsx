"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Bell,
  Bookmark,
  Building2,
  ChevronRight,
  Copy,
  FileText,
  History,
  Headphones,
  LogOut,
  Megaphone,
  Pencil,
  ShieldCheck,
  Smile,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { NicknameInput, useNicknameCheck } from "@/components/NicknameField";
import { BottomSheet, Switch } from "@/components/ui";
import { TERMS } from "@/lib/terms";
import { useRecentViews } from "@/lib/recentViews";
import { RecentViewRow } from "@/components/RecentViewRow";
import { cn } from "@/lib/utils";

const fmtDate = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`;
};

export default function AccountPage() {
  const app = useApp();
  const router = useRouter();
  const [nickOpen, setNickOpen] = useState(false);
  const [nickDraft, setNickDraft] = useState("");
  const [nickBusy, setNickBusy] = useState(false);
  const [infoSheet, setInfoSheet] = useState<null | { title: string; body: string }>(null);
  const nickCheck = useNicknameCheck(nickDraft, app.nickname);
  const recent = useRecentViews();
  const inviteLink = app.me && typeof window !== "undefined" ? `${window.location.origin}/invite/${app.me.inviteCode}` : "";

  // 가장 먼저 사라질 무료 발자국
  const now = Date.now();
  const nextExpiry = app.footprints
    .filter((f) => f.amount > 0 && f.type === "free" && f.expiresAt && new Date(f.expiresAt).getTime() > now)
    .sort((a, b) => a.expiresAt!.localeCompare(b.expiresAt!))[0];

  const setMarketing = async (v: boolean) => {
    try {
      const res = await fetch("/api/me", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ marketingAgreed: v }) });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error);
      app.setMe(d.user);
      app.toast(v ? "이벤트·혜택 알림을 켰어요" : "이벤트·혜택 알림을 껐어요");
    } catch (e) {
      app.toast(e instanceof Error && e.message ? e.message : "설정을 바꾸지 못했어요");
    }
  };

  const copyInvite = async () => {
    try {
      await navigator.clipboard.writeText(inviteLink);
      app.toast("초대 링크를 복사했어요");
    } catch {
      app.toast("복사에 실패했어요. 링크를 길게 눌러 복사해 주세요");
    }
  };

  if (app.session.status === "loading") return <div className="min-h-[80dvh]" />;
  if (!app.loggedIn || !app.me) {
    return (
      <div>
        <AccountHeader />
        <div className="flex min-h-[60dvh] flex-col items-center justify-center px-8 text-center">
          <p className="text-5xl">👣</p>
          <h2 className="mt-4 text-lg font-bold">로그인하고 내 계정을 만들어 보세요</h2>
          <p className="mt-1 text-sm text-gray-500">로그인하면 발자국과 친구 초대 혜택을 받을 수 있어요.</p>
          <button onClick={() => app.requireLogin(() => {})} className="mt-6 h-12 w-full rounded-2xl bg-primary font-bold text-white active:bg-primary-strong">
            로그인 / 회원가입
          </button>
        </div>
      </div>
    );
  }

  const menu: { icon: typeof Bell; label: string; onClick?: () => void; right?: React.ReactNode }[] = [
    { icon: Bell, label: "이벤트·혜택 알림", right: <Switch checked={app.me.marketingAgreed} onChange={setMarketing} label="이벤트·혜택 알림" /> },
    { icon: Smile, label: "취향 프로필 관리", onClick: () => router.push("/my-courses") },
    { icon: Building2, label: "내 직장 (직장인 점심)", onClick: () => router.push("/community/office?workplace=1") },
    { icon: Bookmark, label: "저장한 점심", onClick: () => router.push("/community/office/saved") },
    { icon: History, label: "최근 본 글", onClick: () => router.push("/account/recent") },
    { icon: Megaphone, label: "공지사항", onClick: () => setInfoSheet({ title: "공지사항", body: "맘대로 베타 서비스를 시작했어요! 친구를 초대하면 발자국 5개를 드려요." }) },
    { icon: Headphones, label: "고객센터", onClick: () => setInfoSheet({ title: "고객센터", body: "평일 10:00~18:00 · 카카오톡 채널 '맘대로'로 문의해 주세요." }) },
    { icon: FileText, label: "서비스 이용약관", onClick: () => setInfoSheet({ title: "서비스 이용약관", body: TERMS[0].body }) },
    { icon: ShieldCheck, label: "개인정보 처리방침", onClick: () => setInfoSheet({ title: "개인정보 처리방침", body: TERMS[1].body }) },
    { icon: LogOut, label: "로그아웃", onClick: () => app.logout() },
  ];

  return (
    <div className="min-h-dvh bg-background pb-6">
      <AccountHeader />

      {/* 프로필 */}
      <section className="flex items-center gap-3 px-5 pt-3 pb-5">
        {app.me.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={app.me.image} alt="" className="h-14 w-14 rounded-full object-cover" />
        ) : (
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-primary-soft text-2xl">🙂</span>
        )}
        <div className="flex-1">
          <p className="text-lg font-bold">{app.nickname}</p>
          <p className="text-xs text-gray-500">
            {app.me.authProvider === "naver" ? "네이버" : "카카오"} 계정으로 로그인 · 취향 프로필 {app.profiles.length}개
          </p>
        </div>
        <button
          onClick={() => {
            setNickDraft(app.nickname);
            setNickOpen(true);
          }}
          className="flex items-center gap-1 rounded-full bg-gray-100 px-3 py-1.5 text-xs font-semibold text-gray-600"
        >
          <Pencil size={12} /> 닉네임 변경
        </button>
      </section>

      {/* 발자국 지갑 */}
      <section className="mx-4 mt-3 rounded-2xl border border-line bg-surface p-5">
        <p className="text-sm font-semibold text-gray-500">보유 발자국</p>
        <p className="mt-1 text-3xl font-extrabold">
          👣 {app.me.freeFootprints}<span className="ml-1 text-lg font-bold">개</span>
        </p>
        <div className="mt-4 rounded-2xl bg-primary-soft px-3 py-2.5 text-xs text-gray-700">
          <p>
            <b className="text-primary">무료 발자국은 받은 날부터 60일 동안</b> 쓸 수 있어요.
          </p>
          {nextExpiry && (
            <p className="mt-1 text-gray-500">
              {nextExpiry.amount}개가 {fmtDate(nextExpiry.expiresAt!)}에 사라질 예정이에요.
            </p>
          )}
        </div>
        {app.footprints.length > 0 ? (
          <ul className="mt-4 flex flex-col gap-2 text-sm">
            {app.footprints.map((f) => (
              <li key={f.id} className="flex justify-between gap-3 text-gray-600">
                <span className="truncate">{f.reason}</span>
                <span className="shrink-0 font-semibold">
                  {f.amount > 0 ? "+" : ""}
                  {f.amount}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-4 text-sm text-gray-400">아직 받은 발자국이 없어요. 친구를 초대해 보세요!</p>
        )}
      </section>

      {/* 친구 초대 */}
      <section className="mx-4 mt-3 rounded-2xl border border-line bg-surface p-5">
        <p className="font-bold">친구 초대하고 발자국 5개 받기</p>
        <p className="mt-1 text-sm text-gray-500">친구가 내 링크로 가입해서 첫 코스를 만들면 둘 다 발자국 5개를 받아요.</p>
        <div className="mt-3 flex items-center gap-2 rounded-xl bg-gray-100 py-2 pr-2 pl-3">
          <span className="flex-1 truncate text-sm text-gray-600">{inviteLink}</span>
          <button onClick={copyInvite} className="flex items-center gap-1 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white">
            <Copy size={13} /> 링크 복사
          </button>
        </div>
      </section>

      {/* 최근 본 글 (이 기기에만) */}
      <section className="mx-4 mt-3 rounded-2xl border border-line bg-surface px-4 pt-4 pb-2">
        <div className="flex items-center justify-between">
          <p className="font-bold">최근 본 글</p>
          {!!recent.list?.length && (
            <Link href="/account/recent" className="flex items-center text-[13px] font-semibold text-stone">
              전체 보기 <span className="font-num ml-1">{recent.list.length}</span>
              <ChevronRight size={16} />
            </Link>
          )}
        </div>
        {recent.list && recent.list.length > 0 ? (
          <ul className="mt-1 divide-y divide-line">
            {recent.list.slice(0, 3).map((v) => (
              <li key={v.key}>
                <RecentViewRow v={v} showTime={false} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="pt-1 pb-3 text-sm text-stone">커뮤니티에서 연 코스·직장인 글이 여기에 차례로 남아요.</p>
        )}
      </section>

      {/* 설정 메뉴 */}
      <section className="mx-4 mt-3 overflow-hidden rounded-2xl border border-line bg-surface">
        <ul>
          {menu.map(({ icon: Icon, label, onClick, right }) => (
            <li key={label} className="border-b border-gray-50 last:border-none">
              <div
                role={onClick ? "button" : undefined}
                tabIndex={onClick ? 0 : undefined}
                onClick={onClick}
                className={cn("flex h-14 items-center gap-3 px-4", onClick && "cursor-pointer active:bg-gray-50")}
              >
                <Icon size={20} className="text-gray-500" />
                <span className={cn("flex-1 text-[15px]", label === "로그아웃" && "text-gray-500")}>{label}</span>
                {right ?? <ChevronRight size={18} className="text-gray-300" />}
              </div>
            </li>
          ))}
        </ul>
      </section>
      <p className="mt-4 text-center text-xs text-gray-400">맘대로 v0.1.0 · 베타</p>

      {/* 닉네임 변경 */}
      <BottomSheet open={nickOpen} onClose={() => setNickOpen(false)} title="닉네임 변경">
        <div className="px-5 pb-5">
          <NicknameInput value={nickDraft} onChange={setNickDraft} check={nickCheck} autoFocus />
          <p className="mt-1 text-xs text-gray-400">한글·영어·숫자·-·_ 만 쓸 수 있고, 다른 사람과 겹칠 수 없어요.</p>
          <button
            disabled={nickCheck.state !== "ok" || nickDraft.trim() === app.nickname || nickBusy}
            onClick={async () => {
              setNickBusy(true);
              try {
                await app.updateNickname(nickDraft.trim());
                setNickOpen(false);
                app.toast("닉네임을 바꿨어요");
              } catch (e) {
                app.toast(e instanceof Error ? e.message : "닉네임을 바꾸지 못했어요");
              } finally {
                setNickBusy(false);
              }
            }}
            className="mt-5 h-12 w-full rounded-2xl bg-primary font-bold text-white disabled:bg-gray-200 disabled:text-gray-400"
          >
            {nickBusy ? "저장하는 중…" : "저장하기"}
          </button>
        </div>
      </BottomSheet>

      <BottomSheet open={!!infoSheet} onClose={() => setInfoSheet(null)} title={infoSheet?.title}>
        <p className="px-5 pb-8 text-sm leading-relaxed text-gray-600">{infoSheet?.body}</p>
      </BottomSheet>
    </div>
  );
}

/** [내 코스]와 같은 모양의 화면 머리 */
function AccountHeader() {
  return (
    <header className="px-5 pt-6 pb-2">
      <p className="font-num text-[11px] font-medium tracking-[0.18em] text-stone uppercase">My Account</p>
      <h1 className="mt-0.5 text-[24px] font-extrabold tracking-[-0.03em]">내 계정</h1>
    </header>
  );
}
