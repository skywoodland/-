"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, Loader2, RefreshCw, Sparkles, TriangleAlert, X } from "lucide-react";
import { api } from "@/lib/api";
import { DAYS, TIME_SLOTS } from "@/lib/mock";
import { TITLE_TEMPLATE_COUNT, exampleTitle, pickRegions } from "@/lib/regions";
import { rangeLabel } from "@/lib/timeRange";
import { PlaceSearch } from "@/components/PlaceSearch";
import { TimeRangeSlider } from "@/components/TimeRangeSlider";
import { chipLabels, chipOf, type TasteDetail } from "@/lib/taste";
import { MAX_MOVE_MODES, MOVE_MODES, type MoveMode } from "@/lib/itinerary";
import { ProfileAvatar } from "@/components/ProfileAvatar";
import type { MyCourse } from "@/lib/types";
import { useApp } from "@/components/AppProvider";
import { Modal, SubHeader, Switch } from "@/components/ui";
import { cn } from "@/lib/utils";

const CUSTOM = "직접 입력";
const REGION_CHIPS = 6;

/** 프로필에 저장된 이동 수단 → 코스 만들기 기본값 (없으면 도보 + 대중교통) */
function defaultModes(t?: TasteDetail): MoveMode[] {
  return t?.transport ? [t.transport] : ["walk", "transit"];
}

/** 킥보드·따릉이 추천을 줄이는 동반자·연령대인지 */
function safetyNote(t?: TasteDetail) {
  const m = t?.companionDetails?.members ?? [];
  if (m.includes("할머니") || m.includes("할아버지") || m.includes("아이")) return "어르신·아이와 함께라 따릉이·전동킥보드 대신 도보·택시·대중교통 위주로 안내해요";
  if (t?.ageGroup === "50plus" || t?.ageGroup === "mixed") return "연령대에 맞춰 전동킥보드 추천은 빼고 안내해요";
  return undefined;
}

