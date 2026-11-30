"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronRight, Loader2 } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { NicknameInput, useNicknameCheck } from "@/components/NicknameField";
import { BottomSheet } from "@/components/ui";
import { PROFILE_EMOJIS, TASTE_CARDS } from "@/lib/mock";
import { TERMS } from "@/lib/terms";
import { cn } from "@/lib/utils";

/** 회원가입 온보딩: 약관 동의 → 닉네임 → 첫 취향 프로필 (서버 상태로 단계를 정해서 새로고침해도 이어져요) */
export default function OnboardingPage() {
  const app = useApp();
  const router = useRouter();
  const step = !app.me ? null : !app.me.termsAgreed ? 1 : !app.me.nickname ? 2 : app.profiles.length === 0 ? 3 : 4;

  useEffect(() => {
    if (app.session.status === "guest") router.replace("/community");
    if (step === 4) router.replace("/my-courses");
  }, [app.session.status, step, router]);

  if (!step || step === 4) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <Loader2 className="animate-spin text-gray-300" />
      </div>
    );
  }
  return (
    <div className="flex min-h-dvh flex-col px-5 pt-10 pb-6">
      <div className="mb-8 flex gap-1.5">
        {[1, 2, 3].map((i) => (
          <span key={i} className={cn("h-1 flex-1 rounded-full", i <= step ? "bg-primary" : "bg-gray-100")} />
        ))}
      </div>
      {step === 1 && <TermsStep />}
      {step === 2 && <NicknameStep />}
      {step === 3 && <FirstProfileStep />}
    </div>
  );
}

function TermsStep() {
  const app = useApp();
  const [agreed, setAgreed] = useState<Record<string, boolean>>({});
  const [view, setView] = useState<(typeof TERMS)[number] | null>(null);
  const [busy, setBusy] = useState(false);
  const all = TERMS.every((t) => agreed[t.id]);
  const requiredOk = TERMS.filter((t) => t.required).every((t) => agreed[t.id]);

  const submit = async () => {
    setBusy(true);
    try {
      await app.acceptTerms({ service: !!agreed.service, privacy: !!agreed.privacy, age14: !!agreed.age14, marketing: !!agreed.marketing });
    } catch (e) {
      app.toast(e instanceof Error ? e.message : "약관 동의를 저장하지 못했어요");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h1 className="text-[22px] leading-snug font-extrabold">
        맘대로를 시작하려면
        <br />
        약관에 동의해 주세요
      </h1>
      <button
        onClick={() => setAgreed(all ? {} : Object.fromEntries(TERMS.map((t) => [t.id, true])))}
        className="mt-8 flex items-center gap-3 rounded-2xl bg-gray-50 px-4 py-4 text-left font-bold"
      >
        <CheckCircle on={all} /> 모두 동의하기
      </button>
      <ul className="mt-2">
        {TERMS.map((t) => (
          <li key={t.id} className="flex items-center gap-3 px-4 py-3">
            <button
              className="flex flex-1 items-center gap-3 text-left text-[15px]"
              onClick={() => setAgreed((a) => ({ ...a, [t.id]: !a[t.id] }))}
              aria-pressed={!!agreed[t.id]}
            >
              <CheckCircle on={!!agreed[t.id]} small />
              <span>
                <span className={cn("mr-1 text-sm", t.required ? "text-primary" : "text-gray-400")}>
                  [{t.required ? "필수" : "선택"}]
                </span>
                {t.title}
              </span>
            </button>
            {t.body && (
              <button aria-label={`${t.title} 보기`} onClick={() => setView(t)} className="p-1 text-gray-300">
                <ChevronRight size={18} />
              </button>
            )}
          </li>
        ))}
      </ul>
      <div className="mt-auto pt-6">
        <button
          disabled={!requiredOk || busy}
          onClick={submit}
          className="h-14 w-full rounded-2xl bg-primary text-[16px] font-bold text-white disabled:bg-gray-200 disabled:text-gray-400"
        >
          {busy ? "저장하는 중…" : "동의하고 계속하기"}
        </button>
      </div>
      <BottomSheet open={!!view} onClose={() => setView(null)} title={view?.title}>
        <p className="px-5 pb-8 text-sm leading-relaxed whitespace-pre-line text-gray-600">{view?.body}</p>
      </BottomSheet>
    </>
  );
}

function CheckCircle({ on, small }: { on: boolean; small?: boolean }) {
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full",
        small ? "h-6 w-6" : "h-7 w-7",
        on ? "bg-primary text-white" : "bg-gray-200 text-white",
      )}
    >
      <Check size={small ? 14 : 16} strokeWidth={3} />
    </span>
  );
}

