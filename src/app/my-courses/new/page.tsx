"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, Check, CircleCheck, Loader2, Pencil, RefreshCw, RotateCcw, Search, Sparkles, TriangleAlert, X } from "lucide-react";
import { api } from "@/lib/api";
import { TIME_SLOTS } from "@/lib/mock";
import { exampleTitle, pickRegions } from "@/lib/regions";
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

/** 추천 지역 칩 개수 ([직접 입력]은 따로 항상 보여요) */
const REGION_CHIPS = 3;
/** 한 코스에 고를 수 있는 지역 수 */
const MAX_REGIONS = 2;
/** 날짜 칩: 오늘부터 2주 */
const DATE_DAYS = 14;
const MAX_MUST = 3;
const DEFAULT_START = 600;
const DEFAULT_END = 1260;
const DRAFT_KEY = "mamdaero:new-course-draft:v1";
const LAST_PROFILE_KEY = "mamdaero:last-profile";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

/* ---------- 날짜 ---------- */

/** 기기 시간 기준 YYYY-MM-DD */
function isoOf(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const todayIso = () => isoOf(new Date());
const dateOf = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const weekdayOf = (iso: string) => WEEKDAYS[dateOf(iso).getDay()];

function upcomingDates() {
  const base = new Date();
  return Array.from({ length: DATE_DAYS }, (_, i) => {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i);
    return { iso: isoOf(d), day: WEEKDAYS[d.getDay()], date: d.getDate(), month: d.getMonth() + 1, rel: i === 0 ? "오늘" : i === 1 ? "내일" : "" };
  });
}

/* ---------- 임시 저장 ---------- */

interface Draft {
  profileId: string | null;
  title: string;
  /** 화면에 보여 준 추천 지역 칩 */
  regions: string[];
  /** 고른 지역 (최대 2곳) */
  picked?: string[];
  /** 예전 저장본 (지역 1곳) */
  regionChoice?: string;
  customRegion?: string;
  date: string;
  startMin: number;
  endMin: number;
  modes: MoveMode[] | null;
  mustVisit: string[];
  mustInput: string;
}

function readDraft(): Draft | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    return raw ? (JSON.parse(raw) as Draft) : null;
  } catch {
    return null;
  }
}

/* ---------- 프로필 기준 기본값 ---------- */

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

/** 생성 중 모달의 진행 단계 (서버가 단계를 알려 주지 않아서 걸린 시간으로 넘겨요. 마지막 단계는 완성될 때까지 유지) */
const GEN_STEPS = [
  { label: "취향 살펴보기", at: 0 },
  { label: "실제 장소 찾기", at: 2500 },
  { label: "동선·이동 시간 맞추기", at: 7000 },
  { label: "시간표 짜기", at: 13000 },
];

type MissingField = "profile" | "region";

