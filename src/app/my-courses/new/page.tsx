"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, CalendarDays, Check, ChevronDown, CircleCheck, Loader2, LocateFixed, Minus, Pencil, Plus, RefreshCw, RotateCcw, Search, Sparkles, TriangleAlert, X } from "lucide-react";
import { api } from "@/lib/api";
import { LOOSE_ACCURACY_M, findMySpot } from "@/lib/geo";
import { TIME_SLOTS } from "@/lib/mock";
import { MAX_REGION_GAP_KM, WARN_REGION_GAP_KM, cleanRegionName, exampleTitle, kmBetween, pickRegions, regionCoord } from "@/lib/regions";
import { HScroll } from "@/components/DesktopScroll";
import { rangeLabel } from "@/lib/timeRange";
import { PlaceSearch } from "@/components/PlaceSearch";
import { TimeRangeSlider } from "@/components/TimeRangeSlider";
import { chipLabels, chipOf, type TasteDetail } from "@/lib/taste";
import { MAX_MOVE_MODES, MOVE_MODES, type MoveMode } from "@/lib/itinerary";
import { ProfileAvatar } from "@/components/ProfileAvatar";
import type { CourseMix, MustPlace, MyCourse, PlaceSuggestion } from "@/lib/types";
import { MIX_NOTE_MAX, clampMix, defaultMix, maxCafes, maxMeals } from "@/lib/courseMix";
import { NEW_COURSE_DRAFT_KEY } from "@/lib/games";
import { DateCalendar } from "@/components/DateCalendar";
import { useApp } from "@/components/AppProvider";
import { BottomSheet, Modal, SubHeader, Switch } from "@/components/ui";
import { cn } from "@/lib/utils";

/** 추천 지역 칩 개수 ([직접 입력]은 따로 항상 보여요) */
const REGION_CHIPS = 3;
/** 한 코스에 고를 수 있는 지역 수 */
const MAX_REGIONS = 2;
/** 날짜 칩: 오늘 포함 7일 (그 뒤는 [달력 보기]) */
const DATE_DAYS = 7;
/** 취향 칩은 처음에 이만큼만 보여 주고 [더 보기] */
const TASTE_PREVIEW = 3;
const MAX_MUST = 3;
const DEFAULT_START = 600;
const DEFAULT_END = 1260;
/** 코스 슬롯머신(/community/office/games/slot)도 이 키에 조합을 채워 넣고 ?from=slot으로 열어요 */
const DRAFT_KEY = NEW_COURSE_DRAFT_KEY;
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

type XY = { x: number; y: number };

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
  /** 필수 장소 이름 → 목록에서 고른 장소의 id·좌표 */
  mustPlaces?: Record<string, MustPlace>;
  /** 고른 지역 이름 → 중심 좌표 */
  centers?: Record<string, XY>;
  /** [📍 내 위치]로 고른 지역 이름 */
  here?: string | null;
  mustInput: string;
  /** 코스 구성 (직접 바꿨을 때만) */
  mix?: CourseMix | null;
  noteOn?: boolean;
  note?: string;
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

/** 주소로 바로 들어와도 로그인부터 (취향 프로필이 없으면 코스를 만들 수 없어요) */
export default function NewCoursePage() {
  const app = useApp();
  const router = useRouter();
  if (app.session.status === "loading" || (app.loggedIn && !app.me)) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <Loader2 className="animate-spin text-gray-300" />
      </div>
    );
  }
  if (!app.loggedIn) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center px-8 text-center">
        <p className="text-5xl">🗺️</p>
        <h2 className="mt-4 text-lg font-bold">로그인하고 AI 코스를 만들어 보세요</h2>
        <p className="mt-2 text-sm text-stone">취향 프로필을 만들면 그 취향대로 하루 코스를 짜 드려요.</p>
        <button onClick={() => app.requireLogin(() => {})} className="mt-6 h-12 w-full rounded-2xl bg-primary font-bold text-white active:bg-primary-strong">
          로그인 / 회원가입
        </button>
        <button onClick={() => router.push("/community")} className="mt-2 h-12 w-full rounded-2xl font-semibold text-stone">
          다른 사람 코스 구경하기
        </button>
      </div>
    );
  }
  return <NewCourseForm />;
}