function NicknameStep() {
  const app = useApp();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const check = useNicknameCheck(value);

  const submit = async () => {
    setBusy(true);
    try {
      await app.updateNickname(value.trim());
    } catch (e) {
      app.toast(e instanceof Error ? e.message : "닉네임을 저장하지 못했어요");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h1 className="text-[22px] leading-snug font-extrabold">
        맘대로에서 쓸
        <br />
        닉네임을 정해 주세요
      </h1>
      <p className="mt-2 text-sm text-gray-500">커뮤니티에 코스를 올리면 이 이름으로 보여요. 나중에 바꿀 수 있어요.</p>
      <div className="mt-8">
        <NicknameInput value={value} onChange={setValue} check={check} autoFocus />
      </div>
      <div className="mt-auto pt-6">
        <button
          disabled={check.state !== "ok" || busy}
          onClick={submit}
          className="h-14 w-full rounded-2xl bg-primary text-[16px] font-bold text-white disabled:bg-gray-200 disabled:text-gray-400"
        >
          {busy ? "저장하는 중…" : "다음"}
        </button>
      </div>
    </>
  );
}

function FirstProfileStep() {
  const app = useApp();
  const router = useRouter();
  const [sub, setSub] = useState<"cards" | "name">("cards");
  const [cards, setCards] = useState<string[]>([]);
  const [emoji, setEmoji] = useState(PROFILE_EMOJIS[0]);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      await app.createProfile({ emoji, name: name.trim(), tasteCardIds: cards });
      app.toast(`${app.nickname}님, 가입을 환영해요! 이제 코스를 만들어 보세요`);
      router.replace("/my-courses");
    } catch (e) {
      app.toast(e instanceof Error ? e.message : "프로필을 만들지 못했어요");
      setBusy(false);
    }
  };

  if (sub === "cards") {
    return (
      <>
        <h1 className="text-[22px] leading-snug font-extrabold">
          {app.nickname}님은
          <br />
          어떤 하루를 좋아하세요?
        </h1>
        <p className="mt-2 text-sm text-gray-500">취향 카드를 여러 개 골라 주세요. 이 취향으로 AI가 코스를 짜요.</p>
        <div className="mt-6 grid grid-cols-3 gap-2">
          {TASTE_CARDS.map((t) => {
            const on = cards.includes(t.id);
            return (
              <button
                key={t.id}
                onClick={() => setCards((c) => (on ? c.filter((x) => x !== t.id) : [...c, t.id]))}
                className={cn(
                  "relative flex flex-col items-center gap-1 rounded-xl border px-1 py-4 text-xs font-medium",
                  on ? "border-primary bg-primary-soft text-primary" : "border-gray-200 text-gray-700",
                )}
              >
                {on && <Check size={14} className="absolute top-1.5 right-1.5" />}
                <span className="text-2xl">{t.emoji}</span>
                {t.label}
              </button>
            );
          })}
        </div>
        <div className="mt-auto pt-6">
          <button
            disabled={!cards.length}
            onClick={() => setSub("name")}
            className="h-14 w-full rounded-2xl bg-primary text-[16px] font-bold text-white disabled:bg-gray-200 disabled:text-gray-400"
          >
            {cards.length ? `${cards.length}개 골랐어요 · 다음` : "취향 카드를 골라 주세요"}
          </button>
        </div>
      </>
    );
  }

  return (
    <>
      <h1 className="text-[22px] leading-snug font-extrabold">
        이 취향 프로필의
        <br />
        이모지와 이름을 정해 주세요
      </h1>
      <p className="mt-2 text-sm text-gray-500">예: 연인이랑, 혼자서, 부모님과. 프로필은 나중에 더 만들 수 있어요.</p>
      <div className="mt-6 flex justify-center">
        <span className="flex h-20 w-20 items-center justify-center rounded-full bg-primary-soft text-4xl">{emoji}</span>
      </div>
      <div className="no-scrollbar -mx-5 mt-5 flex gap-2 overflow-x-auto px-5">
        {PROFILE_EMOJIS.map((e) => (
          <button
            key={e}
            onClick={() => setEmoji(e)}
            className={cn(
              "flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xl",
              emoji === e ? "bg-primary-soft ring-2 ring-primary" : "bg-gray-100",
            )}
          >
            {e}
          </button>
        ))}
      </div>
      <input
        value={name}
        maxLength={10}
        onChange={(e) => setName(e.target.value)}
        placeholder="프로필 이름"
        className="mt-5 h-12 w-full rounded-xl bg-gray-100 px-4 text-[15px] outline-none focus:ring-2 focus:ring-primary"
      />
      <div className="mt-auto flex gap-2 pt-6">
        <button onClick={() => setSub("cards")} className="h-14 rounded-2xl bg-gray-100 px-5 font-semibold text-gray-600">
          이전
        </button>
        <button
          disabled={!name.trim() || busy}
          onClick={submit}
          className="h-14 flex-1 rounded-2xl bg-primary text-[16px] font-bold text-white disabled:bg-gray-200 disabled:text-gray-400"
        >
          {busy ? "만드는 중…" : "맘대로 시작하기"}
        </button>
      </div>
    </>
  );
}