export default function NewCoursePage() {
  const app = useApp();
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [profileId, setProfileId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  // 추천 지역은 화면을 열 때마다 무작위로 (서버 렌더와 어긋나지 않게 화면에서 뽑아요). 처음엔 아무것도 안 골라요
  const [regions, setRegions] = useState<string[]>([]);
  /** 고른 지역 (최대 2곳, 추천 칩이나 [직접 입력] 카카오 검색으로) */
  const [picked, setPicked] = useState<string[]>([]);
  const [customOpen, setCustomOpen] = useState(false);
  const [regionQuery, setRegionQuery] = useState("");
  const [titleSeed, setTitleSeed] = useState(0);
  // 날짜는 '코스 만들기'를 누른 오늘이 기본값
  const [date, setDate] = useState("");
  const [dates, setDates] = useState<ReturnType<typeof upcomingDates>>([]);
  const [startMin, setStartMin] = useState(DEFAULT_START);
  const [endMin, setEndMin] = useState(DEFAULT_END);
  const [mustInput, setMustInput] = useState("");
  const [mustVisit, setMustVisit] = useState<string[]>([]);
  const [modes, setModes] = useState<MoveMode[]>(["walk", "transit"]);
  /** 이번 코스에서 이동 수단을 직접 바꿨는지 (안 바꿨으면 프로필 기본값을 따라가요) */
  const [modesTouched, setModesTouched] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [waitingHere, setWaitingHere] = useState(false);
  const [flash, setFlash] = useState<MissingField | null>(null);
  const pending = useRef<Promise<MyCourse> | null>(null);
  const profileRef = useRef<HTMLElement>(null);
  const regionRef = useRef<HTMLElement>(null);

  const profile = app.profiles.find((p) => p.id === profileId);
  const region = picked.join(", ");
  // 서버 렌더와 어긋나지 않게, 날짜는 화면에서 정한 뒤에만 요일을 계산해요
  const day = date ? weekdayOf(date) : "";
  const canSubmit = !!profileId && region.length > 0;
  const timeSlot = rangeLabel(startMin, endMin);
  const titleExample = exampleTitle(picked[0] ?? "", titleSeed, {
    day,
    startMin,
    endMin,
    companion: profile?.taste?.companionType,
  });

  /* ---- 처음 열 때: 임시 저장된 입력이 있으면 이어서, 없으면 기본값 ---- */
  useEffect(() => {
    const today = todayIso();
    setDates(upcomingDates());
    const d = readDraft();
    if (d) {
      setProfileId(d.profileId);
      setTitle(d.title ?? "");
      const chips = Array.isArray(d.regions) && d.regions.length ? d.regions.slice(0, REGION_CHIPS) : pickRegions(REGION_CHIPS);
      setRegions(chips);
      // 예전 저장본은 지역 1곳 (regionChoice / 직접 입력한 customRegion)
      const old = d.regionChoice === "직접 입력" ? d.customRegion?.trim() : d.regionChoice;
      setPicked((Array.isArray(d.picked) ? d.picked : old ? [old] : []).slice(0, MAX_REGIONS));
      // 지난 날짜로 저장돼 있으면 오늘로
      setDate(d.date && d.date >= today ? d.date : today);
      setStartMin(d.startMin ?? DEFAULT_START);
      setEndMin(d.endMin ?? DEFAULT_END);
      if (d.modes?.length) {
        setModes(d.modes);
        setModesTouched(true);
      }
      setMustVisit(d.mustVisit ?? []);
      setMustInput(d.mustInput ?? "");
    } else {
      setRegions(pickRegions(REGION_CHIPS));
      setDate(today);
    }
    setTitleSeed(Math.floor(Math.random() * 1000));
    setReady(true);
  }, []);

  /* ---- 프로필 기본 선택: 1개면 그것, 여러 개면 마지막에 쓴 프로필 ---- */
  useEffect(() => {
    if (!ready || !app.profiles.length) return;
    if (profileId && app.profiles.some((p) => p.id === profileId)) return;
    let last: string | null = null;
    try {
      last = localStorage.getItem(LAST_PROFILE_KEY);
    } catch {}
    const pick = app.profiles.length === 1 ? app.profiles[0] : app.profiles.find((p) => p.id === last);
    setProfileId(pick?.id ?? null);
    if (pick && !modesTouched) setModes(defaultModes(pick.taste));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, app.profiles, profileId]);

  /* ---- 입력할 때마다 임시 저장 (기본값 그대로면 지워요) ---- */
  const dirty =
    !!title.trim() ||
    picked.length > 0 ||
    mustVisit.length > 0 ||
    !!mustInput.trim() ||
    (!!date && date !== todayIso()) ||
    startMin !== DEFAULT_START ||
    endMin !== DEFAULT_END ||
    modesTouched;
  useEffect(() => {
    if (!ready) return;
    try {
      if (!dirty) {
        localStorage.removeItem(DRAFT_KEY);
        return;
      }
      const draft: Draft = {
        profileId,
        title,
        regions,
        picked,
        date,
        startMin,
        endMin,
        modes: modesTouched ? modes : null,
        mustVisit,
        mustInput,
      };
      localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {}
  }, [ready, dirty, profileId, title, regions, picked, date, startMin, endMin, modes, modesTouched, mustVisit, mustInput]);

  const resetAll = () => {
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {}
    setTitle("");
    setRegions(pickRegions(REGION_CHIPS));
    setPicked([]);
    setRegionQuery("");
    setCustomOpen(false);
    setDate(todayIso());
    setStartMin(DEFAULT_START);
    setEndMin(DEFAULT_END);
    setMustVisit([]);
    setMustInput("");
    setModesTouched(false);
    setModes(defaultModes(profile?.taste));
    setTitleSugs([]);
    setFlash(null);
    app.toast("입력한 내용을 처음으로 되돌렸어요");
  };

  /* ---- AI 제목 추천: 프로필·지역·날짜·시간대가 정해지면 0.7초 뒤 한 번, [✨ AI 제목 추천]을 누르면 새로 3개 ---- */
  const [titleSugs, setTitleSugs] = useState<string[]>([]);
  const [sugLoading, setSugLoading] = useState(false);
  const sugReq = useRef(0);
  const sugKey = profileId && region ? `${profileId}|${region}|${day}|${timeSlot}` : "";
  const suggestTitles = async (exclude: string[] = []) => {
    if (!sugKey) return;
    const req = ++sugReq.current;
    setSugLoading(true);
    try {
      const r = await api<{ titles: string[] }>("/api/suggest-titles", "POST", { region, timeSlot, day, profileId, exclude });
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

  // 다른 지역을 보여 줄 때도 대신 골라 주지 않아요 (이미 고른 지역은 그대로)
  const shuffleRegions = () => setRegions(pickRegions(REGION_CHIPS));
  /** 지역 고르기/빼기 (최대 2곳) */
  const toggleRegion = (r: string) => {
    const v = r.trim();
    if (!v) return;
    if (picked.includes(v)) {
      setPicked(picked.filter((x) => x !== v));
      return;
    }
    if (picked.length >= MAX_REGIONS) {
      app.toast(`지역은 ${MAX_REGIONS}곳까지 고를 수 있어요. 하나를 빼고 골라 주세요`);
      return;
    }
    setPicked([...picked, v]);
    if (flash === "region") setFlash(null);
    // 지역을 고를 때마다 그 지역 이름이 들어간 다른 제목 예시를 보여 줘요
    setTitleSeed((s) => s + 1 + Math.floor(Math.random() * 7));
  };

  const pickProfile = (id: string) => {
    setProfileId(id);
    if (flash === "profile") setFlash(null);
    // 프로필을 고르면 그 프로필의 이동 수단을 기본값으로 (이번 코스에서만 자유롭게 바꿀 수 있어요)
    setModes(defaultModes(app.profiles.find((p) => p.id === id)?.taste));
    setModesTouched(false);
  };

  const toggleMode = (m: MoveMode) => {
    setModesTouched(true);
    setModes((cur) => {
      if (cur.includes(m)) return cur.length > 1 ? cur.filter((x) => x !== m) : cur; // 최소 1개
      // 이미 2개면 먼저 고른 것을 빼고 새로 고른 것을 넣어요
      return [...cur, m].slice(-MAX_MOVE_MODES);
    });
  };

  const addMust = (name: string) => {
    const v = name.trim();
    if (!v || mustVisit.includes(v) || mustVisit.length >= MAX_MUST) return;
    setMustVisit([...mustVisit, v]);
  };

  /** 아직 안 채운 필수 칸으로 스크롤하고 잠깐 강조해요 */
  const showMissing = () => {
    const field: MissingField = !profileId ? "profile" : "region";
    (field === "profile" ? profileRef : regionRef).current?.scrollIntoView({ behavior: "smooth", block: "center" });
    setFlash(field);
  };
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 2400);
    return () => clearTimeout(t);
  }, [flash]);

  const submit = () => {
    if (!profile || !region) return showMissing();
    // 입력칸에 쓰고 [+]를 안 누른 장소도 빠뜨리지 않고 함께 보냅니다
    const typed = mustInput.trim();
    const must = typed && !mustVisit.includes(typed) && mustVisit.length < MAX_MUST ? [...mustVisit, typed] : mustVisit;
    if (must !== mustVisit) {
      setMustVisit(must);
      setMustInput("");
    }
    // 제목은 선택: 비어 있으면 첫 번째 AI 추천 제목(없으면 상황에 맞는 예시 제목)
    const finalTitle = title.trim() || titleSugs[0] || titleExample;
    if (!title.trim()) setTitle(finalTitle);
    try {
      localStorage.setItem(LAST_PROFILE_KEY, profile.id);
    } catch {}
    setWaitingHere(false);
    setModalOpen(true);
    const p = app.generateCourse({
      profileId: profile.id,
      profileName: profile.name,
      tasteCards: chipLabels(profile.tasteCardIds),
      title: finalTitle,
      region,
      regions: picked,
      day,
      timeSlot,
      mustVisit: must,
      transportModes: modes,
    });
    pending.current = p;
    p.then(() => {
      // 코스가 만들어지면 임시 저장은 지워요
      try {
        localStorage.removeItem(DRAFT_KEY);
      } catch {}
    }).catch(() => setWaitingHere(false)); // 에러는 모달 안에서 보여 줌
  };

  const gen = app.generation;
  const doneId = gen.status === "done" ? gen.courseId : undefined;

  const goToCourse = (id: string) => {
    app.clearGeneration();
    router.replace(`/my-courses/${id}`);
  };

  // [여기서 기다릴게요]를 눌렀으면 완성되자마자 결과 화면으로
  useEffect(() => {
    if (waitingHere && doneId) goToCourse(doneId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waitingHere, doneId]);

  // 다른 사람 코스 구경 → 완성되면 상단 배너
  const browseOthers = () => {
    setModalOpen(false);
    router.push("/community");
  };

  // 언제든지 그만두기
  const stopGenerating = () => {
    app.cancelGeneration();
    setModalOpen(false);
    setWaitingHere(false);
  };

  return (
    <div className="pb-28">
      <SubHeader
        title="새 코스 만들기"
        right={
          ready && dirty ? (
            <button
              onClick={resetAll}
              className="flex h-9 items-center gap-1 rounded-full border border-line px-3 text-[13px] font-semibold text-stone active:bg-sand"
            >
              <RotateCcw size={14} /> 초기화
            </button>
          ) : undefined
        }
      />

      <div className="flex flex-col gap-8 px-4 pt-5">
        {/* 1. 프로필 */}
        <Field ref={profileRef} step={1} label="어떤 취향으로 만들까요?" hint="취향 프로필을 골라 주세요" flash={flash === "profile"} flashText="취향 프로필을 골라 주세요">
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
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              {profile.tasteCardIds.map((id) => {
                const t = chipOf(id);
                return t ? (
                  <span key={id} className="rounded-full bg-gray-100 px-2.5 py-1 text-xs text-gray-600">
                    {t.emoji} {t.label}
                  </span>
                ) : null;
              })}
              <Link
                href={`/profile/${profile.id}/edit`}
                className="flex items-center gap-1 rounded-full border border-line px-2.5 py-1 text-xs font-semibold text-stone active:bg-sand"
              >
                <Pencil size={11} /> 취향 수정
              </Link>
            </div>
          )}
        </Field>

        {/* 2. 제목 (선택) */}
        <Field
          step={2}
          label="코스 제목"
          hint="선택"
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
            enterKeyHint="done"
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur();
            }}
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
          ) : null}
          <p className="mt-2 text-xs text-gray-400">
            {sugKey
              ? "비워 두면 첫 번째 AI 추천 제목으로 정해요. 만든 뒤에도 언제든 바꿀 수 있어요"
              : "프로필과 지역을 고르면 AI가 제목 3개를 추천해 드려요. 비워 둬도 괜찮아요"}
          </p>
        </Field>

        {/* 3. 지역/날짜/시간대 */}
        <Field ref={regionRef} step={3} label="언제, 어디로 가나요?" flash={flash === "region"} flashText="어디로 갈지 골라 주세요">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-xs font-medium text-gray-500">
              지역 <span className="text-gray-400">· 최대 {MAX_REGIONS}곳</span>
            </p>
            <button onClick={shuffleRegions} className="flex h-8 items-center gap-1 text-xs font-medium text-gray-500">
              <RefreshCw size={12} /> 다른 지역 보기
            </button>
          </div>
          {/* 직접 고른 지역(추천 칩에 없는 곳)을 앞에, 이어서 추천 지역, 마지막은 [직접 입력] */}
          <div className="flex flex-wrap gap-2">
            {[...picked.filter((p) => !regions.includes(p)), ...regions].map((r) => {
              const on = picked.includes(r);
              return (
                <button
                  key={r}
                  onClick={() => toggleRegion(r)}
                  aria-pressed={on}
                  aria-label={on ? `${r} 빼기` : r}
                  className={cn(
                    "flex h-10 items-center gap-1 rounded-full border px-4 text-sm font-semibold",
                    on ? "border-primary bg-primary text-white" : "border-gray-200 text-gray-600",
                  )}
                >
                  {r}
                  {on && <X size={14} className="-mr-1" />}
                </button>
              );
            })}
            <button
              onClick={() => setCustomOpen((v) => !v)}
              aria-expanded={customOpen}
              className={cn(
                "flex h-10 items-center gap-1 rounded-full border px-4 text-sm font-semibold",
                customOpen ? "border-foreground bg-foreground text-white" : "border-gray-200 text-gray-600",
              )}
            >
              <Search size={14} /> 직접 입력
            </button>
          </div>
          {customOpen && (
            <div className="mt-2">
              <PlaceSearch
                query={regionQuery}
                onQueryChange={setRegionQuery}
                region=""
                disabled={picked.length >= MAX_REGIONS}
                placeholder={picked.length >= MAX_REGIONS ? `지역은 ${MAX_REGIONS}곳까지 고를 수 있어요` : "역·동네 이름 검색 (예: 강남역, 연남동)"}
                listLabel="카카오맵 검색 결과 · 정확도 순"
                onPick={(name) => {
                  toggleRegion(name);
                  setRegionQuery("");
                }}
              />
            </div>
          )}
          <p className="mt-1.5 text-xs text-gray-500">
            {picked.length >= MAX_REGIONS
              ? `${picked.join(", ")} 두 곳을 오가며 코스를 짜요. 바꾸려면 하나를 눌러 빼 주세요`
              : picked.length === 1
                ? "한 곳 더 고르면 두 지역을 이어서 코스를 짜요"
                : "추천 지역을 누르거나, [직접 입력]으로 역·동네를 검색해 골라 주세요"}
          </p>
          <p className="mt-4 mb-2 text-xs font-medium text-gray-500">날짜</p>
          <div className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4">
            {dates.map((d) => {
              const on = date === d.iso;
              return (
                <button
                  key={d.iso}
                  onClick={() => setDate(d.iso)}
                  aria-pressed={on}
                  aria-label={`${d.month}월 ${d.date}일 ${d.day}요일`}
                  className={cn(
                    "flex h-[60px] w-12 shrink-0 flex-col items-center justify-center rounded-xl text-sm font-semibold",
                    on ? "bg-primary text-white" : "bg-gray-100 text-gray-700",
                  )}
                >
                  <span
                    className={cn(
                      "text-[11px] font-medium",
                      on ? "text-white/85" : d.day === "토" ? "text-sage-ink" : d.day === "일" ? "text-red-500" : "text-gray-500",
                    )}
                  >
                    {d.rel || d.day}
                  </span>
                  <span className="font-num text-[16px]">{d.date}</span>
                </button>
              );
            })}
          </div>
          {date && (
            <p className="mt-1.5 text-xs text-gray-500">
              {dateOf(date).getMonth() + 1}월 {dateOf(date).getDate()}일 {day}요일 기준으로 짜요
            </p>
          )}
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
        <Field step={5} label="꼭 가고 싶은 곳이 있나요?" hint={`선택 · 최대 ${MAX_MUST}곳`}>
          <PlaceSearch
            query={mustInput}
            onQueryChange={setMustInput}
            region={picked[0] ?? ""}
            disabled={mustVisit.length >= MAX_MUST}
            onPick={(name) => {
              addMust(name);
              setMustInput("");
            }}
          />
          {mustVisit.length >= MAX_MUST && (
            <p className="mt-2 flex items-center gap-1 text-xs font-medium text-sage-ink">
              <Check size={13} /> {MAX_MUST}곳 다 골랐어요. 바꾸려면 아래에서 하나를 빼 주세요
            </p>
          )}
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
        {/* 빈 칸이 있어도 누를 수 있어요: 누르면 그 칸으로 데려가요 */}
        <button
          onClick={submit}
          className={cn(
            "h-14 w-full rounded-2xl text-[16px] font-bold",
            canSubmit ? "bg-primary text-white" : "bg-gray-200 text-gray-500",
          )}
        >
          {canSubmit ? "코스 만들기" : !profileId ? "취향 프로필을 골라 주세요" : "지역을 골라 주세요"}
        </button>
      </div>

      {/* 생성 중 모달 */}
      <Modal open={modalOpen}>
        {gen.status === "error" ? (
          <div className="flex flex-col items-center text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-500">
              <TriangleAlert size={26} />
            </span>
            <h2 className="mt-4 text-lg font-bold">코스를 만들지 못했어요</h2>
            <p className="mt-2 rounded-xl bg-gray-50 px-3 py-2.5 text-left text-sm break-all text-gray-700">{gen.error}</p>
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
        ) : doneId ? (
          <div className="flex flex-col items-center text-center">
            <span className="flex h-12 w-12 animate-pop-in items-center justify-center rounded-full bg-primary-soft text-primary">
              <CircleCheck size={28} />
            </span>
            <h2 className="mt-4 text-lg font-bold">코스가 완성되었습니다</h2>
            <p className="mt-1 text-sm text-gray-500">
              {profile?.emoji} {profile?.name} 취향으로 {region} 코스를 짰어요.
            </p>
            <GenSteps done />
            <button onClick={() => goToCourse(doneId)} className="mt-5 h-12 w-full rounded-2xl bg-primary font-bold text-white">
              만들어진 코스 보러 가기
            </button>
            <button onClick={browseOthers} className="mt-2 h-10 w-full text-sm text-gray-500">
              다른 사람 코스 구경하기
            </button>
          </div>
        ) : (
          <div className="flex flex-col items-center text-center">
            <Loader2 size={40} className="animate-spin text-primary" />
            <h2 className="mt-4 text-lg font-bold">코스를 생성 중입니다</h2>
            <p className="mt-1 text-sm text-gray-500">
              {profile?.emoji} {profile?.name} 취향으로 {region} 코스를 짜고 있어요.
            </p>
            <GenSteps />

            {gen.retryNote && (
              <p className="mt-3 w-full rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
                {gen.retryNote}
                <br />
                시간이 걸려도 완성될 때까지 계속 시도할게요.
              </p>
            )}
            {waitingHere ? (
              <p className="mt-5 text-sm font-medium text-primary">완성되면 바로 코스 화면으로 넘어가요. 잠시만 기다려 주세요…</p>
            ) : (
              <>
                <div className="mt-4 flex w-full items-center gap-3 rounded-2xl bg-gray-50 px-4 py-3 text-left">
                  <Bell size={20} className="shrink-0 text-primary" />
                  <span className="flex-1 text-sm font-medium">완성되면 알림을 띄워드릴까요?</span>
                  <Switch checked={gen.notify} onChange={app.setNotify} label="완성 알림" />
                </div>
                <button onClick={() => setWaitingHere(true)} className="mt-4 h-12 w-full rounded-2xl bg-primary font-bold text-white">
                  여기서 기다릴게요
                </button>
                <button onClick={browseOthers} className="mt-2 h-10 w-full text-sm text-gray-500">
                  기다리는 동안 다른 사람 코스 구경하기
                </button>
              </>
            )}
            <button onClick={stopGenerating} className="mt-1 h-10 w-full text-sm text-gray-400 underline underline-offset-2">
              그만하기
            </button>
          </div>
        )}
      </Modal>
    </div>
  );
}