function NewCourseForm() {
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
  const [mustPlaces, setMustPlaces] = useState<Record<string, MustPlace>>({});
  /** 고른 지역의 중심 좌표 (두 지역 거리 확인용) */
  const [centers, setCenters] = useState<Record<string, XY>>({});
  /** 근처 지역을 찾는 중 (추천 칩 자리에 표시) */
  const [nearLoading, setNearLoading] = useState(false);
  /** [📍 내 위치]로 고른 지역 이름 (좌표를 서버에 함께 보내요) */
  const [hereName, setHereName] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);
  const [modes, setModes] = useState<MoveMode[]>(["walk", "transit"]);
  /** 이번 코스에서 이동 수단을 직접 바꿨는지 (안 바꿨으면 프로필 기본값을 따라가요) */
  const [modesTouched, setModesTouched] = useState(false);
  /** 코스 구성: 직접 바꾸기 전에는 시간대에 맞춰 자동으로 따라가요 */
  const [mix, setMix] = useState<CourseMix>(() => defaultMix(DEFAULT_START, DEFAULT_END));
  const [mixTouched, setMixTouched] = useState(false);
  const [noteOn, setNoteOn] = useState(false);
  const [note, setNote] = useState("");
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [tasteOpen, setTasteOpen] = useState(false);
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
      setMustPlaces(d.mustPlaces ?? {});
      setCenters(d.centers ?? {});
      setHereName(typeof d.here === "string" ? d.here : null);
      setMustInput(d.mustInput ?? "");
      if (d.mix) {
        setMix(clampMix(d.mix, d.startMin ?? DEFAULT_START, d.endMin ?? DEFAULT_END));
        setMixTouched(true);
      }
      setNoteOn(!!d.noteOn);
      setNote(d.note ?? "");
    } else {
      setRegions(pickRegions(REGION_CHIPS));
      setDate(today);
    }
    setTitleSeed(Math.floor(Math.random() * 1000));
    setReady(true);
    // 코스 슬롯머신에서 넘어왔으면 한 번 알려 주고 주소는 깔끔하게
    if (new URLSearchParams(window.location.search).get("from") === "slot") {
      app.toast("슬롯머신 조합으로 지역·코스 구성을 채웠어요");
      router.replace("/my-courses/new");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---- 프로필 기본 선택: 1개면 그것, 여러 개면 마지막에 쓴 프로필 ---- */
  useEffect(() => {
    if (!ready || !app.profiles.length) return;
    if (profileId && app.profiles.some((p) => p.id === profileId)) return;
    let last: string | null = null;
    try {
      last = localStorage.getItem(LAST_PROFILE_KEY);
    } catch {}
    // 이 기기에 기록이 없으면(다른 기기·브라우저) 가장 최근에 만든 코스의 프로필
    if (!last) {
      const recent = [...app.myCourses]
        .filter((c) => c.profileId)
        .sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")))[0];
      last = recent?.profileId ?? null;
    }
    const pick = app.profiles.length === 1 ? app.profiles[0] : app.profiles.find((p) => p.id === last);
    setProfileId(pick?.id ?? null);
    if (pick && !modesTouched) setModes(defaultModes(pick.taste));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, app.profiles, app.myCourses, profileId]);

  /* ---- 입력할 때마다 임시 저장 (기본값 그대로면 지워요) ---- */
  const dirty =
    !!title.trim() ||
    picked.length > 0 ||
    mustVisit.length > 0 ||
    !!mustInput.trim() ||
    (!!date && date !== todayIso()) ||
    startMin !== DEFAULT_START ||
    endMin !== DEFAULT_END ||
    modesTouched ||
    mixTouched ||
    noteOn ||
    !!note.trim();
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
        mustPlaces,
        centers,
        here: hereName,
        mustInput,
        mix: mixTouched ? mix : null,
        noteOn,
        note,
      };
      localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {}
  }, [ready, dirty, profileId, title, regions, picked, date, startMin, endMin, modes, modesTouched, mustVisit, mustPlaces, centers, hereName, mustInput, mix, mixTouched, noteOn, note]);

  /* ---- 시간대가 바뀌면 코스 구성도 맞춰요 (직접 바꿨으면 최대값 안으로만) ---- */
  useEffect(() => {
    setMix((cur) => (mixTouched ? clampMix(cur, startMin, endMin) : defaultMix(startMin, endMin)));
  }, [startMin, endMin, mixTouched]);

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
    setMustPlaces({});
    setCenters({});
    setHereName(null);
    setLocError(null);
    setMustInput("");
    setModesTouched(false);
    setModes(defaultModes(profile?.taste));
    setMixTouched(false);
    setMix(defaultMix(DEFAULT_START, DEFAULT_END));
    setNoteOn(false);
    setNote("");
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

  /** 고른 지역 근처의 다른 지역 3곳으로 추천 칩을 바꿔요 (모르면 그대로) */
  const nearReq = useRef(0);
  const loadNearby = async (name: string, at?: XY, exclude: string[] = []) => {
    const req = ++nearReq.current;
    setNearLoading(true);
    try {
      const params = new URLSearchParams({ name });
      if (at) {
        params.set("x", String(at.x));
        params.set("y", String(at.y));
      }
      if (exclude.length) params.set("exclude", exclude.join(","));
      const r = await api<{ center: XY | null; suggestions: string[] }>(`/api/regions/nearby?${params}`);
      if (req !== nearReq.current) return;
      if (r.center) setCenters((c) => (c[name] ? c : { ...c, [name]: r.center! }));
      if (r.suggestions.length) setRegions(r.suggestions.slice(0, REGION_CHIPS));
    } catch {
      // 못 찾으면 원래 추천 지역 그대로
    } finally {
      if (req === nearReq.current) setNearLoading(false);
    }
  };

  // [다른 지역 보기]: 고른 지역이 있으면 그 근처의 다음 후보, 없으면 무작위 (대신 골라 주지는 않아요)
  const shuffleRegions = () => {
    if (picked.length) loadNearby(picked[0], centers[picked[0]], [...picked, ...regions]);
    else setRegions(pickRegions(REGION_CHIPS));
  };
  /** 지역 고르기/빼기 (최대 2곳). at은 검색으로 고른 곳의 좌표 */
  const toggleRegion = (r: string, at?: XY): boolean => {
    const v = cleanRegionName(r);
    if (!v) return false;
    if (picked.includes(v)) {
      setPicked(picked.filter((x) => x !== v));
      if (v === hereName) setHereName(null);
      return false;
    }
    if (picked.length >= MAX_REGIONS) {
      app.toast(`지역은 ${MAX_REGIONS}곳까지 고를 수 있어요. 하나를 빼고 골라 주세요`);
      return false;
    }
    const here = at ?? centers[v] ?? regionCoord(v);
    // 두 번째 지역이 너무 멀면 막아요 (하루 코스로 오갈 수 없는 거리)
    const first = picked[0];
    const there = first ? centers[first] ?? regionCoord(first) : undefined;
    if (here && there) {
      const km = kmBetween(here, there);
      if (km > MAX_REGION_GAP_KM) {
        app.toast(`${first}와(과) ${v}은(는) 약 ${Math.round(km)}km 떨어져 있어 한 코스로 묶을 수 없어요. 가까운 지역을 골라 주세요`);
        return false;
      }
    }
    if (here) setCenters((c) => ({ ...c, [v]: here }));
    setPicked([...picked, v]);
    if (flash === "region") setFlash(null);
    // 첫 지역을 고르면 추천 칩을 그 근처 지역으로 바꿔요
    if (!picked.length) loadNearby(v, here, [v]);
    // 지역을 고를 때마다 그 지역 이름이 들어간 다른 제목 예시를 보여 줘요
    setTitleSeed((s) => s + 1 + Math.floor(Math.random() * 7));
    return true;
  };
  // 위치를 찾는 동안 다른 지역을 고를 수 있어서, 찾은 뒤에는 그때의 최신 함수로 넣어요
  const toggleRef = useRef(toggleRegion);
  toggleRef.current = toggleRegion;

  /** [📍 내 위치]: 위치 권한 → 동네 이름(가까운 역 우선) → 고른 지역으로. 이미 골랐으면 다시 누를 때 빠져요 */
  const pickHere = async () => {
    if (locating) return;
    if (hereName && picked.includes(hereName)) {
      toggleRegion(hereName);
      return;
    }
    if (picked.length >= MAX_REGIONS) {
      app.toast(`지역은 ${MAX_REGIONS}곳까지 고를 수 있어요. 하나를 빼고 골라 주세요`);
      return;
    }
    setLocError(null);
    setLocating(true);
    try {
      const spot = await findMySpot();
      const at = { x: spot.x, y: spot.y };
      const name = cleanRegionName(spot.name);
      if (picked.includes(name)) {
        // 같은 이름을 이미 골랐으면 중심만 내 위치로 맞춰요
        setCenters((c) => ({ ...c, [name]: at }));
        setHereName(name);
      } else if (toggleRef.current(name, at)) {
        setHereName(name);
      }
      if (spot.accuracy > LOOSE_ACCURACY_M) app.toast(`위치 오차가 약 ${(spot.accuracy / 1000).toFixed(1)}km라 정확하지 않을 수 있어요`);
    } catch (e) {
      setLocError(e instanceof Error ? e.message : "지금 위치를 찾지 못했어요");
    } finally {
      setLocating(false);
    }
  };
  const hereOn = !!hereName && picked.includes(hereName);
  /** 고른 두 지역 사이 거리 (km, 모르면 undefined) */
  const regionGapKm = (() => {
    if (picked.length < 2) return undefined;
    const a = centers[picked[0]] ?? regionCoord(picked[0]);
    const b = centers[picked[1]] ?? regionCoord(picked[1]);
    return a && b ? kmBetween(a, b) : undefined;
  })();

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

  const addMust = (name: string, place?: PlaceSuggestion) => {
    const v = name.trim();
    if (!v || mustVisit.includes(v) || mustVisit.length >= MAX_MUST) return;
    setMustVisit([...mustVisit, v]);
    // 목록에서 고른 곳은 그 장소 그대로 넣을 수 있게 id·좌표를 기억해요
    if (place) setMustPlaces((m) => ({ ...m, [v]: { name: v, id: place.id, x: place.x, y: place.y } }));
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

  const mixEmpty = !mix.meals && !mix.cafes && !mix.walk && !mix.hobby;
  const submit = () => {
    if (!profile || !region) return showMissing();
    if (mixEmpty) {
      app.toast("식사·카페·산책·취미 활동 중 하나 이상 골라 주세요");
      return;
    }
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
      // 내 위치로 고른 지역은 그 좌표를 중심으로 (나머지는 서버가 이름으로 찾아요)
      ...(hereOn ? { regionCoords: picked.map((p) => (p === hereName ? centers[p] ?? null : null)) } : {}),
      day,
      timeSlot,
      mustVisit: must,
      mustPlaces: must.map((m) => mustPlaces[m] ?? { name: m }),
      transportModes: modes,
      mix: { ...mix, ...(noteOn && note.trim() ? { note: note.trim() } : {}) },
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
        <Field ref={profileRef} step={1} label="어떤 취향으로 만들까요?" hint={profile ? undefined : "취향 프로필을 골라 주세요"} flash={flash === "profile"} flashText="취향 프로필을 골라 주세요">
          <HScroll className="-mx-4 flex gap-3 px-4">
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
          </HScroll>
          {profile &&
            (() => {
              // 취향은 2~3개만 먼저 보여 주고, [더 보기]를 누르면 전부 + [취향 수정]
              const chips = profile.tasteCardIds.flatMap((id) => {
                const t = chipOf(id);
                return t ? [{ id, ...t }] : [];
              });
              const shown = tasteOpen ? chips : chips.slice(0, TASTE_PREVIEW);
              const hidden = chips.length - shown.length;
              return (
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  {shown.map((t) => (
                    <span key={t.id} className="rounded-full bg-gray-100 px-2.5 py-1 text-xs text-gray-600">
                      {t.emoji} {t.label}
                    </span>
                  ))}
                  {!tasteOpen ? (
                    <button
                      onClick={() => setTasteOpen(true)}
                      aria-expanded={false}
                      className="flex items-center gap-0.5 rounded-full px-2 py-1 text-xs font-semibold text-stone active:bg-sand"
                    >
                      {hidden > 0 ? `+${hidden} 더 보기` : "더 보기"} <ChevronDown size={12} />
                    </button>
                  ) : (
                    <>
                      <Link
                        href={`/profile/${profile.id}/edit`}
                        className="flex items-center gap-1 rounded-full border border-line px-2.5 py-1 text-xs font-semibold text-stone active:bg-sand"
                      >
                        <Pencil size={11} /> 취향 수정
                      </Link>
                      <button
                        onClick={() => setTasteOpen(false)}
                        aria-expanded
                        className="flex items-center gap-0.5 rounded-full px-2 py-1 text-xs font-semibold text-stone active:bg-sand"
                      >
                        접기 <ChevronDown size={12} className="rotate-180" />
                      </button>
                    </>
                  )}
                </div>
              );
            })()}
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
          <p className="mb-2 text-xs font-medium text-gray-500">
            지역 <span className="text-gray-400">· 최대 {MAX_REGIONS}곳</span>
          </p>
          {/* 내가 정하는 방법 두 가지 (내 위치 · 직접 입력) → 아래에 추천 지역 3곳 */}
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={pickHere}
              aria-pressed={hereOn}
              aria-busy={locating}
              className={cn(
                "flex h-11 min-w-0 items-center justify-center gap-1.5 rounded-2xl border px-3 text-sm font-semibold transition-colors",
                hereOn ? "border-primary bg-primary-soft text-primary" : "border-line bg-sand text-foreground",
              )}
            >
              {locating ? <Loader2 size={16} className="shrink-0 animate-spin" /> : <LocateFixed size={16} className={cn("shrink-0", !hereOn && "text-primary")} />}
              <span className="truncate">{locating ? "위치 찾는 중…" : hereOn ? `내 위치 · ${hereName}` : "내 위치"}</span>
            </button>
            <button
              onClick={() => setCustomOpen((v) => !v)}
              aria-expanded={customOpen}
              className={cn(
                "flex h-11 items-center justify-center gap-1.5 rounded-2xl border px-3 text-sm font-semibold transition-colors",
                customOpen ? "border-foreground bg-foreground text-white" : "border-line bg-sand text-foreground",
              )}
            >
              <Search size={16} className="shrink-0" /> 직접 입력
            </button>
          </div>
          {locError && (
            <p className="mt-1.5 flex items-start gap-1 text-xs leading-relaxed text-primary-strong">
              <TriangleAlert size={12} className="mt-0.5 shrink-0" /> {locError}
            </p>
          )}
          {customOpen && (
            <div className="mt-2">
              <PlaceSearch
                query={regionQuery}
                onQueryChange={setRegionQuery}
                region=""
                disabled={picked.length >= MAX_REGIONS}
                placeholder={picked.length >= MAX_REGIONS ? `지역은 ${MAX_REGIONS}곳까지 고를 수 있어요` : "역·동네 이름 검색 (예: 강남역, 연남동)"}
                listLabel="카카오맵 검색 결과 · 정확도 순"
                autoFocus
                onPick={(name, place) => {
                  toggleRegion(name, place?.x && place?.y ? { x: place.x, y: place.y } : undefined);
                  setRegionQuery("");
                }}
              />
            </div>
          )}
          <div className="mt-3 mb-1.5 flex items-center justify-between">
            <p className="text-[11px] font-medium text-gray-400">{picked.length ? "고른 지역 · 추천" : "추천 지역"}</p>
            <button onClick={shuffleRegions} className="-my-1 flex h-8 items-center gap-1 text-xs font-medium text-gray-500">
              <RefreshCw size={12} className={cn(nearLoading && "animate-spin")} /> 다른 지역 보기
            </button>
          </div>
          {/* 고른 지역(추천 칩에 없는 곳)을 앞에, 이어서 추천 지역 */}
          <div className="flex flex-wrap gap-2">
            {[...picked, ...regions.filter((r) => !picked.includes(r))].map((r) => {
              const on = picked.includes(r);
              const mine = on && r === hereName;
              return (
                <button
                  key={r}
                  onClick={() => toggleRegion(r)}
                  aria-pressed={on}
                  aria-label={on ? `${r} 빼기` : r}
                  className={cn(
                    "flex h-10 items-center gap-1 rounded-full border px-4 text-sm font-semibold",
                    on ? "border-primary bg-primary text-white" : "border-line bg-surface text-gray-600",
                  )}
                >
                  {mine && <LocateFixed size={13} className="-ml-1" aria-label="내 위치" />}
                  {r}
                  {on && <X size={14} className="-mr-1" />}
                </button>
              );
            })}
          </div>
          <p className="mt-1.5 text-xs text-gray-500">
            {picked.length >= MAX_REGIONS
              ? `${picked.join(", ")} 두 곳을 오가며 코스를 짜요. 바꾸려면 하나를 눌러 빼 주세요`
              : picked.length === 1
                ? `${picked[0]} 근처 지역을 추천해 드렸어요. 한 곳 더 고르면 두 지역을 이어서 코스를 짜요`
                : "내 위치나 추천 지역을 누르거나, [직접 입력]으로 역·동네를 검색해 골라 주세요"}
          </p>
          {regionGapKm !== undefined && regionGapKm > WARN_REGION_GAP_KM && (
            <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-primary">
              <TriangleAlert size={12} /> 두 지역이 약 {Math.round(regionGapKm)}km 떨어져 있어 이동이 길어질 수 있어요
            </p>
          )}
          <p className="mt-4 mb-2 text-xs font-medium text-gray-500">날짜</p>
          <HScroll className="-mx-4 flex gap-1.5 px-4">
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
            {/* 일주일 뒤 날짜는 달력으로. 달력에서 고른 날짜는 이 버튼에 보여요 */}
            {(() => {
              const later = !!date && !dates.some((d) => d.iso === date);
              return (
                <button
                  onClick={() => setCalendarOpen(true)}
                  aria-label={later ? `${dateOf(date).getMonth() + 1}월 ${dateOf(date).getDate()}일 ${day}요일, 달력 보기` : "달력 보기"}
                  className={cn(
                    "flex h-[60px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl border px-3 text-[11px] font-semibold",
                    later ? "border-primary bg-primary text-white" : "border-line bg-surface text-stone",
                  )}
                >
                  <CalendarDays size={18} />
                  {later ? `${dateOf(date).getMonth() + 1}/${dateOf(date).getDate()} ${day}` : "달력 보기"}
                </button>
              );
            })()}
          </HScroll>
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

        {/* 4. 코스 구성: 체크만 하면 돼요 (식사·카페는 횟수도) */}
        <Field step={4} label="무엇을 넣을까요?" hint="중복 선택">
          <div className="flex flex-col gap-2">
            <MixRow
              emoji="🍽️"
              label="식사"
              on={mix.meals > 0}
              onToggle={() => {
                setMixTouched(true);
                setMix((m) => ({ ...m, meals: m.meals > 0 ? 0 : 1 }));
              }}
              count={mix.meals}
              max={maxMeals(startMin, endMin)}
              unit="끼"
              onCount={(n) => {
                setMixTouched(true);
                setMix((m) => ({ ...m, meals: n }));
              }}
            />
            <MixRow
              emoji="☕"
              label="카페"
              on={mix.cafes > 0}
              onToggle={() => {
                setMixTouched(true);
                setMix((m) => ({ ...m, cafes: m.cafes > 0 ? 0 : 1 }));
              }}
              count={mix.cafes}
              max={maxCafes(startMin, endMin)}
              unit="곳"
              onCount={(n) => {
                setMixTouched(true);
                setMix((m) => ({ ...m, cafes: n }));
              }}
            />
            <div className="flex flex-wrap gap-2">
              <MixToggle
                emoji="🌳"
                label="산책"
                on={mix.walk}
                onToggle={() => {
                  setMixTouched(true);
                  setMix((m) => ({ ...m, walk: !m.walk }));
                }}
              />
              <MixToggle
                emoji="🎨"
                label="취미 활동"
                on={mix.hobby}
                onToggle={() => {
                  setMixTouched(true);
                  setMix((m) => ({ ...m, hobby: !m.hobby }));
                }}
              />
              <MixToggle emoji="✍️" label="직접 입력" on={noteOn} onToggle={() => setNoteOn((v) => !v)} />
            </div>
            {noteOn && (
              <div>
                <textarea
                  value={note}
                  maxLength={MIX_NOTE_MAX}
                  rows={2}
                  autoFocus={!note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="편하게 적어 주세요. 예: 점심은 뜨끈한 국물, 보드게임 카페 꼭 가고 싶어요"
                  className="w-full resize-none rounded-2xl border border-line bg-surface px-4 py-3 text-[15px] outline-none focus:ring-2 focus:ring-primary"
                />
                <p className="mt-1 text-right font-num text-[11px] text-gray-400">
                  {note.length}/{MIX_NOTE_MAX}
                </p>
              </div>
            )}
          </div>
          <p className="mt-2 text-xs text-gray-500">
            {!mix.meals && !mix.cafes && !mix.walk && !mix.hobby
              ? "식사·카페·산책·취미 활동 중 하나 이상 골라 주세요"
              : !mix.walk && !mix.hobby
                ? "산책·취미 활동은 넣지 않고, 남는 시간은 여유 시간으로 비워 둬요"
                : noteOn && note.trim()
                  ? "적어 주신 요청은 AI가 해석해서 장소 찾기와 코스에 반영해요"
                  : mixTouched
                    ? "고른 횟수에 맞춰 코스를 짜요"
                    : "시간대에 맞춰 골라 뒀어요. 바꾸면 그대로 반영해요"}
          </p>
        </Field>

        {/* 5. 주 이동 수단 */}
        <Field step={5} label="주 이동 수단" hint={`최대 ${MAX_MOVE_MODES}개 선택`}>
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

        {/* 6. 필수 방문 장소 */}
        <Field step={6} label="꼭 가고 싶은 곳이 있나요?" hint={`선택 · 최대 ${MAX_MUST}곳`}>
          <PlaceSearch
            query={mustInput}
            onQueryChange={setMustInput}
            region={picked[0] ?? ""}
            destOnly
            disabled={mustVisit.length >= MAX_MUST}
            onPick={(name, place) => {
              addMust(name, place);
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
                  <button aria-label={`${m} 삭제`} onClick={() => {
                      setMustVisit(mustVisit.filter((x) => x !== m));
                      setMustPlaces((cur) => Object.fromEntries(Object.entries(cur).filter(([name]) => name !== m)));
                    }}>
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

      {/* 일주일 뒤 날짜 고르기 */}
      <BottomSheet open={calendarOpen} onClose={() => setCalendarOpen(false)} title="날짜 고르기">
        <DateCalendar
          value={date}
          onPick={(iso) => {
            setDate(iso);
            setCalendarOpen(false);
          }}
        />
      </BottomSheet>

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

/** 코스 구성 한 줄: 체크 + 횟수 [-][+] (식사·카페) */
function MixRow({
  emoji,
  label,
  on,
  onToggle,
  count,
  max,
  unit,
  onCount,
}: {
  emoji: string;
  label: string;
  on: boolean;
  onToggle: () => void;
  count: number;
  max: number;
  unit: string;
  onCount: (n: number) => void;
}) {
  return (
    <div className={cn("flex h-14 items-center rounded-2xl border pr-2", on ? "border-primary bg-primary-soft" : "border-gray-200 bg-surface")}>
      <button onClick={onToggle} aria-pressed={on} className="flex h-full flex-1 items-center gap-2.5 pl-4 text-left text-[15px] font-semibold">
        <CheckBox on={on} />
        <span className="text-lg">{emoji}</span>
        <span className={on ? "text-primary" : "text-gray-700"}>{label}</span>
      </button>
      {on && (
        <div className="flex items-center gap-1">
          <button
            onClick={() => onCount(Math.max(1, count - 1))}
            disabled={count <= 1}
            aria-label={`${label} 하나 줄이기`}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-surface text-foreground active:bg-sand disabled:opacity-30"
          >
            <Minus size={16} />
          </button>
          <span className="w-10 text-center font-num text-[15px] font-bold text-primary" aria-live="polite">
            {count}
            {unit}
          </span>
          <button
            onClick={() => onCount(Math.min(max, count + 1))}
            disabled={count >= max}
            aria-label={`${label} 하나 늘리기`}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-surface text-foreground active:bg-sand disabled:opacity-30"
          >
            <Plus size={16} />
          </button>
        </div>
      )}
    </div>
  );
}

/** 코스 구성 체크 버튼 (산책·취미 활동·직접 입력) */
function MixToggle({ emoji, label, on, onToggle }: { emoji: string; label: string; on: boolean; onToggle: () => void }) {
  return (
    <button
      onClick={onToggle}
      aria-pressed={on}
      className={cn(
        "flex h-11 items-center gap-1.5 rounded-full border pr-4 pl-3 text-sm font-semibold whitespace-nowrap",
        on ? "border-primary bg-primary-soft text-primary" : "border-gray-200 bg-surface text-gray-700",
      )}
    >
      <CheckBox on={on} small />
      <span>{emoji}</span>
      {label}
    </button>
  );
}

function CheckBox({ on, small = false }: { on: boolean; small?: boolean }) {
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center rounded-md",
        small ? "h-4 w-4" : "h-5 w-5",
        on ? "bg-primary text-white" : "border border-line-strong bg-surface",
      )}
    >
      {on && <Check size={small ? 11 : 13} strokeWidth={3} />}
    </span>
  );
}
