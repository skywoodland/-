"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronRight, Loader2 } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { NicknameInput, useNicknameCheck } from "@/components/NicknameField";
import { BottomSheet } from "@/components/ui";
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

/** 첫 취향 프로필은 '새 취향 프로필' 4단계 화면을 그대로 써요 */
function FirstProfileStep() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/profile/new?from=onboarding");
  }, [router]);
  return (
    <div className="flex flex-1 items-center justify-center">
      <Loader2 className="animate-spin text-gray-300" />
    </div>
  );
}