/** 생성 중 진행 단계 (완성되면 모두 체크) */
function GenSteps({ done = false }: { done?: boolean }) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (done) return;
    const started = Date.now();
    const t = setInterval(() => setElapsed(Date.now() - started), 500);
    return () => clearInterval(t);
  }, [done]);
  const current = done ? GEN_STEPS.length : GEN_STEPS.filter((s) => elapsed >= s.at).length - 1;
  return (
    <ol className="mt-5 flex w-full flex-col gap-2.5 rounded-2xl border border-line px-4 py-3.5 text-left">
      {GEN_STEPS.map((s, i) => {
        const state = i < current ? "done" : i === current ? "now" : "todo";
        return (
          <li key={s.label} className="flex items-center gap-2.5 text-sm">
            <span
              className={cn(
                "flex h-5 w-5 shrink-0 items-center justify-center rounded-full",
                state === "done" ? "bg-primary text-white" : state === "now" ? "border-2 border-primary" : "border border-line-strong",
              )}
            >
              {state === "done" ? <Check size={12} strokeWidth={3} /> : state === "now" ? <Loader2 size={11} className="animate-spin text-primary" /> : null}
            </span>
            <span className={cn(state === "todo" ? "text-gray-400" : "font-semibold text-foreground")}>{s.label}</span>
          </li>
        );
      })}
    </ol>
  );
}

function Field({
  ref,
  step,
  label,
  hint,
  action,
  flash,
  flashText,
  children,
}: {
  ref?: React.Ref<HTMLElement>;
  step: number;
  label: string;
  hint?: string;
  /** 제목 줄 오른쪽 버튼 */
  action?: React.ReactNode;
  /** 비어 있는 필수 칸이라 잠깐 강조 */
  flash?: boolean;
  flashText?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      ref={ref}
      className={cn(
        "scroll-mt-20 rounded-2xl outline-offset-[6px] transition-[outline-color] duration-300",
        flash ? "outline-2 outline-primary outline-solid" : "outline-2 outline-transparent outline-solid",
      )}
    >
      <div className="mb-3 flex items-baseline gap-2">
        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-white">{step}</span>
        <h2 className="text-[16px] font-bold">{label}</h2>
        {hint && <span className="text-xs text-gray-400">{hint}</span>}
        {action && <span className="ml-auto self-center">{action}</span>}
      </div>
      {flash && flashText && (
        <p className="-mt-1.5 mb-2.5 flex items-center gap-1 text-xs font-semibold text-primary">
          <TriangleAlert size={12} /> {flashText}
        </p>
      )}
      {children}
    </section>
  );
}