export default function NewCoursePage() {
  const app = useApp();
  const router = useRouter();
  const [profileId, setProfileId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  // 추천 지역은 화면을 열 때마다 무작위로 (서버 렌더와 어긋나지 않게 화면에서 뽑아요)
  const [regions, setRegions] = useState<string[]>([]);
  const [regionChoice, setRegionChoice] = useState<string>("");
  const [customRegion, setCustomRegion] = useState("");
  const [titleSeed, setTitleSeed] = useState(0);
  const [day, setDay] = useState("토");
  const [startMin, setStartMin] = useState(600);
  const [endMin, setEndMin] = useState(1260);
  const [mustInput, setMustInput] = useState("");
  const [mustVisit, setMustVisit] = useState<string[]>([]);
  const [modes, setModes] = useState<MoveMode[]>(["walk", "transit"]);
  const [modalOpen, setModalOpen] = useState(false);
  const [waitingHere, setWaitingHere] = useState(false);
  const pending = useRef<Promise<MyCourse> | null>(null);

  const profile = app.profiles.find((p) => p.id === profileId);
  const region = regionChoice === CUSTOM ? customRegion.trim() : regionChoice;
  const canSubmit = !!profileId && title.trim().length > 0 && region.length > 0;
  const timeSlot = rangeLabel(startMin, endMin);
  const titleExample = exampleTitle(region, titleSeed);

  /* ---- AI 제목 추천: 프로필·지역·시간대가 정해지면 0.7초 뒤 한 번, [✨ AI 제목 추천]을 누르면 새로 3개 ---- */
  const [titleSugs, setTitleSugs] = useState<string[]>([]);
  const [sugLoading, setSugLoading] = useState(false);
  const sugReq = useRef(0);
  const sugKey = profileId && region ? `${profileId}|${region}|${timeSlot}` : "";
  const suggestTitles = async (exclude: string[] = []) => {
    if (!sugKey) return;
    const req = ++sugReq.current;
    setSugLoading(true);
    try {
      const r = await api<{ titles: string[] }>("/api/suggest-titles", "POST", { region, timeSlot, profileId, exclude });
      if (req === sugReq.current) setTitleSugs(r.titles);
    } catch {
      if (req === sugReq.current) setTitleSugs([]);
    } finally {
      if (req === sugReq.current) setSugLoading(false);
    }
  };
  useEffect(() => {
    if (!sugKey) return;
    const t = setTimeout(() => suggestTitles(), 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sugKey]);

  const shuffleRegions = () => {
    const next = pickRegions(REGION_CHIPS);
    setRegions(next);
    if (regionChoice !== CUSTOM) chooseRegion(next[0]);
  };
  const chooseRegion = (r: string) => {
    setRegionChoice(r);
    // 지역을 누를 때마다 그 지역 이름이 들어간 다른 제목 예시를 보여 줘요
    setTitleSeed((s) => s + 1 + Math.floor(Math.random() * (TITLE_TEMPLATE_COUNT - 1)));
  };
  useEffect(() => {
    shuffleRegions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pickProfile = (id: string) => {
    setProfileId(id);
    // 프로필을 고르면 그 프로필의 이동 수단을 기본값으로 (이번 코스에서만 자유롭게 바꿀 수 있어요)
    setModes(defaultModes(app.profiles.find((p) => p.id === id)?.taste));
  };

  const toggleMode = (m: MoveMode) => {
    setModes((cur) => {
      if (cur.includes(m)) return cur.length > 1 ? cur.filter((x) => x !== m) : cur; // 최소 1개
      // 이미 2개면 먼저 고른 것을 빼고 새로 고른 것을 넣어요
      return [...cur, m].slice(-MAX_MOVE_MODES);
    });
  };

  const addMust = (name: string) => {
    const v = name.trim();
    if (!v || mustVisit.includes(v) || mustVisit.length >= 3) return;
    setMustVisit([...mustVisit, v]);
  };

  const submit = () => {
    if (!profile) return;
    // 입력칸에 쓰고 [+]를 안 누른 장소도 빠뜨리지 않고 함께 보냅니다
    const typed = mustInput.trim();
    const must = typed && !mustVisit.includes(typed) && mustVisit.length < 3 ? [...mustVisit, typed] : mustVisit;
    if (must !== mustVisit) {
      setMustVisit(must);
      setMustInput("");
    }
    setWaitingHere(false);
    setModalOpen(true);
    const p = app.generateCourse({
      profileId: profile.id,
      profileName: profile.name,
      tasteCards: chipLabels(profile.tasteCardIds),
      title: title.trim(),
      region,
      day,
      timeSlot,
      mustVisit: must,
      transportModes: modes,
    });
    pending.current = p;
    // 실패하면 모달을 닫고 입력 화면에 머뭅니다 (에러는 토스트로 안내)
    p.catch(() => setWaitingHere(false)); // 에러는 모달 안에서 보여 줌
  };

  // 기다리는 동안 커뮤니티 구경 → 완성되면 상단 배너
  const browseWhileWaiting = () => {
    setModalOpen(false);
    router.push("/community");
  };

  // 여기서 기다리기 → 완성되면 바로 결과 화면
  const waitHere = async () => {
    setWaitingHere(true);
    try {
      const course = await pending.current!;
      app.clearGeneration();
      router.replace(`/my-courses/${course.id}`);
    } catch {
      setWaitingHere(false);
    }
  };

  return (
    <div className="pb-28">
      <SubHeader title="새 코스 만들기" />

      <div className="flex flex-col gap-8 px-4 pt-5">
        {/* 1. 프로필 */}
        <Field step={1} label="누구와 가나요?" hint="취향 프로필을 골라 주세요">
          <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4">
            {app.profiles.map((p) => (
              <button
                key={p.id}
                onClick={() => pickProfile(p.id)}
                className={cn(
                  "flex shrink-0 items-center gap-2 rounded-full border py-2 pr-4 pl-2 text-sm font-semibold",
                  profileId === p.id ? "border-primary bg-primary-soft text-primary" : "border-gray-200",
                )}
              >
                <ProfileAvatar emoji={p.emoji} url={p.avatarUrl} className="h-8 w-8 bg-white text-lg" />
                {p.name}
              </button>
            ))}
          </div>
          {profile && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {profile.tasteCardIds.map((id) => {
                const t = chipOf(id);
                return t ? (
                  <span key={id} className="rounded-full bg-gray-100 px-2.5 py-1 text-xs text-gray-600">
                    {t.emoji} {t.label}
                  </span>
                ) : null;
              })}
            </div>
          )}
        </Field>

        {/* 2. 제목 */}
        <Field
          step={2}
          label="코스 제목"
          action={
            <button
              onClick={() => suggestTitles(titleSugs)}
              disabled={!sugKey || sugLoading}
              className="flex items-center gap-1 rounded-full bg-primary-soft px-2.5 py-1 text-xs font-bold text-primary transition active:scale-95 disabled:opacity-40"
            >
              {sugLoading ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />} AI 제목 추천
            </button>
          }
        >
          <input
            value={title}
            maxLength={30}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={`예: ${titleExample}`}
            className="h-12 w-full rounded-2xl border border-line bg-surface px-4 text-[15px] outline-none focus:ring-2 focus:ring-primary"
          />
          {/* 추천 제목 칩: 누르면 입력칸이 그 제목으로 바뀌고, 그 뒤에도 직접 고칠 수 있어요 */}
          {sugLoading && !titleSugs.length ? (
            <div className="mt-2 flex flex-wrap gap-2" aria-label="제목을 추천하는 중">
              {[110, 140, 120].map((w) => (
                <span key={w} className="h-8 animate-pulse rounded-full bg-gray-100" style={{ width: w }} />
              ))}
            </div>
          ) : titleSugs.length ? (
            <div className={cn("mt-2 flex flex-wrap gap-2 transition-opacity", sugLoading && "opacity-50")}>
              {titleSugs.map((t) => {
                const on = title.trim() === t;
                return (
                  <button
                    key={t}
                    onClick={() => setTitle(t)}
                    aria-pressed={on}
                    className={cn(
                      "flex items-center gap-1 rounded-full border px-3 py-1.5 text-[13px] font-semibold transition active:scale-[0.97]",
                      on ? "border-primary bg-primary text-white" : "border-line bg-surface text-gray-700",
                    )}
                  >
                    <Sparkles size={11} className={on ? "text-white" : "text-primary"} />
                    {t}
                  </button>
                );
              })}
            </div>
          ) : (
            !sugKey && <p className="mt-2 text-xs text-gray-400">프로필과 지역을 고르면 AI가 제목 3개를 추천해 드려요</p>
          )}
        </Field>

        {/* 3. 지역/요일/시간대 */}
        <Field step={3} label="언제, 어디로 가나요?">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-xs font-medium text-gray-500">지역</p>
            <button onClick={shuffleRegions} className="flex items-center gap-1 text-xs font-medium text-gray-500">
              <RefreshCw size={12} /> 다른 지역 보기
            </button>
          </div>
          <Chips options={[...regions, CUSTOM]} value={regionChoice} onChange={chooseRegion} />
          {regionChoice === CUSTOM && (
            <input
              value={customRegion}
              maxLength={30}
              onChange={(e) => setCustomRegion(e.target.value)}
              placeholder="예: 연남동, 전주 한옥마을, 강릉 안목해변"
              className="mt-2 h-12 w-full rounded-2xl border border-line bg-surface px-4 text-[15px] outline-none focus:ring-2 focus:ring-primary"
              autoFocus
            />
          )}
          <p className="mt-4 mb-2 text-xs font-medium text-gray-500">요일</p>
          <div className="grid grid-cols-7 gap-1.5">
            {DAYS.map((d) => (
              <button
                key={d}
                onClick={() => setDay(d)}
                className={cn(
                  "h-10 rounded-xl text-sm font-semibold",
                  day === d ? "bg-primary text-white" : "bg-gray-100 text-gray-600",
                  d === "토" && day !== d && "text-sage-ink",
                  d === "일" && day !== d && "text-red-500",
                )}
              >
                {d}
              </button>
            ))}
          </div>
          <p className="mt-5 mb-2 text-xs font-medium text-gray-500">시간대 · 드래그해서 정해 주세요</p>
          <TimeRangeSlider
            start={startMin}
            end={endMin}
            onChange={(a, b) => {
              setStartMin(a);
              setEndMin(b);
            }}
          />
          <div className="mt-3 flex flex-wrap gap-1.5">
            {TIME_SLOTS.map((t) => {
              const on = startMin === t.start && endMin === t.end;
              return (
                <button
                  key={t.label}
                  onClick={() => {
                    setStartMin(t.start);
                    setEndMin(t.end);
                  }}
                  className={cn(
                    "rounded-full border px-3 py-1.5 text-xs font-semibold",
                    on ? "border-primary bg-primary-soft text-primary" : "border-gray-200 text-gray-500",
                  )}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        </Field>

        {/* 4. 주 이동 수단 */}
        <Field step={4} label="주 이동 수단" hint={`최대 ${MAX_MOVE_MODES}개 선택`}>
          <div className="grid grid-cols-3 gap-2">
            {MOVE_MODES.map((o) => {
              const on = modes.includes(o.id);
              return (
                <button
                  key={o.id}
                  onClick={() => toggleMode(o.id)}
                  aria-pressed={on}
                  className={cn(
                    "flex flex-col items-center gap-1 rounded-xl border px-1 py-3 text-center text-xs font-semibold break-keep transition active:scale-[0.97]",
                    on ? "border-primary bg-primary-soft text-primary" : "border-gray-200 text-gray-700",
                  )}
                >
                  <span className="text-2xl">{o.emoji}</span>
                  {o.label}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-gray-500">
            {modes.map((m) => MOVE_MODES.find((x) => x.id === m)?.label).join(" + ")}
            {" "}기준으로 장소 사이 거리와 이동 시간을 맞춰요
          </p>
          {profile && safetyNote(profile.taste) && <p className="mt-1 text-xs text-primary">{safetyNote(profile.taste)}</p>}
        </Field>

        {/* 5. 필수 방문 장소 */}
        <Field step={5} label="꼭 가고 싶은 곳이 있나요?" hint="선택 · 최대 3곳">
          <PlaceSearch
            query={mustInput}
            onQueryChange={setMustInput}
            region={region}
            disabled={mustVisit.length >= 3}
            onPick={(name) => {
              addMust(name);
              setMustInput("");
            }}
          />
          {mustVisit.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {mustVisit.map((m) => (
                <span key={m} className="flex items-center gap-1 rounded-full bg-primary-soft py-1.5 pr-2 pl-3 text-sm font-medium text-primary">
                  📍 {m}
                  <button aria-label={`${m} 삭제`} onClick={() => setMustVisit(mustVisit.filter((x) => x !== m))}>
                    <X size={14} />
                  </button>
                </span>
              ))}
            </div>
          )}
        </Field>
      </div>

      <div className="fixed bottom-0 left-1/2 z-30 w-full max-w-[430px] -translate-x-1/2 border-t border-line bg-background/92 backdrop-blur px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))]">
        <button
          disabled={!canSubmit}
          onClick={submit}
          className="h-14 w-full rounded-2xl bg-primary text-[16px] font-bold text-white disabled:bg-gray-200 disabled:text-gray-400"
        >
          {canSubmit
            ? "코스 만들기"
            : !profileId
              ? "프로필을 먼저 골라 주세요"
              : !title.trim()
                ? "코스 제목을 입력해 주세요"
                : "지역을 입력해 주세요"}
        </button>
      </div>

      {/* 생성 중 모달 */}
      <Modal open={modalOpen}>
        {app.generation.status === "error" ? (
          <div className="flex flex-col items-center text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-500">
              <TriangleAlert size={26} />
            </span>
            <h2 className="mt-4 text-lg font-bold">코스를 만들지 못했어요</h2>
            <p className="mt-2 rounded-xl bg-gray-50 px-3 py-2.5 text-left text-sm break-all text-gray-700">
              {app.generation.error}
            </p>
            <button onClick={submit} className="mt-5 h-12 w-full rounded-2xl bg-primary font-bold text-white">
              다시 시도
            </button>
            <button
              onClick={() => {
                app.clearGeneration();
                setModalOpen(false);
              }}
              className="mt-2 h-10 w-full text-sm text-gray-500"
            >
              닫기
            </button>
          </div>
        ) : (
        <div className="flex flex-col items-center text-center">
          <Loader2 size={40} className="animate-spin text-primary" />
          <h2 className="mt-4 text-lg font-bold">코스를 생성 중입니다</h2>
          <p className="mt-1 text-sm text-gray-500">
            {profile?.emoji} {profile?.name} 취향으로 {region} 코스를 짜고 있어요.
          </p>

          {app.generation.retryNote && (
            <p className="mt-3 w-full rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
              {app.generation.retryNote}
              <br />
              시간이 걸려도 완성될 때까지 계속 시도할게요.
            </p>
          )}
          {waitingHere ? (
            <>
              <p className="mt-6 text-sm font-medium text-primary">실제 장소를 찾고 동선을 맞추는 중이에요. 잠시만 기다려 주세요…</p>
              {app.generation.retryNote && (
                <button
                  onClick={() => {
                    app.cancelGeneration();
                    setModalOpen(false);
                    setWaitingHere(false);
                  }}
                  className="mt-3 h-10 w-full text-sm text-gray-500"
                >
                  그만하기
                </button>
              )}
            </>
          ) : (
            <>
              <div className="mt-5 flex w-full items-center gap-3 rounded-2xl bg-gray-50 px-4 py-3 text-left">
                <Bell size={20} className="shrink-0 text-primary" />
                <span className="flex-1 text-sm font-medium">완성되면 알림을 띄워드릴까요?</span>
                <Switch checked={app.generation.notify} onChange={app.setNotify} label="완성 알림" />
              </div>
              <button onClick={browseWhileWaiting} className="mt-4 h-12 w-full rounded-2xl bg-primary font-bold text-white">
                기다리는 동안 다른 사람 코스 구경하기
              </button>
              <button onClick={waitHere} className="mt-2 h-10 w-full text-sm text-gray-500">
                여기서 기다릴게요
              </button>
            </>
          )}
        </div>
        )}
      </Modal>
    </div>
  );
}

function Field({
  step,
  label,
  hint,
  action,
  children,
}: {
  step: number;
  label: string;
  hint?: string;
  /** 제목 줄 오른쪽 버튼 */
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section>
      <div className="mb-3 flex items-baseline gap-2">
        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-white">{step}</span>
        <h2 className="text-[16px] font-bold">{label}</h2>
        {hint && <span className="text-xs text-gray-400">{hint}</span>}
        {action && <span className="ml-auto self-center">{action}</span>}
      </div>
      {children}
    </section>
  );
}

function Chips({ options, value, onChange }: { options: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button
          key={o}
          onClick={() => onChange(o)}
          className={cn(
            "rounded-full border px-4 py-2 text-sm font-semibold",
            value === o ? "border-primary bg-primary text-white" : "border-gray-200 text-gray-600",
          )}
        >
          {o}
        </button>
      ))}
    </div>
  );
}
