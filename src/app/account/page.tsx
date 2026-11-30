"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Bell,
  ChevronRight,
  Copy,
  FileText,
  Headphones,
  LogOut,
  Megaphone,
  Palette,
  Pencil,
  ShieldCheck,
  Smile,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { BottomSheet, Switch } from "@/components/ui";
import { TAKEN_NICKNAMES } from "@/lib/mock";
import { cn } from "@/lib/utils";

const NICK_RULE = /^[가-힣a-zA-Z0-9_-]+$/;
const INVITE_LINK = "https://mamdaero.app/invite/MD7K2Q";

export default function AccountPage() {
  const app = useApp();
  const router = useRouter();
  const [pushOn, setPushOn] = useState(true);
  const [nickOpen, setNickOpen] = useState(false);
  const [nickDraft, setNickDraft] = useState("");
  const [infoSheet, setInfoSheet] = useState<null | { title: string; body: string }>(null);

  const nickError = (() => {
    const v = nickDraft.trim();
    if (!v) return "닉네임을 입력해 주세요";
    if (v.length < 2 || v.length > 12) return "2~12자로 입력해 주세요";
    if (!NICK_RULE.test(v)) return "한글, 영어, 숫자, -, _ 만 쓸 수 있어요";
    if (v !== app.nickname && TAKEN_NICKNAMES.includes(v)) return "이미 사용 중인 닉네임이에요";
    return null;
  })();

  const copyInvite = async () => {
    try {
      await navigator.clipboard.writeText(INVITE_LINK);
      app.toast("초대 링크를 복사했어요");
    } catch {
      app.toast("복사에 실패했어요. 링크를 길게 눌러 복사해 주세요");
    }
  };

  if (!app.loggedIn) {
    return (
      <div className="flex min-h-[80dvh] flex-col items-center justify-center px-8 text-center">
        <p className="text-5xl">👣</p>
        <h1 className="mt-4 text-xl font-bold">로그인이 필요해요</h1>
        <p className="mt-1 text-sm text-gray-500">로그인하면 발자국과 친구 초대 혜택을 받을 수 있어요.</p>
        <button onClick={() => app.requireLogin(() => {})} className="mt-6 h-12 w-full rounded-xl bg-primary font-bold text-white">
          로그인 / 회원가입
        </button>
      </div>
    );
  }

  const menu: { icon: typeof Bell; label: string; onClick?: () => void; right?: React.ReactNode }[] = [
    { icon: Bell, label: "알림 설정", right: <Switch checked={pushOn} onChange={(v) => { setPushOn(v); app.toast(v ? "알림을 켰어요" : "알림을 껐어요"); }} label="알림" /> },
    { icon: Smile, label: "취향 프로필 관리", onClick: () => router.push("/my-courses") },
    {
      icon: Palette,
      label: "포인트 컬러 미리보기",
      right: (
        <div className="flex gap-1.5">
          {(["blue", "coral"] as const).map((c) => (
            <button
              key={c}
              aria-label={c === "blue" ? "블루" : "코랄"}
              onClick={() => app.setPointColor(c)}
              className={cn(
                "h-7 w-7 rounded-full ring-offset-2",
                c === "blue" ? "bg-[#2563EB]" : "bg-[#FF5A36]",
                app.pointColor === c && "ring-2 ring-gray-900",
              )}
            />
          ))}
        </div>
      ),
    },
    { icon: Megaphone, label: "공지사항", onClick: () => setInfoSheet({ title: "공지사항", body: "맘대로 베타 서비스를 시작했어요! 친구를 초대하면 발자국 5개를 드려요." }) },
    { icon: Headphones, label: "고객센터", onClick: () => setInfoSheet({ title: "고객센터", body: "평일 10:00~18:00 · 카카오톡 채널 '맘대로'로 문의해 주세요." }) },
    { icon: FileText, label: "서비스 이용약관", onClick: () => setInfoSheet({ title: "서비스 이용약관", body: "1단계 목업 화면이에요. 실제 약관은 정식 오픈 전에 연결돼요." }) },
    { icon: ShieldCheck, label: "개인정보 처리방침", onClick: () => setInfoSheet({ title: "개인정보 처리방침", body: "1단계 목업 화면이에요. 실제 처리방침은 정식 오픈 전에 연결돼요." }) },
    { icon: LogOut, label: "로그아웃", onClick: () => { app.logout(); app.toast("로그아웃했어요"); } },
  ];

  return (
    <div className="min-h-dvh bg-gray-50 pb-6">
      <header className="bg-white px-4 pt-4 pb-2">
        <h1 className="text-[22px] font-extrabold">내 계정</h1>
      </header>

      {/* 프로필 */}
      <section className="flex items-center gap-3 bg-white px-4 pt-3 pb-5">
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-primary-soft text-2xl">🙂</span>
        <div className="flex-1">
          <p className="text-lg font-bold">{app.nickname}</p>
          <p className="text-xs text-gray-500">카카오 계정으로 로그인 · 취향 프로필 {app.profiles.length}개</p>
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
      <section className="mx-4 mt-3 rounded-2xl bg-white p-5 shadow-sm">
        <p className="text-sm font-semibold text-gray-500">보유 발자국</p>
        <p className="mt-1 text-3xl font-extrabold">
          👣 15<span className="ml-1 text-lg font-bold">개</span>
        </p>
        <div className="mt-4 rounded-xl bg-primary-soft px-3 py-2.5 text-xs text-gray-700">
          <p>
            <b className="text-primary">무료 발자국은 받은 날부터 60일 동안</b> 쓸 수 있어요.
          </p>
          <p className="mt-1 text-gray-500">5개가 2027년 1월 12일에 사라질 예정이에요.</p>
        </div>
        <ul className="mt-4 flex flex-col gap-2 text-sm">
          <li className="flex justify-between text-gray-600">
            <span>가입 축하 발자국</span>
            <span className="font-semibold">+10</span>
          </li>
          <li className="flex justify-between text-gray-600">
            <span>친구 초대 (민지님 가입)</span>
            <span className="font-semibold">+5</span>
          </li>
        </ul>
      </section>

      {/* 친구 초대 */}
      <section className="mx-4 mt-3 rounded-2xl bg-white p-5 shadow-sm">
        <p className="font-bold">친구 초대하고 발자국 5개 받기</p>
        <p className="mt-1 text-sm text-gray-500">친구가 내 링크로 가입하면 둘 다 발자국 5개를 받아요.</p>
        <div className="mt-3 flex items-center gap-2 rounded-xl bg-gray-100 py-2 pr-2 pl-3">
          <span className="flex-1 truncate text-sm text-gray-600">{INVITE_LINK}</span>
          <button onClick={copyInvite} className="flex items-center gap-1 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white">
            <Copy size={13} /> 링크 복사
          </button>
        </div>
      </section>

      {/* 설정 메뉴 */}
      <section className="mx-4 mt-3 overflow-hidden rounded-2xl bg-white shadow-sm">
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
      <p className="mt-4 text-center text-xs text-gray-400">맘대로 v0.1.0 · 1단계 목업</p>

      {/* 닉네임 변경 */}
      <BottomSheet open={nickOpen} onClose={() => setNickOpen(false)} title="닉네임 변경">
        <div className="px-5 pb-5">
          <input
            value={nickDraft}
            maxLength={12}
            onChange={(e) => setNickDraft(e.target.value)}
            className={cn(
              "h-12 w-full rounded-xl bg-gray-100 px-4 text-[15px] outline-none focus:ring-2",
              nickError && nickDraft ? "ring-2 ring-red-400" : "focus:ring-primary",
            )}
          />
          <p className={cn("mt-2 text-xs", nickError ? "text-red-500" : "text-primary")}>
            {nickError ?? "사용할 수 있는 닉네임이에요"}
          </p>
          <p className="mt-1 text-xs text-gray-400">한글·영어·숫자·-·_ 만 쓸 수 있고, 다른 사람과 겹칠 수 없어요.</p>
          <button
            disabled={!!nickError}
            onClick={() => {
              app.setNickname(nickDraft.trim());
              setNickOpen(false);
              app.toast("닉네임을 바꿨어요");
            }}
            className="mt-5 h-12 w-full rounded-xl bg-primary font-bold text-white disabled:bg-gray-200 disabled:text-gray-400"
          >
            저장하기
          </button>
        </div>
      </BottomSheet>

      <BottomSheet open={!!infoSheet} onClose={() => setInfoSheet(null)} title={infoSheet?.title}>
        <p className="px-5 pb-8 text-sm leading-relaxed text-gray-600">{infoSheet?.body}</p>
      </BottomSheet>
    </div>
  );
}
