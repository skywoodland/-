"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, Check, ChevronLeft, ImagePlus, Loader2, RotateCcw, Sparkles, Trash2 } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { ProfileAvatar } from "@/components/ProfileAvatar";
import { Modal } from "@/components/ui";
import { api } from "@/lib/api";
import { tinyDataUrl, uploadAvatarPhoto } from "@/lib/avatarImage";
import { PROFILE_EMOJIS } from "@/lib/mock";
import {
  AGE_GROUPS,
  AVOID_FOODS,
  BUDGETS,
  COMPANIONS,
  EXCLUDE_KINDS,
  RATING_MODES,
  excludeKindLock,
  HOBBIES,
  LIKE_FOODS,
  MAX_LIKE_FOODS,
  PET_OPTIONS,
  SWIPE_CARDS,
  TRANSPORTS,
  WAITING_OPTIONS,
  chipOf,
  FAMILY_MEMBERS,
  FRIEND_COUNTS,
  PET_MODES,
  companionEmoji,
  companionReady,
  type CompanionDetails,
  emptyTaste,
  tasteChipIds,
  type AvatarKind,
  type AgeGroup,
  type Companion,
  type Option,
  type SwipeAnswer,
  type TasteDetail,
} from "@/lib/taste";
import type { TasteProfile } from "@/lib/types";
import { cn } from "@/lib/utils";
import { SwipeDeck } from "./SwipeDeck";

type Step = 1 | 2 | "mid" | 3 | 4;
const STEP_TABS: { step: Step; label: string }[] = [
  { step: 1, label: "누구와" },
  { step: 2, label: "밸런스 게임" },
  { step: 3, label: "상세 취향" },
  { step: 4, label: "이름·사진" },
];
const NAME_MAX = 30;
const DRAFT_KEY = "mamdaero:profile-draft";

interface AiResult {
  url: string;
  animal?: string;
  title?: string;
}

interface Draft {
  step: Step;
  swipePos: number;
  taste: TasteDetail;
  petAuto: boolean;
  name: string;
  emoji: string;
  avatarKind: AvatarKind;
  photoUrl?: string;
  aiResults: AiResult[];
  aiSelected?: string;
  avatarKey: string;
}

const graphemes = (s: string) => [...new Intl.Segmenter("ko", { granularity: "grapheme" }).segment(s)].length;
const newAvatarKey = () => `nk-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

function initialDraft(profile: TasteProfile | null): Draft {
  if (profile) {
    const done = SWIPE_CARDS.every((c) => profile.taste.swipes[c.key]);
    return {
      step: 1,
      swipePos: done ? SWIPE_CARDS.length - 1 : SWIPE_CARDS.findIndex((c) => !profile.taste.swipes[c.key]),
      taste: profile.taste,
      petAuto: false,
      name: profile.name,
      emoji: profile.emoji,
      avatarKind: profile.avatarKind ?? "emoji",
      photoUrl: profile.avatarKind === "photo" ? profile.avatarUrl : undefined,
      aiResults:
        profile.avatarKind === "ai" && profile.avatarUrl
          ? [{ url: profile.avatarUrl, animal: profile.avatarAnimal, title: profile.avatarTitle }]
          : [],
      aiSelected: profile.avatarKind === "ai" ? profile.avatarUrl : undefined,
      avatarKey: profile.avatarKey ?? profile.id,
    };
  }
  return {
    step: 1,
    swipePos: 0,
    taste: emptyTaste(),
    petAuto: false,
    name: "",
    emoji: "",
    avatarKind: "emoji",
    aiResults: [],
    avatarKey: newAvatarKey(),
  };
}

/**
 * 취향 프로필 만들기·편집 (4단계)
 * 1 누구와 → 2 밸런스 게임 6장 → (중간 선택) → 3 상세 취향(선택) → 4 이름·사진
 * 편집 모드에서는 위쪽 단계 탭으로 원하는 단계로 바로 갈 수 있어요.
 */
export function ProfileWizard({ profileId, onboarding = false }: { profileId?: string; onboarding?: boolean }) {
  const app = useApp();
  const router = useRouter();
  const editing = !!profileId;
  const profile = profileId ? (app.profiles.find((p) => p.id === profileId) ?? null) : null;

  if (app.session.status === "loading" || (app.loggedIn && !app.me)) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <Loader2 className="animate-spin text-gray-300" />
      </div>
    );
  }
  if (!app.loggedIn) {
    return (
      <Centered emoji="🔒" title="로그인하고 취향 프로필을 만들어 보세요">
        <button onClick={() => app.requireLogin(() => {})} className="mt-6 h-12 w-full rounded-2xl bg-primary font-bold text-white active:bg-primary-strong">
          로그인 / 회원가입
        </button>
      </Centered>
    );
  }
  if (editing && !profile) {
    return (
      <Centered emoji="🤔" title="프로필을 찾을 수 없어요">
        <button onClick={() => router.replace("/my-courses")} className="mt-6 h-12 w-full rounded-2xl bg-sand font-bold text-gray-700">
          내 코스로 돌아가기
        </button>
      </Centered>
    );
  }
  return <Wizard key={profile?.id ?? "new"} profile={profile} onboarding={onboarding || app.profiles.length === 0} />;
}

function Centered({ emoji, title, children }: { emoji: string; title: string; children?: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-8 text-center">
      <p className="text-5xl">{emoji}</p>
      <h2 className="mt-4 text-lg font-bold">{title}</h2>
      {children}
    </div>
  );
}

function Wizard({ profile, onboarding }: { profile: TasteProfile | null; onboarding: boolean }) {
  const app = useApp();
  const router = useRouter();
  const editing = !!profile;

  const [d, setD] = useState<Draft>(() => {
    if (!editing) {
      try {
        const saved = sessionStorage.getItem(DRAFT_KEY);
        if (saved) return { ...initialDraft(null), ...(JSON.parse(saved) as Draft) };
      } catch {}
    }
    return initialDraft(profile);
  });
  const [history, setHistory] = useState<Step[]>([]);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const patch = useCallback((p: Partial<Draft>) => setD((x) => ({ ...x, ...p })), []);
  const setTaste = (fn: (t: TasteDetail) => TasteDetail) => setD((x) => ({ ...x, taste: fn(x.taste) }));

  // 새 프로필은 새로고침(카메라 앱 다녀오기 등)해도 이어지게 이 탭에만 임시 저장
  useEffect(() => {
    if (editing) return;
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify(d));
    } catch {}
  }, [d, editing]);

  const go = (next: Step) => {
    setHistory((h) => [...h, d.step]);
    patch({ step: next });
    window.scrollTo(0, 0);
  };
  const back = () => {
    if (d.step === "mid") {
      // 마지막 카드부터 다시
      setTaste((t) => ({ ...t, swipes: { ...t.swipes, [SWIPE_CARDS[SWIPE_CARDS.length - 1].key]: undefined } }));
      patch({ step: 2, swipePos: SWIPE_CARDS.length - 1 });
      return;
    }
    const prev = history[history.length - 1];
    if (prev !== undefined) {
      setHistory((h) => h.slice(0, -1));
      patch({ step: prev });
      return;
    }
    if (d.step !== 1) return patch({ step: d.step === 4 || d.step === 3 ? "mid" : 1 });
    if (!onboarding) router.back();
  };

  const swipesDone = SWIPE_CARDS.every((c) => d.taste.swipes[c.key]);
  const companionOk = companionReady(d.taste.companionType, d.taste.companionDetails);
  /** 1단계는 함께하는 사람 + 주 연령대까지 골라야 넘어가요 */
  const step1Ready = companionOk && !!d.taste.ageGroup;
  const ageRef = useRef<HTMLElement>(null);
  const jump = (s: Step) => {
    if (s === 2 && swipesDone) s = "mid";
    setHistory([]);
    patch({ step: s });
  };

  /* -------- 저장 -------- */
  const avatarUrl = d.avatarKind === "photo" ? d.photoUrl : d.avatarKind === "ai" ? d.aiSelected : undefined;
  const emoji = d.emoji || companionEmoji(d.taste.companionType) || "🙂";
  const aiPicked = d.avatarKind === "ai" ? d.aiResults.find((r) => r.url === d.aiSelected) : undefined;
  const nameOk = d.name.trim().length > 0 && graphemes(d.name.trim()) <= NAME_MAX;

  const save = async () => {
    if (!companionReady(d.taste.companionType, d.taste.companionDetails)) {
      app.toast("누구와 함께하는 프로필인지 먼저 골라 주세요");
      return jump(1);
    }
    if (!nameOk) return app.toast("프로필 이름을 입력해 주세요");
    setBusy(true);
    const input = {
      name: d.name.trim(),
      emoji,
      taste: d.taste,
      avatar: { kind: avatarUrl ? d.avatarKind : ("emoji" as const), url: avatarUrl, title: aiPicked?.title, animal: aiPicked?.animal },
      avatarKey: d.avatarKey,
    };
    try {
      if (profile) await app.updateProfile(profile.id, input);
      else await app.createProfile(input);
    } catch (e) {
      setBusy(false);
      return app.toast(e instanceof Error ? e.message : "프로필을 저장하지 못했어요");
    }
    try {
      sessionStorage.removeItem(DRAFT_KEY);
    } catch {}
    if (onboarding) app.toast(`${app.nickname ?? ""}님, 가입을 환영해요! 이제 코스를 만들어 보세요`);
    else app.toast(profile ? "프로필을 저장했어요" : `'${input.name}' 프로필을 만들었어요`);
    router.replace("/my-courses");
  };

  const remove = async () => {
    if (!profile) return;
    setBusy(true);
    try {
      await app.deleteProfile(profile.id);
      app.toast("프로필을 삭제했어요");
      router.replace("/my-courses");
    } catch (e) {
      setBusy(false);
      setConfirmDelete(false);
      app.toast(e instanceof Error ? e.message : "프로필을 삭제하지 못했어요");
    }
  };

  const tabStep = d.step === "mid" ? 2 : d.step;

  return (
    <div className="flex min-h-dvh flex-col overflow-x-clip bg-background">
      {/* 헤더 */}
      <header className="sticky top-0 z-20 bg-background/92 backdrop-blur">
        <div className="flex h-14 items-center px-2">
          {!(onboarding && d.step === 1 && !history.length) ? (
            <button aria-label="뒤로" onClick={back} className="flex h-10 w-10 items-center justify-center rounded-full active:bg-gray-100">
              <ChevronLeft size={24} />
            </button>
          ) : (
            <span className="w-10" />
          )}
          <h1 className="flex-1 text-center text-[16px] font-bold">{editing ? "프로필 편집" : "새 취향 프로필"}</h1>
          {editing ? (
            <button onClick={save} disabled={busy} className="h-10 rounded-full px-3 text-[15px] font-bold text-primary disabled:text-gray-300">
              저장
            </button>
          ) : (
            <span className="w-10" />
          )}
        </div>
        <nav className="flex gap-1 px-4 pb-3" aria-label="단계">
          {STEP_TABS.map((t, i) => {
            const active = tabStep === t.step;
            const done = typeof tabStep === "number" && i + 1 < tabStep;
            return (
              <button
                key={t.label}
                disabled={!editing}
                onClick={() => jump(t.step)}
                className="flex flex-1 flex-col items-stretch gap-1.5 text-left disabled:cursor-default"
                aria-current={active ? "step" : undefined}
              >
                <span className={cn("h-1 rounded-full", active || done ? "bg-primary" : "bg-line")} />
                <span className={cn("text-[11px] font-semibold tracking-[-0.02em]", active ? "text-primary" : "text-stone/70")}>
                  <span className="font-num">{String(i + 1).padStart(2, "0")}</span> {t.label}
                </span>
              </button>
            );
          })}
        </nav>
      </header>

      <main className="flex flex-1 flex-col px-5 pt-3 pb-32">
        {d.step === 1 && (
          <CompanionStep
            taste={d.taste}
            onPick={(c) => {
              setD((x) => {
                const same = x.taste.companionType === c;
                const t: TasteDetail = { ...x.taste, companionType: c, companionDetails: same ? x.taste.companionDetails : undefined };
                let petAuto = x.petAuto;
                // 반려동물과 → '반려동물 동반 필수' 자동 선택 (직접 바꾸면 그 선택을 존중)
                if (c === "pet" && !t.pet) {
                  t.pet = "required";
                  petAuto = true;
                } else if (c !== "pet" && x.petAuto) {
                  t.pet = undefined;
                  petAuto = false;
                }
                if (c !== "etc") t.companionNote = undefined;
                return { ...x, taste: t, petAuto };
              });
              // 나 혼자·연인과는 더 고를 게 없어서, 연령대까지 골랐으면 바로 다음 단계로 (아니면 연령대로 안내)
              if (!editing && (c === "solo" || c === "couple")) {
                if (d.taste.ageGroup) window.setTimeout(() => go(swipesDone ? "mid" : 2), 220);
                else window.setTimeout(() => ageRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 250);
              }
            }}
            ageRef={ageRef}
            onAge={(a) => {
              setTaste((t) => ({ ...t, ageGroup: a }));
              const c = d.taste.companionType;
              if (!editing && a && (c === "solo" || c === "couple")) window.setTimeout(() => go(swipesDone ? "mid" : 2), 220);
            }}
            onDetails={(det) => setTaste((t) => ({ ...t, companionDetails: det }))}
            onNote={(v) => setTaste((t) => ({ ...t, companionNote: v }))}
          />
        )}

        {d.step === 2 && (
          <>
            <StepTitle title="둘 중 더 끌리는 쪽은?" sub="6장만 고르면 기본 취향을 파악할 수 있어요" />
            <div className="mt-5 flex flex-1 flex-col">
              <SwipeDeck
                pos={d.swipePos}
                onAnswer={(a: SwipeAnswer) => {
                  const key = SWIPE_CARDS[d.swipePos].key;
                  setTaste((t) => ({ ...t, swipes: { ...t.swipes, [key]: a } }));
                  if (d.swipePos + 1 >= SWIPE_CARDS.length) {
                    patch({ step: "mid" });
                    window.scrollTo(0, 0);
                  } else patch({ swipePos: d.swipePos + 1 });
                }}
                onUndo={() => {
                  if (d.swipePos === 0) return;
                  const key = SWIPE_CARDS[d.swipePos - 1].key;
                  setTaste((t) => ({ ...t, swipes: { ...t.swipes, [key]: undefined } }));
                  patch({ swipePos: d.swipePos - 1 });
                }}
              />
            </div>
          </>
        )}

        {d.step === "mid" && (
          <MidStep
            taste={d.taste}
            onMore={() => go(3)}
            onSkip={() => go(4)}
            onRedo={() => {
              setTaste((t) => ({ ...t, swipes: {} }));
              patch({ step: 2, swipePos: 0 });
            }}
          />
        )}

        {d.step === 3 && (
          <DetailStep
            taste={d.taste}
            setTaste={setTaste}
            onPetChange={() => patch({ petAuto: false })}
            toast={app.toast}
          />
        )}

        {d.step === 4 && (
          <IdentityStep
            draft={d}
            patch={patch}
            emoji={emoji}
            avatarUrl={avatarUrl}
            toast={app.toast}
          />
        )}

        {editing && d.step === 4 && app.profiles.length > 1 && (
          <button onClick={() => setConfirmDelete(true)} className="mx-auto mt-10 flex items-center gap-1 py-2 text-sm text-gray-400 underline">
            <Trash2 size={14} /> 이 프로필 삭제
          </button>
        )}
      </main>

      {/* 하단 버튼 */}
      {(d.step === 1 || d.step === 3 || d.step === 4) && (
        <div className="fixed bottom-0 left-1/2 z-30 w-full max-w-[430px] -translate-x-1/2 border-t border-line bg-background/92 px-5 pt-3 pb-[max(14px,env(safe-area-inset-bottom))] backdrop-blur">
          {d.step === 1 && (
            <button
              disabled={!step1Ready}
              onClick={() => go(swipesDone ? "mid" : 2)}
              className="h-14 w-full rounded-2xl bg-primary text-[16px] font-bold tracking-[-0.02em] text-white active:bg-primary-strong disabled:bg-line disabled:text-stone"
            >
              {step1Ready
                ? "다음"
                : companionOk
                  ? "주 연령대를 골라 주세요"
                  : d.taste.companionType
                    ? "아래에서 함께하는 사람을 골라 주세요"
                    : "함께할 사람을 골라 주세요"}
            </button>
          )}
          {d.step === 3 && (
            <button onClick={() => go(4)} className="h-14 w-full rounded-2xl bg-primary text-[16px] font-bold tracking-[-0.02em] text-white active:bg-primary-strong">
              다음
            </button>
          )}
          {d.step === 4 && (
            <button
              disabled={!nameOk || busy}
              onClick={save}
              className="h-14 w-full rounded-2xl bg-primary text-[16px] font-bold tracking-[-0.02em] text-white active:bg-primary-strong disabled:bg-line disabled:text-stone"
            >
              {busy ? "저장하는 중…" : editing ? "저장하기" : onboarding ? "맘대로 시작하기" : "프로필 만들기"}
            </button>
          )}
        </div>
      )}

      <Modal open={confirmDelete} onClose={() => setConfirmDelete(false)}>
        <p className="text-center text-lg font-bold">이 프로필을 삭제할까요?</p>
        <p className="mt-2 text-center text-sm text-gray-500">이 프로필로 만든 코스는 그대로 남아요.</p>
        <div className="mt-5 flex gap-2">
          <button onClick={() => setConfirmDelete(false)} className="h-12 flex-1 rounded-2xl bg-sand font-semibold text-gray-600">
            취소
          </button>
          <button disabled={busy} onClick={remove} className="h-12 flex-1 rounded-2xl bg-primary font-bold text-white active:bg-primary-strong disabled:opacity-50">
            삭제
          </button>
        </div>
      </Modal>
    </div>
  );
}

function StepTitle({ title, sub }: { title: string; sub?: string }) {
  return (
    <div>
      <h2 className="text-[23px] leading-snug font-extrabold tracking-[-0.03em]">{title}</h2>
      {sub && <p className="mt-1.5 text-sm text-stone">{sub}</p>}
    </div>
  );
}

/* ------------------------------ Step 1 ------------------------------ */

function SubChip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={on}
      className={cn(
        "rounded-full border px-4 py-2 text-sm font-semibold transition active:scale-[0.97]",
        on ? "border-primary bg-primary text-white" : "border-line bg-surface text-gray-700",
      )}
    >
      {children}
    </button>
  );
}

function CompanionStep({
  taste,
  onPick,
  onDetails,
  onNote,
  onAge,
  ageRef,
}: {
  taste: TasteDetail;
  onPick: (c: Companion) => void;
  onDetails: (d: CompanionDetails) => void;
  onNote: (v: string) => void;
  onAge: (a: AgeGroup | undefined) => void;
  ageRef: React.RefObject<HTMLElement | null>;
}) {
  const det = taste.companionDetails ?? {};
  const members = det.members ?? [];

  const sub = (c: Companion) => {
    switch (c) {
      case "friends":
        return (
          <>
            <p className="mb-2 text-xs font-semibold text-gray-500">몇 명이서 가나요? (나 포함)</p>
            <div className="flex flex-wrap gap-2">
              {FRIEND_COUNTS.map((f) => (
                <SubChip key={f.count} on={det.count === f.count} onClick={() => onDetails({ count: f.count })}>
                  {f.label}
                </SubChip>
              ))}
            </div>
          </>
        );
      case "family":
        return (
          <>
            <p className="mb-2 text-xs font-semibold text-gray-500">함께 가는 가족을 모두 선택해 주세요 (본인 제외)</p>
            <div className="flex flex-wrap gap-2">
              {FAMILY_MEMBERS.map((m) => (
                <SubChip
                  key={m}
                  on={members.includes(m)}
                  onClick={() => onDetails({ members: members.includes(m) ? members.filter((x) => x !== m) : [...members, m] })}
                >
                  {m}
                </SubChip>
              ))}
            </div>
          </>
        );
      case "pet":
        return (
          <>
            <p className="mb-2 text-xs font-semibold text-gray-500">누구와 반려동물이 함께 가나요?</p>
            <div className="flex flex-wrap gap-2">
              {PET_MODES.map((m) => (
                <SubChip key={m.id} on={det.petMode === m.id} onClick={() => onDetails({ petMode: m.id })}>
                  {m.label}
                </SubChip>
              ))}
            </div>
            <p className="mt-2 text-xs text-primary">상세 취향의 &apos;반려동물 동반 필수&apos;가 함께 선택돼요</p>
          </>
        );
      case "etc":
        return (
          <label className="block">
            <span className="mb-2 block text-xs font-semibold text-gray-500">누구와 가나요? (선택)</span>
            <input
              value={taste.companionNote ?? ""}
              maxLength={20}
              onChange={(e) => onNote(e.target.value)}
              placeholder="예: 회사 동료, 소개팅, 동호회"
              className="h-11 w-full rounded-2xl bg-surface px-4 text-[15px] ring-1 ring-line outline-none focus:ring-2 focus:ring-primary"
            />
          </label>
        );
      default:
        return null;
    }
  };

  return (
    <>
      <StepTitle title="누구와 함께하는 하루인가요?" sub="상황에 딱 맞는 코스를 짤 수 있게 알려주세요" />
      <div className="mt-6 flex flex-col gap-2.5">
        {COMPANIONS.map((c) => {
          const on = taste.companionType === c.id;
          const panel = sub(c.id);
          return (
            <div
              key={c.id}
              className={cn("overflow-hidden rounded-2xl border-2 transition-colors", on ? "border-primary bg-primary-soft" : "border-line bg-surface")}
            >
              <button onClick={() => onPick(c.id)} aria-pressed={on} aria-expanded={panel ? on : undefined} className="flex w-full items-center gap-4 p-4 text-left">
                <span className="text-4xl">{c.emoji}</span>
                <span className="flex-1">
                  <span className={cn("block text-[16px] font-bold", on && "text-primary")}>{c.label}</span>
                  <span className="mt-0.5 block text-xs text-gray-500">{c.desc}</span>
                </span>
                <span
                  className={cn(
                    "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2",
                    on ? "border-primary bg-primary text-white" : "border-gray-300 bg-white",
                  )}
                >
                  {on && <Check size={14} strokeWidth={3} />}
                </span>
              </button>
              {panel && (
                <div className={cn("grid transition-[grid-template-rows] duration-300 ease-out", on ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
                  <div className="min-h-0 overflow-hidden">
                    <div className="px-4 pb-4">{panel}</div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <section ref={ageRef} className="mt-8 scroll-mt-24">
        <h3 className="text-[16px] font-bold">주 연령대</h3>
        <p className="mt-1 text-xs text-gray-500">장소 분위기, 걷는 거리, 이동 템포를 연령대에 맞춰요</p>
        <div className="mt-3 grid grid-cols-3 gap-2">
          {AGE_GROUPS.map((o) => {
            const on = taste.ageGroup === o.id;
            return (
              <button
                key={o.id}
                onClick={() => onAge(on ? undefined : o.id)}
                aria-pressed={on}
                className={cn(
                  "flex flex-col items-center gap-1 rounded-2xl border px-1 py-3 text-center text-xs font-semibold break-keep transition active:scale-[0.98]",
                  o.id === "mixed" && "col-span-2",
                  on ? "border-primary bg-primary-soft text-primary" : "border-gray-200 text-gray-700",
                )}
              >
                <span className="text-2xl">{o.emoji}</span>
                {o.label}
              </button>
            );
          })}
        </div>
      </section>
    </>
  );
}

/* ------------------------------ 중간 선택 ------------------------------ */

function MidStep({ taste, onMore, onSkip, onRedo }: { taste: TasteDetail; onMore: () => void; onSkip: () => void; onRedo: () => void }) {
  return (
    <div className="flex flex-1 flex-col items-center pt-6 text-center">
      <span className="animate-pop-in text-6xl">🎉</span>
      <h2 className="mt-5 text-[23px] leading-snug font-extrabold tracking-[-0.03em]">
        기본 취향 파악 완료!
        <br />더 꼼꼼하게 골라볼까요?
      </h2>
      <p className="mt-2 text-sm text-gray-500">음식·취미·이동 수단까지 알려 주면 코스가 훨씬 정확해져요</p>
      <ul className="mt-6 w-full space-y-2 rounded-2xl border border-line bg-surface p-4 text-left">
        {SWIPE_CARDS.map((c) => {
          const a = taste.swipes[c.key];
          const side = a === "A" ? c.a : a === "B" ? c.b : null;
          return (
            <li key={c.key} className="flex items-center gap-3 text-sm">
              <span className="w-12 shrink-0 text-xs font-semibold text-gray-400">{c.title}</span>
              <span className="font-semibold">{side ? `${side.emoji} ${side.label}` : "🤷 상관없음"}</span>
            </li>
          );
        })}
      </ul>
      <button onClick={onRedo} className="mt-3 flex items-center gap-1 text-xs text-gray-400 underline">
        <RotateCcw size={12} /> 밸런스 게임 다시 하기
      </button>
      <div className="mt-auto flex w-full flex-col gap-2 pt-8">
        <button onClick={onMore} className="h-14 w-full rounded-2xl bg-primary text-[16px] font-bold text-white">
          취향 더 고르기
        </button>
        <button onClick={onSkip} className="h-14 w-full rounded-2xl bg-gray-100 text-[16px] font-bold text-gray-600">
          바로 넘어가기
        </button>
      </div>
    </div>
  );
}

/* ------------------------------ Step 3 ------------------------------ */

function Section({ n, title, hint, children }: { n: number; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-gray-100 py-6 last:border-b-0">
      <h3 className="text-[16px] font-bold">
        <span className="mr-1.5 text-primary">{n}</span>
        {title}
      </h3>
      {hint && <p className="mt-1 text-xs text-gray-500">{hint}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Chip({
  option,
  on,
  onClick,
  badge,
  tone = "primary",
  disabled,
  title,
}: {
  option: Option;
  on: boolean;
  onClick: () => void;
  badge?: string;
  tone?: "primary" | "danger";
  disabled?: boolean;
  title?: string;
}) {
  return (
    <button
      onClick={onClick}
      aria-pressed={on}
      disabled={disabled}
      title={title}
      className={cn(
        "relative flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm font-medium transition active:scale-[0.97]",
        disabled
          ? "cursor-not-allowed border-dashed border-gray-200 text-gray-400"
          : on
          ? tone === "danger"
            ? "border-red-400 bg-red-50 text-red-600"
            : "border-primary bg-primary-soft text-primary"
          : "border-gray-200 text-gray-700",
      )}
    >
      {badge && (
        <span className="absolute -top-2 -left-1 rounded-full bg-primary px-1.5 py-0.5 text-[10px] leading-none font-extrabold text-white shadow">
          {badge}
        </span>
      )}
      <span>{option.emoji}</span>
      {option.label}
    </button>
  );
}

function SingleChoice<T extends string>({
  options,
  value,
  onChange,
  cols = 2,
}: {
  options: Option<T>[];
  value?: T;
  onChange: (v: T | undefined) => void;
  cols?: 2 | 3 | 4;
}) {
  return (
    <div className={cn("grid gap-2", cols === 2 ? "grid-cols-2" : cols === 3 ? "grid-cols-3" : "grid-cols-4")}>
      {options.map((o) => {
        const on = value === o.id;
        return (
          <button
            key={o.id}
            onClick={() => onChange(on ? undefined : o.id)}
            aria-pressed={on}
            className={cn(
              "flex flex-col items-center gap-1 rounded-2xl border px-1 py-3 text-center text-xs font-semibold break-keep transition active:scale-[0.98]",
              on ? "border-primary bg-primary-soft text-primary" : "border-gray-200 text-gray-700",
            )}
          >
            <span className="text-2xl">{o.emoji}</span>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

function DetailStep({
  taste,
  setTaste,
  onPetChange,
  toast,
}: {
  taste: TasteDetail;
  setTaste: (fn: (t: TasteDetail) => TasteDetail) => void;
  onPetChange: () => void;
  toast: (m: string) => void;
}) {
  const toggle = (key: "avoidFoods" | "hobbies", id: string) =>
    setTaste((t) => ({ ...t, [key]: t[key].includes(id) ? t[key].filter((x) => x !== id) : [...t[key], id] }));

  return (
    <>
      <StepTitle title="상세 취향을 골라 주세요" sub="모두 선택 사항이에요. 고른 만큼 AI 코스가 정확해져요" />

      <Section n={1} title="좋아하는 음식" hint={`최대 ${MAX_LIKE_FOODS}개 · 먼저 고른 순서대로 1등, 2등이에요`}>
        <div className="flex flex-wrap gap-2 pt-1">
          {LIKE_FOODS.map((f) => {
            const rank = taste.likeFoods.indexOf(f.id);
            return (
              <Chip
                key={f.id}
                option={f}
                on={rank >= 0}
                badge={rank >= 0 ? `${rank + 1}등` : undefined}
                onClick={() =>
                  setTaste((t) => {
                    if (t.likeFoods.includes(f.id)) return { ...t, likeFoods: t.likeFoods.filter((x) => x !== f.id) };
                    if (t.likeFoods.length >= MAX_LIKE_FOODS) {
                      toast(`좋아하는 음식은 ${MAX_LIKE_FOODS}개까지 고를 수 있어요`);
                      return t;
                    }
                    return { ...t, likeFoods: [...t.likeFoods, f.id] };
                  })
                }
              />
            );
          })}
        </div>
      </Section>

      <Section n={2} title="못 먹거나 안 좋아하는 음식" hint="여러 개 고를 수 있어요 · AI 코스 추천에서 완전히 빼요">
        <div className="flex flex-wrap gap-2">
          {AVOID_FOODS.map((f) => (
            <Chip key={f.id} option={f} tone="danger" on={taste.avoidFoods.includes(f.id)} onClick={() => toggle("avoidFoods", f.id)} />
          ))}
        </div>
      </Section>

      <Section n={3} title="가게 고르는 기준" hint="식사·카페·술집에 적용해요 · 구글 리뷰가 적은 동네 가게는 무조건 빼지 않아요">
        <div className="grid grid-cols-2 gap-2">
          {RATING_MODES.map((o) => {
            const on = (taste.ratingMode ?? "any") === o.id;
            return (
              <button
                key={o.id}
                onClick={() => setTaste((t) => ({ ...t, ratingMode: o.id === "any" ? undefined : o.id }))}
                aria-pressed={on}
                className={cn(
                  "flex flex-col items-start gap-1 rounded-2xl border px-3 py-3 text-left transition active:scale-[0.98]",
                  on ? "border-primary bg-primary-soft" : "border-gray-200",
                )}
              >
                <span className={cn("text-sm font-semibold break-keep", on ? "text-primary" : "text-gray-800")}>
                  <span className="mr-1">{o.emoji}</span>
                  {o.label}
                </span>
                <span className="text-[11px] leading-snug text-stone break-keep">{o.desc}</span>
              </button>
            );
          })}
        </div>
      </Section>

      <Section n={4} title="빼고 싶은 가게" hint="카페는 대형·저가 체인을 늘 빼요 · 음식점 체인은 켤 때만 빼요">
        <button
          role="switch"
          aria-checked={!!taste.excludeFoodChains}
          onClick={() => setTaste((t) => ({ ...t, excludeFoodChains: t.excludeFoodChains ? undefined : true }))}
          className="mb-4 flex w-full items-center justify-between rounded-2xl border border-gray-200 px-4 py-3 text-left"
        >
          <span>
            <span className="block text-sm font-semibold">🏷️ 음식점 프랜차이즈·체인점 빼기</span>
            <span className="mt-0.5 block text-[11px] text-stone">버거·치킨·분식·고깃집 체인 등</span>
          </span>
          <span className={cn("relative h-6 w-11 shrink-0 rounded-full transition", taste.excludeFoodChains ? "bg-primary" : "bg-gray-200")}>
            <span
              className={cn(
                "absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-all",
                taste.excludeFoodChains ? "left-[22px]" : "left-0.5",
              )}
            />
          </span>
        </button>
        <p className="mb-2 text-xs font-semibold text-gray-500">가고 싶지 않은 가게 형태 (여러 개)</p>
        <div className="flex flex-wrap gap-2">
          {EXCLUDE_KINDS.map((k) => {
            const lock = excludeKindLock(taste, k.id);
            const on = (taste.excludeKinds ?? []).includes(k.id);
            return (
              <Chip
                key={k.id}
                option={lock ? { ...k, label: `${k.label} · ${lock}` } : k}
                tone="danger"
                on={on && !lock}
                disabled={!!lock}
                onClick={() =>
                  setTaste((t) => {
                    const cur = t.excludeKinds ?? [];
                    return { ...t, excludeKinds: cur.includes(k.id) ? cur.filter((x) => x !== k.id) : [...cur, k.id] };
                  })
                }
              />
            );
          })}
        </div>
      </Section>

      <Section n={5} title="취미·활동" hint="여러 개 고를 수 있어요 · 고른 활동을 모두 골고루 찾아요">
        <div className="flex flex-wrap gap-2">
          {HOBBIES.map((h) => (
            <Chip key={h.id} option={h} on={taste.hobbies.includes(h.id)} onClick={() => toggle("hobbies", h.id)} />
          ))}
        </div>
      </Section>

      <Section n={6} title="반려동물 동반 여부">
        <SingleChoice
          options={PET_OPTIONS}
          value={taste.pet}
          onChange={(v) => {
            onPetChange();
            setTaste((t) => ({ ...t, pet: v }));
          }}
        />
      </Section>

      <Section n={7} title="선호하는 이동 수단" hint="장소 사이 거리를 이동 수단에 맞게 조절해요">
        <SingleChoice options={TRANSPORTS} value={taste.transport} onChange={(v) => setTaste((t) => ({ ...t, transport: v }))} cols={4} />
      </Section>

      <Section n={8} title="추가 편의 옵션">
        <p className="mb-2 text-xs font-semibold text-gray-500">웨이팅</p>
        <SingleChoice options={WAITING_OPTIONS} value={taste.waiting} onChange={(v) => setTaste((t) => ({ ...t, waiting: v }))} />
        <p className="mt-4 mb-2 text-xs font-semibold text-gray-500">1인 예산</p>
        <SingleChoice options={BUDGETS} value={taste.budget} onChange={(v) => setTaste((t) => ({ ...t, budget: v }))} cols={3} />
      </Section>
    </>
  );
}

/* ------------------------------ Step 4 ------------------------------ */

type Tab = AvatarKind;
const TABS: { id: Tab; label: string }[] = [
  { id: "emoji", label: "이모지" },
  { id: "photo", label: "사진" },
  { id: "ai", label: "✨ AI 아바타" },
];

function IdentityStep({
  draft: d,
  patch,
  emoji,
  avatarUrl,
  toast,
}: {
  draft: Draft;
  patch: (p: Partial<Draft>) => void;
  emoji: string;
  avatarUrl?: string;
  toast: (m: string) => void;
}) {
  const [tab, setTab] = useState<Tab>(d.avatarKind);
  const count = graphemes(d.name.trim());
  const aiPicked = d.avatarKind === "ai" ? d.aiResults.find((r) => r.url === d.aiSelected) : undefined;
  const placeholder =
    aiPicked?.title ??
    { solo: "예: 혼자만의 시간", couple: "예: 연인이랑 💘", friends: "예: 친구들이랑", family: "예: 우리 가족 나들이", pet: "예: 반려동물과 산책", etc: "예: 회사 동료와" }[
      d.taste.companionType ?? "etc"
    ];

  return (
    <>
      <StepTitle title="프로필 이름과 사진을 정해 주세요" sub="이름은 다른 프로필과 같아도 괜찮아요" />

      <div className="mt-6 flex justify-center">
        <ProfileAvatar emoji={emoji} url={avatarUrl} className="h-28 w-28 bg-primary-soft text-6xl ring-4 ring-white shadow-lg" alt="프로필 사진 미리보기" />
      </div>
      {aiPicked?.title && (
        <div className="mt-3 flex flex-col items-center gap-1.5">
          <span className="animate-pop-in rounded-full bg-primary px-3 py-1 text-xs font-bold text-white shadow-sm">✨ {aiPicked.title}</span>
          {d.name.trim() !== aiPicked.title && (
            <button onClick={() => patch({ name: aiPicked.title! })} className="text-xs text-gray-500 underline">
              이 칭호를 프로필 이름으로 쓰기
            </button>
          )}
        </div>
      )}

      <label className="mt-6 block">
        <span className="mb-2 flex items-end justify-between text-sm font-semibold">
          프로필 이름
          <span className={cn("text-xs font-normal", count > NAME_MAX ? "text-red-500" : "text-gray-400")}>
            {count}/{NAME_MAX}
          </span>
        </span>
        <input
          value={d.name}
          onChange={(e) => patch({ name: e.target.value })}
          placeholder={placeholder}
          className="h-12 w-full rounded-2xl border border-line bg-surface px-4 text-[15px] outline-none focus:ring-2 focus:ring-primary"
        />
      </label>

      <p className="mt-6 mb-2 text-sm font-semibold">프로필 사진</p>
      <div className="grid grid-cols-3 gap-1 rounded-full bg-sand p-1" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => {
              setTab(t.id);
              if (t.id === "emoji") patch({ avatarKind: "emoji" });
              if (t.id === "photo" && d.photoUrl) patch({ avatarKind: "photo" });
              if (t.id === "ai" && d.aiSelected) patch({ avatarKind: "ai" });
            }}
            className={cn("h-10 rounded-full text-sm font-semibold", tab === t.id ? "bg-surface text-foreground shadow-sm" : "text-stone")}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="mt-4">
        {tab === "emoji" && (
          <div className="grid grid-cols-7 gap-2">
            {PROFILE_EMOJIS.map((e) => (
              <button
                key={e}
                onClick={() => patch({ emoji: e, avatarKind: "emoji" })}
                aria-pressed={d.avatarKind === "emoji" && emoji === e}
                className={cn(
                  "flex aspect-square items-center justify-center rounded-full text-xl",
                  d.avatarKind === "emoji" && emoji === e ? "bg-primary-soft ring-2 ring-primary" : "bg-gray-100",
                )}
              >
                {e}
              </button>
            ))}
          </div>
        )}
        {tab === "photo" && <PhotoTab draft={d} patch={patch} toast={toast} />}
        {tab === "ai" && <AiTab draft={d} patch={patch} toast={toast} />}
      </div>
    </>
  );
}

function PhotoTab({ draft: d, patch, toast }: { draft: Draft; patch: (p: Partial<Draft>) => void; toast: (m: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [temporary, setTemporary] = useState(!!d.photoUrl?.startsWith("data:"));
  const input = useRef<HTMLInputElement>(null);

  const onFile = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    try {
      const r = await uploadAvatarPhoto(file);
      setTemporary(r.temporary);
      patch({ photoUrl: r.url, avatarKind: "photo" });
    } catch (e) {
      toast(e instanceof Error ? e.message : "사진을 올리지 못했어요");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  return (
    <div>
      <label
        className={cn(
          "flex h-36 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed text-sm font-semibold",
          busy ? "border-gray-200 text-gray-400" : "border-gray-300 text-gray-600 active:bg-gray-50",
        )}
      >
        {busy ? (
          <>
            <Loader2 className="animate-spin" /> 사진을 올리는 중…
          </>
        ) : (
          <>
            <span className="flex gap-3 text-gray-400">
              <ImagePlus size={28} />
              <Camera size={28} />
            </span>
            {d.photoUrl ? "다른 사진으로 바꾸기" : "사진 올리기 / 카메라 촬영"}
            <span className="text-xs font-normal text-gray-400">갤러리에서 고르거나 바로 찍을 수 있어요</span>
          </>
        )}
        <input ref={input} type="file" accept="image/*" className="hidden" disabled={busy} onChange={(e) => onFile(e.target.files?.[0])} />
      </label>
      {d.photoUrl && (
        <div className="mt-3 flex items-center gap-3 rounded-2xl border border-line bg-surface p-3">
          <ProfileAvatar emoji="" url={d.photoUrl} className="h-12 w-12" />
          <p className="flex-1 text-xs text-gray-500">
            {d.avatarKind === "photo" ? "이 사진을 프로필로 써요" : "올린 사진"}
            {temporary && <span className="mt-0.5 block text-amber-600">사진 저장소(S3) 설정 전이라 작은 크기로 임시 저장돼요</span>}
          </p>
          {d.avatarKind !== "photo" && (
            <button onClick={() => patch({ avatarKind: "photo" })} className="rounded-full bg-primary px-3 py-1.5 text-xs font-bold text-white">
              이 사진 쓰기
            </button>
          )}
        </div>
      )}
    </div>
  );
}

const AI_MESSAGES = ["취향에 딱 맞는 동물을 고르는 중…", "크루 멤버를 모으는 중…", "점토로 빚는 중…", "칭호를 짓는 중…"];

function AiTab({ draft: d, patch, toast }: { draft: Draft; patch: (p: Partial<Draft>) => void; toast: (m: string) => void }) {
  const [status, setStatus] = useState<{ enabled: boolean; used: number; limit: number; reason?: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState(0);

  useEffect(() => {
    let alive = true;
    api<{ enabled: boolean; used: number; limit: number; reason?: string }>(`/api/generate-avatar?key=${encodeURIComponent(d.avatarKey)}`)
      .then((s) => alive && setStatus(s))
      .catch((e) => alive && setStatus({ enabled: false, used: 0, limit: 2, reason: e instanceof Error ? e.message : undefined }));
    return () => {
      alive = false;
    };
  }, [d.avatarKey]);

  useEffect(() => {
    if (!loading) return;
    const t = window.setInterval(() => setMsg((m) => (m + 1) % AI_MESSAGES.length), 2600);
    return () => window.clearInterval(t);
  }, [loading]);

  const keywords = useMemo(
    () =>
      tasteChipIds(d.taste)
        .filter((id) => /^(with|sw:mood|sw:pace|sw:cafe|like|hobby|move)/.test(id))
        .slice(0, 6)
        .map((id) => chipOf(id))
        .filter((c): c is { emoji: string; label: string } => !!c),
    [d.taste],
  );

  const left = status ? Math.max(0, status.limit - status.used) : 0;

  const generate = async () => {
    setLoading(true);
    setMsg(0);
    try {
      const r = await api<{ url?: string; dataUrl?: string; animal?: string; title?: string; used: number; limit: number }>(
        "/api/generate-avatar",
        "POST",
        {
          avatarKey: d.avatarKey,
          taste: d.taste,
          // 이미 만든 동물은 빼고 → 다시 만들면 무조건 다른 동물
          excludeAnimals: d.aiResults.map((x) => x.animal).filter(Boolean),
        },
      );
      const url = r.url ?? (r.dataUrl ? await tinyDataUrl(r.dataUrl) : undefined);
      if (!url) throw new Error("그림을 받지 못했어요");
      setStatus((s) => (s ? { ...s, used: r.used, limit: r.limit } : s));
      patch({ aiResults: [...d.aiResults, { url, animal: r.animal, title: r.title }], aiSelected: url, avatarKind: "ai" });
    } catch (e) {
      toast(e instanceof Error ? e.message : "AI 아바타를 만들지 못했어요");
      // 횟수 다시 확인
      api<{ enabled: boolean; used: number; limit: number }>(`/api/generate-avatar?key=${encodeURIComponent(d.avatarKey)}`)
        .then(setStatus)
        .catch(() => {});
    } finally {
      setLoading(false);
    }
  };

  if (!status) {
    return (
      <div className="flex h-36 items-center justify-center">
        <Loader2 className="animate-spin text-gray-300" />
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-line bg-surface p-4">
      {loading ? (
        <div className="flex flex-col items-center py-4" role="status" aria-live="polite">
          <div className="relative h-28 w-28">
            <span className="animate-avatar-ring absolute inset-0 rounded-full" />
            <span className="absolute inset-[5px] flex items-center justify-center rounded-full bg-white">
              <Sparkles size={34} className="animate-avatar-float text-primary" />
            </span>
          </div>
          <p className="mt-4 text-sm font-bold">{AI_MESSAGES[msg]}</p>
          <p className="mt-1 text-xs text-gray-500">보통 10~30초 걸려요. 이 화면을 닫지 말아 주세요</p>
        </div>
      ) : (
        <>
          <p className="text-sm font-bold">내 취향으로 만드는 &apos;동물 크루&apos; 아바타</p>
          <p className="mt-1 text-xs text-gray-500">함께 가는 사람과 취향을 섞어서 귀여운 3D 동물 크루와 한 줄 칭호를 만들어 드려요</p>
          {keywords.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {keywords.map((k) => (
                <span key={k.label} className="rounded-full bg-sand px-2.5 py-1 text-xs font-medium">
                  {k.emoji} {k.label}
                </span>
              ))}
            </div>
          )}

          {d.aiResults.length > 0 && (
            <div className="mt-4 flex gap-4">
              {d.aiResults.map((r, i) => {
                const on = d.avatarKind === "ai" && d.aiSelected === r.url;
                return (
                  <button
                    key={i}
                    onClick={() => patch({ aiSelected: r.url, avatarKind: "ai" })}
                    aria-pressed={on}
                    className="flex w-20 flex-col items-center gap-1"
                  >
                    <span className={cn("rounded-full p-0.5", on ? "ring-2 ring-primary" : "ring-1 ring-gray-200")}>
                      <ProfileAvatar emoji="" url={r.url} className="h-16 w-16" />
                    </span>
                    {r.animal && <span className={cn("text-[11px] font-semibold", on ? "text-primary" : "text-gray-500")}>{r.animal}</span>}
                  </button>
                );
              })}
            </div>
          )}

          {status.enabled ? (
            <>
              <button
                onClick={generate}
                disabled={left <= 0}
                className="mt-4 flex h-12 w-full items-center justify-center gap-1.5 rounded-2xl bg-primary font-bold text-white active:bg-primary-strong disabled:bg-line disabled:text-stone"
              >
                <Sparkles size={18} />
                {left <= 0 ? "이 프로필은 다 만들었어요" : d.aiResults.length ? "다른 동물로 다시 만들기" : "AI 동물 크루 아바타 만들기"}
              </button>
              <p className="mt-2 text-center text-xs text-gray-400">
                프로필마다 {status.limit}번까지 · 남은 횟수 {left}번
              </p>
            </>
          ) : (
            <p className="mt-4 rounded-2xl bg-sand px-3 py-3 text-center text-xs leading-relaxed text-stone">
              AI 아바타는 아직 준비 중이에요.
              {status.reason && <span className="mt-1 block text-gray-400">{status.reason}</span>}
            </p>
          )}
        </>
      )}
    </div>
  );
}
