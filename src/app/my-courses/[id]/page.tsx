"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { DeleteCourseModal } from "@/components/DeleteCourseModal";
import { DirectPlaceSearch } from "@/components/DirectPlaceSearch";
import {
  ArrowUpDown,
  Bike,
  Bus,
  CalendarDays,
  Copy,
  Lock,
  LockOpen,
  Car,
  CarTaxiFront,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Footprints,
  GripVertical,
  Info,
  Link2,
  Loader2,
  MapPin,
  MapPinPlus,
  NotebookPen,
  MessageCircle,
  Minus,
  MoreHorizontal,
  Users,
  MoreVertical,
  Navigation,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Scooter,
  Share2,
  Sparkles,
  TrainFront,
  Trash2,
  TriangleAlert,
  X,
  type LucideIcon,
} from "lucide-react";
import { hoursTextFor, openStatus, type OpenStatus } from "@/lib/hours";
import { useApp } from "@/components/AppProvider";
import { useLongPressReorder } from "@/components/useLongPressReorder";
import { BottomSheet, MockPhoto, Modal, SubHeader } from "@/components/ui";
import { StopTimeSlider } from "@/components/StopTimeSlider";
import { api } from "@/lib/api";
import { loadKakaoShare, sendCourseToKakao, type ShareInfo } from "@/lib/kakaoShare";
import { CourseMap } from "@/components/CourseMap";
import { RouteArtSection } from "@/components/RouteArtSection";
import { ADD_CATEGORIES, defaultStay, type AddCategory, type NearbyRequest } from "@/lib/addPlace";
import { DAYS } from "@/lib/mock";
import { chipLabels } from "@/lib/taste";
import { ALT_COUNT, SEEN_MAX, type EditorStop, type GenerateCourseRequest, type GenerateCourseResponse, type MyCourse, type Place } from "@/lib/types";
import { PlaceWorldCup, type CupMeta } from "@/components/PlaceWorldCup";
import { CollabSheet, VoteRow } from "@/components/CollabParts";
import { useCollab } from "@/components/useCollab";
import { TRAVEL_MIN, categoryLabel, cn, formatDuration, formatMin, stopStartTimes } from "@/lib/utils";
import {
  courseLegs,
  courseMoveContext,
  formatDistance,
  gapOf,
  haversineMeters,
  kakaoRouteUrl,
  MOVE_MODES,
  moveModeLabel,
  planLeg,
  planLegAs,
  stayText,
  transitLegsToFetch,
  type MoveLeg,
  type MoveMode,
  type TransitRoute,
  type TransitStep,
} from "@/lib/itinerary";

const SUMMARY_LABELS = ["대표 메뉴", "핵심 장점", "방문 팁"];
/** 장소 사이 여유 시간 버튼 단위·최대 */
const GAP_STEP = 30;
const MAX_GAP = 720;
/** 한 코스에 넣을 수 있는 장소 수 (서버 검사와 같아요) */
const MAX_STOPS = 12;
/** [AI로 다시 짜기]에서 남길 수 있는 고정 장소 수 (코스 만들기의 필수 장소와 같아요) */
const MAX_LOCKED = 3;
/** 편집 모드 처음 들어갔을 때 사용법 안내를 봤는지 */
const TIP_KEY = "mamdaero:editor-tip:v2";
/** 보기 모드에서 '카드를 누르면 사진·영업시간·메모' 안내를 봤는지 */
const CARD_TIP_KEY = "mamdaero:card-tip:v1";
/** 서버에 대중교통 길찾기 키(ODSAY_API_KEY)가 없으면 이번 접속 동안은 다시 묻지 않아요 */
let transitOff = false;

interface TransitResponse {
  enabled: boolean;
  /** "출발 장소 id>도착 장소 id" → 경로 (null = 경로 없음) */
  routes: Record<string, TransitRoute | null>;
}

type Snapshot = Pick<MyCourse, "stops" | "startMin" | "day">;
const placeOf = (s: EditorStop) => s.options[s.selected];
const hasXY = (p?: Pick<Place, "x" | "y"> | null): p is Place & { x: number; y: number } =>
  !!p && typeof p.x === "number" && typeof p.y === "number";
const isWarn = (s: OpenStatus) => s === "closedDay" || s === "outsideHours";

export default function CourseEditorPage() {
  const { id } = useParams<{ id: string }>();
  const app = useApp();
  const course = app.myCourses.find((c) => c.id === id);

  // 처음 열면 NEW 배지 해제
  useEffect(() => {
    if (course?.isNew) app.updateMyCourse(course.id, { isNew: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [course?.id]);

  // 공유 링크로 '보기·투표만' 함께 보는 코스는 편집 화면 대신 코스 보기(투표) 화면으로
  const router = useRouter();
  const viewOnly = course?.shared?.role === "view";
  useEffect(() => {
    if (viewOnly) router.replace(`/community/${id}`);
  }, [viewOnly, id, router]);
  if (viewOnly) return null;

  if (!course) {
    return (
      <div>
        <SubHeader title="코스" />
        <p className="py-24 text-center text-gray-400">
          {app.session.status === "loading"
            ? "코스를 불러오는 중이에요…"
            : !app.loggedIn
              ? "로그인하면 내 코스를 볼 수 있어요."
              : "코스를 찾을 수 없어요."}
        </p>
      </div>
    );
  }
  return <Editor course={course} />;
}

function Editor({ course }: { course: MyCourse }) {
  const app = useApp();
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [detailIdx, setDetailIdx] = useState<number | null>(null);
  const [swapIdx, setSwapIdx] = useState<number | null>(null);
  /** [+ 다른 장소 넣기]로 장소를 넣을 자리 (이 순서 앞에 들어가요) */
  const [addAt, setAddAt] = useState<number | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [titleOpen, setTitleOpen] = useState(false);
  /** 지도 핀·영업시간 경고에서 넘어왔을 때 잠깐 강조할 카드 */
  const [flashIdx, setFlashIdx] = useState<number | null>(null);
  const [tipOpen, setTipOpen] = useState(false);
  /** 구간 이동 수단 고르기 (i번째 장소 → 다음 장소) */
  const [legIdx, setLegIdx] = useState<number | null>(null);
  const [dayOpen, setDayOpen] = useState(false);
  /** AI로 다시 짜기: 확인 창 → 진행 중 */
  const [regen, setRegen] = useState<"confirm" | "running" | null>(null);
  const [duplicating, setDuplicating] = useState(false);
  /** 편집 모드에서 카드 [⋯]로 연 장소 (시간 조절·바꾸기·고정·빼기) */
  const [stopMenuIdx, setStopMenuIdx] = useState<number | null>(null);
  /** 함께 보기 · 공유 설정 창 */
  const [collabOpen, setCollabOpen] = useState(false);
  /** 주인이 아니면 함께 편집하는 사람 (게시·삭제·AI 다시 짜기는 주인만) */
  const isOwner = (course.shared?.role ?? "owner") === "owner";
  const collab = useCollab(course.id, !!course.shared);
  const showVotes = !!course.shared && !!collab.state?.ready && collab.state.allowVotes;
  /** 보기 모드 첫 방문: '카드를 누르면 자세히' 안내 */
  const [cardTip, setCardTip] = useState(false);
  useEffect(() => {
    try {
      if (!localStorage.getItem(CARD_TIP_KEY)) setCardTip(true);
    } catch {}
  }, []);
  const closeCardTip = () => {
    setCardTip(false);
    try {
      localStorage.setItem(CARD_TIP_KEY, "1");
    } catch {}
  };

  const stops = course.stops;
  const times = stopStartTimes(course.startMin, stops);
  // 장소를 바꾸거나 순서를 바꾸면 지금 고른 장소 기준으로 구간을 다시 계산해요
  const legs = courseLegs(stops);
  const endMin = times[times.length - 1] + stops[stops.length - 1].duration;
  const profile = app.profiles.find((p) => p.id === course.profileId);
  const hours = stops.map((s, i) => (placeOf(s).real ? openStatus(placeOf(s), course.day, times[i], times[i] + s.duration) : "unknown"));
  const warnIdx = hours.flatMap((h, i) => (isWarn(h) ? [i] : []));
  const hasCost = stops.some((s) => typeof s.cost === "number");
  const totalCost = stops.reduce((a, s) => a + (s.cost ?? 0), 0);
  const lockedCount = stops.filter((s) => s.locked).length;

  /* ---- 변경 + 되돌리기: 바꾸기 전 상태를 기억해 두고 토스트의 [되돌리기]로 복원해요 ---- */
  const snapshot = (): Snapshot => ({ stops: course.stops, startMin: course.startMin, day: course.day });
  const undoToast = (message: string, before: Snapshot) =>
    app.toast(message, {
      label: "되돌리기",
      onClick: () => {
        app.updateMyCourse(course.id, before);
        app.toast("되돌렸어요");
      },
    });
  const commit = (patch: Partial<Snapshot>, message: string) => {
    const before = snapshot();
    app.updateMyCourse(course.id, patch);
    undoToast(message, before);
  };

  // 예비안이 아직 없는 장소가 있으면 백그라운드로 찾기 (생성 직후 놓쳤거나, 앱을 다시 연 경우)
  const altStatus = app.altStatus[course.id];
  const hasPending = stops.some((s) => s.altsPending && !s.fixed);
  useEffect(() => {
    if (hasPending && !altStatus) app.loadAlternatives(course.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [course.id, hasPending, altStatus]);

  /* ---- 공유: SDK와 공유 정보를 미리 받아 두면 누르자마자 카톡이 열려요 (늦게 열면 PC 브라우저가 창을 막아요) ---- */
  const [shareInfo, setShareInfo] = useState<ShareInfo | null>(null);
  const [sharing, setSharing] = useState(false);
  const [canNativeShare, setCanNativeShare] = useState(false);
  useEffect(() => {
    loadKakaoShare().catch(() => {});
    api<ShareInfo>(`/api/courses/${course.id}/share`, "POST").then(setShareInfo).catch(() => {});
    setCanNativeShare(typeof navigator.share === "function");
  }, [course.id]);
  const getShareInfo = async () => {
    const info = shareInfo ?? (await api<ShareInfo>(`/api/courses/${course.id}/share`, "POST"));
    setShareInfo(info);
    return info;
  };
  const shareToKakao = async () => {
    setSharing(true);
    try {
      const info = await getShareInfo();
      sendCourseToKakao(await loadKakaoShare(), info);
    } catch (e) {
      app.toast(e instanceof Error ? e.message : "카카오톡으로 공유하지 못했어요");
    } finally {
      setSharing(false);
    }
  };
  const copyLink = async () => {
    setMenuOpen(false);
    try {
      const info = await getShareInfo();
      await navigator.clipboard.writeText(info.url);
      app.toast("코스 링크를 복사했어요. 받은 사람은 로그인 없이 볼 수 있어요");
    } catch {
      app.toast("링크를 복사하지 못했어요");
    }
  };
  const nativeShare = async () => {
    setMenuOpen(false);
    try {
      const info = await getShareInfo();
      await navigator.share({ title: info.title, text: info.description, url: info.url });
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") app.toast("공유하지 못했어요");
    }
  };

  /* ---- 편집 모드 ---- */
  const startEditing = () => {
    setEditing(true);
    try {
      if (!localStorage.getItem(TIP_KEY)) setTipOpen(true);
    } catch {}
  };
  const closeTip = () => {
    setTipOpen(false);
    try {
      localStorage.setItem(TIP_KEY, "1");
    } catch {}
  };

  /** 지도 핀·경고 배지 → 그 카드로 스크롤하고 잠깐 강조 */
  const flashTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const scrollToStop = (i: number) => {
    itemRefs.current[i]?.scrollIntoView({ behavior: "smooth", block: "center" });
    setFlashIdx(i);
    clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlashIdx(null), 1800);
  };

  /** 슬라이더로 i번째 장소의 도착·떠나는 시각을 바꿔요. 첫 장소는 코스 출발 시각, 나머지는 앞에 여유 시간으로 */
  const setStopTime = (i: number, start: number, end: number) => {
    const next = stops.map((s, j) => (j === i ? { ...s, duration: end - start } : s));
    if (i === 0) {
      app.updateMyCourse(course.id, { startMin: start, stops: next });
      return;
    }
    const earliest = times[i] - gapOf(stops, i);
    const gap = Math.max(0, Math.min(MAX_GAP, start - earliest));
    next[i] = { ...next[i], gapBefore: gap || undefined };
    app.updateMyCourse(course.id, { stops: next });
  };
  const sliderBefore = useRef<Snapshot | null>(null);

  const setGap = (i: number, gap: number) => {
    const g = Math.max(0, Math.min(MAX_GAP, gap));
    navigator.vibrate?.(6);
    app.updateMyCourse(course.id, { stops: stops.map((s, j) => (j === i ? { ...s, gapBefore: g || undefined } : s)) });
  };

  const removeStop = (i: number) => {
    const name = placeOf(stops[i]).name;
    const next = stops.filter((_, j) => j !== i);
    // 첫 장소를 빼면 다음 장소가 원래 시각에 시작하도록 출발 시각을 옮겨요
    if (i === 0) commit({ startMin: times[1], stops: next.map((s, j) => (j === 0 ? { ...s, gapBefore: undefined } : s)) }, `'${name}'을(를) 뺐어요`);
    else commit({ stops: next }, `'${name}'을(를) 뺐어요`);
  };

  const swapTo = (i: number, optionIdx: number) => {
    setSwapIdx(null);
    commit({ stops: stops.map((s, j) => (j === i ? { ...s, selected: optionIdx } : s)) }, `${stops[i].options[optionIdx].name}(으)로 바꿨어요`);
  };

  /**
   * 월드컵 결과 반영: 우승한 곳이 코스에 들어가고, 진 후보는 이 자리의 '이미 본 곳'에 넣어 다시는 추천하지 않아요.
   * 아직 대결하지 않은 후보만 예비안으로 남기고, 남은 후보가 없으면 새 후보를 바로 찾아 둬요 (이미 본 곳은 빼고).
   * 토스트의 [되돌리기]로 진 후보까지 그대로 되돌릴 수 있어요.
   */
  const finishCup = (i: number, k: number, lost: number[]) => {
    setSwapIdx(null);
    const s = stops[i];
    const winner = s.options[k];
    if (!winner) return;
    const lostIds = new Set(lost.map((n) => s.options[n]?.id).filter(Boolean) as string[]);
    lostIds.delete(winner.id);
    if (k === s.selected && !lostIds.size) return; // 대결 없이 그대로
    const rest = s.options.filter((o, n) => n !== k && !lostIds.has(o.id));
    const seenIds = [...new Set([...(s.seenIds ?? []), ...lostIds])].slice(-SEEN_MAX);
    const next: EditorStop = { ...s, options: [winner, ...rest], selected: 0, seenIds };
    if (!rest.length && !s.fixed) next.altsPending = true;
    const changed = k !== s.selected;
    commit(
      { stops: stops.map((x, j) => (j === i ? next : x)) },
      changed ? `${winner.name}(으)로 바꿨어요` : `'${winner.name}' 그대로 둘게요. 진 후보는 다시 추천하지 않아요`,
    );
    if (next.altsPending) app.loadAlternatives(course.id);
  };

  /** 새 후보 받기: 지금 장소만 남기고 예비안을 다시 찾아요 (지금까지 보여 준 후보는 모두 제외하고) */
  const refreshAlternatives = (i: number) => {
    const s = stops[i];
    const cur = placeOf(s);
    const seenIds = [...new Set([...(s.seenIds ?? []), ...s.options.map((o) => o.id).filter((id) => id !== cur.id)])].slice(-SEEN_MAX);
    app.updateMyCourse(course.id, {
      stops: stops.map((x, j) => (j === i ? { ...x, options: [cur], selected: 0, altsPending: true, seenIds } : x)),
    });
    app.loadAlternatives(course.id);
  };

  /** 직접 검색한 장소로 바꾸기: 예비안에 있으면 그걸 고르고, 없으면 예비안에 넣어서 골라요 */
  const swapToPlace = (i: number, place: Place) => {
    const s = stops[i];
    const exist = s.options.findIndex((o) => o.id === place.id);
    if (exist >= 0) return swapTo(i, exist);
    const options = [...s.options];
    if (options.length >= 1 + ALT_COUNT) {
      // 지금 고른 장소가 아닌 마지막 예비안을 빼요
      for (let k = options.length - 1; k >= 0; k--) {
        if (k !== s.selected) {
          options.splice(k, 1);
          break;
        }
      }
    }
    options.push(place);
    setSwapIdx(null);
    commit({ stops: stops.map((x, j) => (j === i ? { ...x, options, selected: options.length - 1 } : x)) }, `${place.name}(으)로 바꿨어요`);
  };

  /** 메모·비용처럼 되돌리기 토스트 없이 바로 고치는 값 */
  const patchStop = (i: number, patch: Partial<EditorStop>) =>
    app.updateMyCourse(course.id, { stops: stops.map((s, j) => (j === i ? { ...s, ...patch } : s)) });

  const toggleLock = (i: number) => {
    const s = stops[i];
    if (!s.locked && lockedCount >= MAX_LOCKED) {
      app.toast(`고정은 ${MAX_LOCKED}곳까지 할 수 있어요`);
      return;
    }
    patchStop(i, { locked: !s.locked || undefined });
    app.toast(s.locked ? "고정을 풀었어요" : `'${placeOf(s).name}'을(를) 고정했어요. AI로 다시 짜도 남아요`);
  };

  /** i번째 장소 → 다음 장소 구간의 이동 수단 (null = 자동 추천) */
  const setLegMode = (i: number, mode: MoveMode | null) => {
    setLegIdx(null);
    const toId = placeOf(stops[i + 1]).id;
    commit(
      { stops: stops.map((s, j) => (j === i ? { ...s, moveMode: mode ? { mode, toId } : undefined } : s)) },
      mode ? `이 구간은 ${moveModeLabel(mode)}(으)로 이동해요` : "이 구간은 자동 추천 수단으로 돌아갔어요",
    );
  };

  const changeDay = (d: string) => {
    setDayOpen(false);
    if (d === course.day) return;
    commit({ day: d }, `${d}요일 코스로 바꿨어요. 영업시간을 다시 확인했어요`);
  };

  /** 코스 복제: 같은 장소·시간으로 새 코스를 만들어 열어요 (게시·인증 상태는 빼고) */
  const duplicate = async () => {
    setMenuOpen(false);
    if (duplicating) return;
    setDuplicating(true);
    try {
      const saved = await app.saveCourse({
        ...course,
        title: `${course.title} 복사본`.slice(0, 40),
        pinned: false,
        published: false,
        verified: false,
        coverPhotoUrl: undefined,
      });
      app.toast("코스를 복제했어요. 복사본을 열었어요");
      router.push(`/my-courses/${saved.id}`);
    } catch (e) {
      app.toast(e instanceof Error ? e.message : "코스를 복제하지 못했어요");
    } finally {
      setDuplicating(false);
    }
  };

  /** 고정한 장소만 남기고 AI로 다시 짜기 (같은 지역·요일·시간대·이동 수단, 고정 장소는 필수 장소로) */
  const regenerate = async () => {
    const lockedStops = stops.filter((s) => s.locked).slice(0, MAX_LOCKED);
    setRegen("running");
    try {
      const regions = course.region.split(",").map((r) => r.trim()).filter(Boolean).slice(0, 2);
      const req: GenerateCourseRequest = {
        profileId: course.profileId,
        profileName: profile?.name ?? "",
        tasteCards: profile ? chipLabels(profile.tasteCardIds) : [],
        title: course.title,
        region: course.region,
        regions,
        day: course.day,
        timeSlot: course.timeSlot,
        mustVisit: lockedStops.map((s) => placeOf(s).name),
        // 고정한 그 가게 그대로 (이름만 보내면 비슷한 이름의 다른 곳이 걸릴 수 있어요)
        mustPlaces: lockedStops.map((s) => {
          const p = placeOf(s);
          return { name: p.name, id: p.id, x: p.x, y: p.y };
        }),
        transportModes: courseMoveContext(stops)?.modes,
      };
      const r = await api<GenerateCourseResponse>("/api/generate-course", "POST", req);
      // 고정했던 장소는 다시 고정하고, 적어 둔 메모·비용도 그대로
      const next = r.course.stops.map((s) => {
        const old = lockedStops.find((l) => placeOf(l).id === placeOf(s).id || placeOf(l).name === placeOf(s).name);
        return old ? { ...s, locked: true, note: old.note, cost: old.cost } : s;
      });
      commit({ stops: next, startMin: r.course.startMin }, "AI가 코스를 다시 짰어요");
      if (r.course.summary) app.updateMyCourse(course.id, { summary: r.course.summary, notices: r.course.notices });
      app.loadAlternatives(course.id);
      setRegen(null);
    } catch (e) {
      setRegen(null);
      app.toast(e instanceof Error ? e.message : "코스를 다시 짜지 못했어요");
    }
  };

  const insertPlace = (at: number, picked: Place, others: Place[], stay: number) => {
    const stop: EditorStop = {
      key: `add-${Date.now().toString(36)}`,
      options: [picked, ...others.filter((o) => o.id !== picked.id)].slice(0, 5),
      selected: 0,
      duration: stay,
    };
    setAddAt(null);
    commit({ stops: [...stops.slice(0, at), stop, ...stops.slice(at)] }, `'${picked.name}'을(를) 넣었어요`);
    setTimeout(() => scrollToStop(at), 80);
  };

  /* ---- 길게 눌러 드래그로 순서(=시간) 바꾸기 (편집 모드에서만) ---- */
  const stopsRef = useRef(stops);
  stopsRef.current = stops;
  const dragBefore = useRef<Snapshot | null>(null);
  const { listRef, itemRefs, dragIdx, pressIdx, bind, shouldIgnoreClick } = useLongPressReorder({
    keys: stops.map((s) => s.key),
    onMove: (from, to) => {
      dragBefore.current ??= snapshot();
      const next = [...stopsRef.current];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      stopsRef.current = next;
      app.updateMyCourse(course.id, { stops: next });
    },
    onEnd: (moved) => {
      if (moved && dragBefore.current) undoToast("순서를 바꾸고 시간을 다시 맞췄어요", dragBefore.current);
      dragBefore.current = null;
    },
  });

  /* ---- 대중교통 구간은 실제 버스·지하철 경로를 받아 와요 (한 번 찾은 구간은 코스에 저장) ---- */
  const asked = useRef(new Set<string>());
  const toFetch = transitOff ? [] : transitLegsToFetch(stops).filter((l) => !asked.current.has(`${l.fromId}>${l.toId}`));
  const fetchKey = toFetch.map((l) => `${l.fromId}>${l.toId}`).join(",");
  useEffect(() => {
    if (!toFetch.length) return;
    toFetch.forEach((l) => asked.current.add(`${l.fromId}>${l.toId}`));
    api<TransitResponse>("/api/transit", "POST", { legs: toFetch.map(({ fromId, toId, sx, sy, ex, ey }) => ({ fromId, toId, sx, sy, ex, ey })) })
      .then(({ enabled, routes }) => {
        if (!enabled) {
          transitOff = true;
          return;
        }
        const latest = stopsRef.current;
        let changed = false;
        const next = latest.map((s, i) => {
          const to = latest[i + 1];
          if (!to) return s;
          const fromId = placeOf(s).id;
          const toId = placeOf(to).id;
          const k = `${fromId}>${toId}`;
          if (!(k in routes)) return s;
          changed = true;
          return { ...s, transit: { fromId, toId, route: routes[k] } };
        });
        if (changed) app.updateMyCourse(course.id, { stops: next });
      })
      .catch((e) => console.warn("[transit]", e));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchKey]);

  const detailStop = detailIdx !== null ? stops[detailIdx] : null;
  const detailPlace = detailStop ? placeOf(detailStop) : null;
  const swapStop = swapIdx !== null ? stops[swapIdx] : null;
  const canAdd = stops.length < MAX_STOPS;
  // 인증·그림 지도는 코스 주인만 (함께 편집하는 사람에게는 안 보여요)
  const routeArt = isOwner ? <RouteArtSection courseId={course.id} className={course.verified ? "mt-5 px-4" : "mt-10 px-4"} /> : null;

  return (
    <div className="pb-32">
      <SubHeader
        title={course.title}
        onTitleClick={() => setTitleOpen(true)}
        titleLabel={`코스 제목: ${course.title}. 눌러서 바꾸기`}
        right={
          <div className="flex shrink-0 items-center gap-1">
            <SaveBadge status={app.saveStatus[course.id]} />
            {editing ? (
              <button
                onClick={() => setEditing(false)}
                className="flex h-10 items-center gap-1 rounded-full bg-primary px-4 text-[14px] font-bold text-white active:bg-primary-strong"
              >
                <Check size={16} strokeWidth={2.6} /> 완료
              </button>
            ) : (
              <button
                aria-label="더 보기"
                onClick={() => setMenuOpen(true)}
                className="flex h-10 w-10 items-center justify-center rounded-full text-stone active:bg-sand"
              >
                <MoreHorizontal size={20} />
              </button>
            )}
          </div>
        }
      />
      <TitleEditModal
        open={titleOpen}
        title={course.title}
        onClose={() => setTitleOpen(false)}
        onSave={(t) => {
          setTitleOpen(false);
          const before = course.title;
          app.updateMyCourse(course.id, { title: t });
          app.toast("코스 제목을 바꿨어요", { label: "되돌리기", onClick: () => app.updateMyCourse(course.id, { title: before }) });
        }}
      />
      <DeleteCourseModal
        courseId={deleteOpen ? course.id : null}
        onClose={() => setDeleteOpen(false)}
        onDeleted={() => router.replace("/my-courses")}
      />

      <CourseMap
        points={stops.map((s, i) => {
          const p = placeOf(s);
          return { emoji: p.emoji, name: p.name, x: p.x, y: p.y, url: p.url, sub: `${formatMin(times[i])} — ${formatMin(times[i] + s.duration)} · ${categoryLabel(p.category)}` };
        })}
        onPinClick={scrollToStop}
      />

      {/* 머리말: 요약 한 줄 + 코스 정보 한 줄 (문제가 있을 때만 경고를 크게) */}
      <section className="px-5 pt-5">
        {course.source !== "ai" && <p className="mb-1.5 text-[11px] text-stone">목업 데이터로 만든 예시 코스예요</p>}
        {course.summary && (
          <p className="text-[16px] leading-relaxed font-semibold tracking-[-0.02em] text-foreground">{course.summary}</p>
        )}
        <p className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] text-stone">
          {profile && (
            <span className="mr-0.5 rounded-full bg-primary-soft px-2.5 py-0.5 text-[12px] font-semibold text-primary">
              {profile.emoji} {profile.name}
            </span>
          )}
          <span>{course.region}</span>
          <span aria-hidden>·</span>
          <span>
            {course.day} <span className="font-num">{formatMin(course.startMin)}–{formatMin(endMin)}</span>
          </span>
          <span className="text-gray-400">({formatDuration(endMin - course.startMin)})</span>
          {hasCost && (
            <>
              <span aria-hidden>·</span>
              <span>
                1인 <b className="font-num font-semibold text-foreground">{totalCost.toLocaleString()}원</b>
              </span>
            </>
          )}
        </p>
        {course.shared && (
          <button
            onClick={() => {
              setCollabOpen(true);
              collab.load(true).then(() => app.refreshMe());
            }}
            className="mt-3 flex min-h-11 w-full items-center gap-2 rounded-2xl border border-line bg-surface px-3.5 py-2.5 text-left text-[13px] active:bg-sand"
          >
            <Users size={16} className="shrink-0 text-primary" />
            <span className="min-w-0 flex-1">
              <b className="font-semibold">
                {isOwner ? `${course.shared.members}명과 함께 보는 코스` : `${course.shared.ownerNickname ?? "친구"}님의 코스를 함께 편집 중`}
              </b>
              <span className="block text-[11.5px] text-stone">
                {collab.state?.linkRole === "edit" || !isOwner ? "고치면 모두에게 바로 보여요" : "링크를 받은 사람은 보기·투표만"}
                {showVotes ? " · 장소마다 동의·반대" : ""}
              </span>
            </span>
            {collab.unread > 0 && (
              <span className="font-num shrink-0 rounded-full bg-alert px-2 py-0.5 text-[11px] font-bold text-white">새 활동 {collab.unread}</span>
            )}
            <ChevronRight size={16} className="shrink-0 text-line-strong" />
          </button>
        )}
        {course.notices && course.notices.length > 0 && <Notices notices={course.notices} />}
        {/* 영업시간이 안 맞는 장소: 누르면 첫 번째 장소 카드로 */}
        {warnIdx.length > 0 && (
          <button
            onClick={() => scrollToStop(warnIdx[0])}
            className="mt-3 flex min-h-11 w-full items-center gap-2 rounded-2xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-left text-[13px] font-semibold text-red-600 active:bg-red-100"
          >
            <TriangleAlert size={16} className="shrink-0" />
            <span className="flex-1">
              {warnIdx.length}곳은 {course.day}요일 이 시간에 영업하지 않아요
              <span className="block text-[11.5px] font-normal text-red-500">
                {warnIdx.map((i) => `${i + 1}. ${placeOf(stops[i]).name}`).join(" · ")}
              </span>
            </span>
            <span className="shrink-0 text-xs underline underline-offset-2">확인하기</span>
          </button>
        )}
      </section>

      {/* 인증을 마친 코스는 그림 지도를 위에, 인증 전 안내는 일정 아래에 */}
      {course.verified && routeArt}

      {/* 일정 머리: 일정을 고치는 버튼은 일정 바로 위에 (코스 제목은 맨 위 제목을 눌러 바꿔요) */}
      <div className="mt-7 flex items-center gap-2 px-5">
        <h2 className="text-[16px] font-bold tracking-[-0.03em]">
          일정 <span className="font-num text-[13px] font-medium text-stone">{stops.length}곳</span>
        </h2>
        {editing ? (
          <span className="ml-auto flex h-10 items-center gap-1 text-[12.5px] font-semibold text-primary">
            <ArrowUpDown size={14} /> 일정 편집 중
          </span>
        ) : (
          <button
            onClick={startEditing}
            className="ml-auto flex h-10 items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 text-[13px] font-semibold active:bg-sand"
          >
            <ArrowUpDown size={14} /> 일정 편집
          </button>
        )}
      </div>

      {/* 편집 모드 첫 안내 (한 번만) */}
      {editing && tipOpen && (
        <div className="mx-4 mt-3 flex gap-2.5 rounded-2xl border border-primary/25 bg-primary-soft/50 px-4 py-3">
          <Sparkles size={16} className="mt-0.5 shrink-0 text-primary" />
          <ul className="flex flex-1 flex-col gap-1 text-[12.5px] leading-relaxed text-gray-700">
            <li>
              카드를 <b className="font-semibold">길게 눌러 끌면</b> 순서가 바뀌어요
            </li>
            <li>
              카드의 <b className="font-semibold">⋯</b>로 시간 조절·바꾸기·고정·빼기를 해요
            </li>
            <li>
              장소 사이 <b className="font-semibold">+</b>로 여유 시간이나 다른 장소를 넣어요
            </li>
          </ul>
          <button onClick={closeTip} className="h-9 shrink-0 self-start rounded-full bg-surface px-3 text-xs font-bold text-primary">
            알겠어요
          </button>
        </div>
      )}

      {/* 편집 중: 고정한 곳만 남기고 AI로 다시 짜기 */}
      {editing && (
        <div className="mx-4 mt-4 flex items-center gap-2 rounded-2xl border border-dashed border-line-strong px-3.5 py-2.5">
          <Lock size={15} className="shrink-0 text-stone" />
          <p className="min-w-0 flex-1 text-[12px] leading-snug text-stone">
            {lockedCount
              ? `고정한 ${lockedCount}곳은 남기고 나머지를 AI가 다시 짜요`
              : `카드의 [고정]으로 남길 곳을 정하고(최대 ${MAX_LOCKED}곳) 나머지를 AI로 다시 짤 수 있어요`}
          </p>
          <button
            onClick={() => setRegen("confirm")}
            className="flex h-10 shrink-0 items-center gap-1 rounded-full bg-foreground px-3.5 text-[13px] font-bold text-white active:opacity-90"
          >
            <Sparkles size={13} /> 다시 짜기
          </button>
        </div>
      )}

      {/* 처음 한 번: 카드를 누르면 자세히 볼 수 있다는 안내 */}
      {!editing && cardTip && (
        <div className="mx-4 mt-3 flex items-center gap-2 rounded-2xl bg-sand py-1.5 pr-1.5 pl-3.5 text-[12.5px] leading-snug text-gray-700">
          <Info size={15} className="shrink-0 text-primary" />
          <span className="flex-1">카드를 누르면 사진·길찾기·영업시간·메모를 볼 수 있어요</span>
          <button onClick={closeCardTip} className="h-9 shrink-0 rounded-full bg-surface px-3 text-xs font-bold text-primary">
            알겠어요
          </button>
        </div>
      )}

      <ol ref={listRef} className="relative mt-3 flex flex-col pr-4 pl-3">
        {/* 여행 일정표의 세로 점선 */}
        <span aria-hidden className="pointer-events-none absolute top-6 bottom-10 left-[29px] border-l border-dashed border-[#DDD7CD]" />
        {stops.map((s, i) => {
          const p = placeOf(s);
          const status = hours[i];
          return (
            <li key={s.key} ref={(el) => { itemRefs.current[i] = el; }}>
              {i > 0 && (
                <>
                  {legs[i - 1] ? (
                    <MoveBadge leg={legs[i - 1]!} from={placeOf(stops[i - 1])} to={p} onChangeMode={editing ? () => setLegIdx(i - 1) : undefined} />
                  ) : (
                    <div className="flex items-center gap-2 py-2 pl-[46px]">
                      <span className="flex items-center gap-1.5 rounded-full bg-sand px-3 py-1.5 text-[11px] text-stone">
                        <Footprints size={12} /> 이동 약 {TRAVEL_MIN}분
                      </span>
                      {editing && hasXY(placeOf(stops[i - 1])) && hasXY(p) && (
                        <button onClick={() => setLegIdx(i - 1)} className="h-9 rounded-full border border-line px-3 text-[12px] font-semibold text-stone">
                          수단 고르기
                        </button>
                      )}
                      {hasXY(placeOf(stops[i - 1])) && hasXY(p) && <RouteLink from={placeOf(stops[i - 1])} to={p} by="traffic" />}
                    </div>
                  )}
                  <GapRow gap={gapOf(stops, i)} editing={editing} onChange={(g) => setGap(i, g)} />
                  {editing && (
                    <InsertRow
                      canGap={!gapOf(stops, i)}
                      canPlace={canAdd}
                      onGap={() => setGap(i, GAP_STEP)}
                      onPlace={() => setAddAt(i)}
                    />
                  )}
                </>
              )}
              <div className="relative pl-[46px]">
                {/* 일정표 순서 번호 (점선 위 동그라미) */}
                <span
                  aria-hidden
                  className={cn(
                    "font-ordinal absolute top-4 left-[3px] z-[1] flex h-7 w-7 items-center justify-center rounded-full border text-[13px]",
                    dragIdx === i ? "border-primary bg-primary text-white" : "border-line-strong bg-background text-foreground",
                  )}
                >
                  {String(i + 1).padStart(2, "0")}
                </span>
                <div
                  {...(editing ? bind(i) : {})}
                  className={cn(
                    "relative overflow-hidden rounded-2xl border bg-surface transition-[box-shadow,border-color,transform] duration-150",
                    editing && "select-none [-webkit-touch-callout:none]",
                    dragIdx === i
                      ? "border-primary shadow-xl"
                      : pressIdx === i
                        ? "scale-[0.98] border-primary/40 shadow-md"
                        : flashIdx === i
                          ? "border-primary ring-4 ring-primary-soft"
                          : "border-line",
                  )}
                >
                  <div className={cn("flex gap-3 p-3.5", editing && "pl-2")}>
                    {editing && (
                      <span
                        data-drag-handle
                        aria-hidden
                        className="-my-3.5 flex w-6 shrink-0 cursor-grab touch-none items-center justify-center text-line-strong active:cursor-grabbing"
                      >
                        <GripVertical size={18} />
                      </span>
                    )}
                    {/* 카드 본문: 누르면 장소 상세 (편집 모드에서는 길게 눌러 순서 바꾸기도) */}
                    <button
                      type="button"
                      data-longpress
                      onClick={() => {
                        if (shouldIgnoreClick()) return;
                        setDetailIdx(i);
                        if (cardTip) closeCardTip();
                      }}
                      aria-label={`${i + 1}번 ${p.name}, ${formatMin(times[i])}부터 ${formatMin(times[i] + s.duration)}까지. 사진과 자세한 정보 보기`}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    >
                      <MockPhoto place={p} className="h-[72px] w-[72px] shrink-0 rounded-xl" emojiSize="text-3xl">
                        {!editing && (
                          <span aria-hidden className="absolute right-1 bottom-1 flex h-5 w-5 items-center justify-center rounded-full bg-[#1e1d1b]/45 text-white">
                            <Info size={12} />
                          </span>
                        )}
                      </MockPhoto>
                      <span className="block min-w-0 flex-1">
                        <span className="flex min-w-0 items-center gap-1 text-[12px]">
                          <span className="font-num shrink-0 font-semibold text-primary">
                            {formatMin(times[i])}–{formatMin(times[i] + s.duration)}
                          </span>
                          <span className="truncate text-stone">· {categoryLabel(p.category)}</span>
                        </span>
                        <span className="mt-0.5 block truncate text-[15px] font-bold tracking-[-0.02em]">
                          {s.locked ? "🔒 " : s.fixed ? "📍 " : ""}
                          {p.name}
                        </span>
                        {/* 이 장소를 넣은 이유 (AI, 취향 기준) — 한 줄만, 전체는 상세에서 */}
                        {reasonOf(p) && (
                          <span className="mt-0.5 block truncate text-[12px] text-gray-600">
                            {reasonOf(p)}
                          </span>
                        )}
                        {/* 머무는 시간 · 내 예상 비용 · 메모 (있을 때만) */}
                        <span className="mt-1 flex min-w-0 items-center gap-2 text-[11.5px] text-stone">
                          <span className="flex shrink-0 items-center gap-0.5">
                            <Clock size={11} /> {formatDuration(s.duration)}
                          </span>
                          {typeof s.cost === "number" && <span className="font-num shrink-0">{s.cost.toLocaleString()}원</span>}
                          {s.note && (
                            <span className="flex min-w-0 items-center gap-0.5">
                              <NotebookPen size={11} className="shrink-0" />
                              <span className="truncate">{s.note}</span>
                            </span>
                          )}
                        </span>
                      </span>
                      {!editing && <ChevronRight size={18} className="shrink-0 text-line-strong" aria-hidden />}
                    </button>
                    {editing && (
                      <button
                        onClick={() => setStopMenuIdx(i)}
                        aria-label={`${p.name} 시간 조절·바꾸기·고정·빼기`}
                        className="-mr-1.5 flex h-11 w-11 shrink-0 items-center justify-center self-center rounded-full text-stone active:bg-sand"
                      >
                        <MoreVertical size={20} />
                      </button>
                    )}
                  </div>
                  {/* 영업시간이 안 맞으면 카드 아래에 눈에 띄게 + 바로 바꾸기 */}
                  {isWarn(status) && (
                    <HoursWarning
                      place={p}
                      day={course.day}
                      status={status}
                      onSwap={s.fixed ? undefined : () => setSwapIdx(i)}
                    />
                  )}
                  {/* 바로 보이는 바꾸기: 카드마다 아래에 (필수 장소 제외) */}
                  {!s.fixed && !isWarn(status) && (
                    <button
                      type="button"
                      onClick={() => setSwapIdx(i)}
                      className="flex h-11 w-full items-center justify-between border-t border-dashed border-line-strong px-3.5 text-[13px] font-semibold text-primary active:bg-primary-soft"
                    >
                      <span className="flex items-center gap-1.5">
                        <RefreshCw size={14} /> 다른 곳과 비교해서 바꾸기
                      </span>
                      <span className="flex items-center gap-1 text-[11.5px] font-medium text-stone">
                        {s.altsPending ? (
                          <>
                            <Loader2 size={11} className="animate-spin" /> 후보 찾는 중
                          </>
                        ) : s.options.length > 1 ? (
                          `후보 ${s.options.length - 1}곳`
                        ) : (
                          "후보 찾기"
                        )}
                        <ChevronRight size={14} />
                      </span>
                    </button>
                  )}
                  {/* 함께 보는 코스: 장소마다 동의·반대 */}
                  {showVotes && !editing && (
                    <VoteRow
                      className="border-t border-dashed border-line-strong px-3.5 py-2"
                      vote={collab.state?.votes[s.key]}
                      busy={collab.voteBusy === s.key}
                      onVote={(v) => collab.vote(s.key, v)}
                    />
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ol>

      {/* 편집 중: 맨 끝에 장소 더 넣기 */}
      {editing && (
        <div className="mt-3 pr-4 pl-[58px]">
          <button
            onClick={() => setAddAt(stops.length)}
            disabled={!canAdd}
            className="flex h-12 w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-line-strong text-[14px] font-semibold text-stone active:bg-sand disabled:opacity-40"
          >
            <MapPinPlus size={16} /> {canAdd ? "마지막에 장소 더 넣기" : `장소는 ${MAX_STOPS}곳까지 넣을 수 있어요`}
          </button>
        </div>
      )}

      {/* 다녀와서 인증하면 그림 지도 (인증 전에는 안내만) */}
      {!course.verified && routeArt}

      <div className="fixed bottom-0 left-1/2 z-30 w-full max-w-[430px] -translate-x-1/2 border-t border-line bg-background/92 px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] backdrop-blur">
        {editing ? (
          <button
            onClick={() => setEditing(false)}
            className="flex h-14 w-full items-center justify-center gap-1.5 rounded-2xl bg-foreground text-[16px] font-bold text-white active:opacity-90"
          >
            <Check size={18} strokeWidth={2.6} /> 편집 완료
          </button>
        ) : (
          <>
            {course.published && (
              <Link href={`/community/${course.id}`} className="mb-2 block text-center text-xs font-semibold text-primary">
                {course.verified ? "🏅 인증 코스" : "게시 중인 코스"} · 커뮤니티에서 보기
              </Link>
            )}
            <div className="flex gap-2">
              {/* 카카오톡 공유 (받은 사람은 로그인 없이 코스와 지도를 볼 수 있어요) */}
              <button
                onClick={shareToKakao}
                disabled={sharing}
                aria-label="카카오톡으로 공유하기"
                className="flex h-14 shrink-0 flex-col items-center justify-center rounded-2xl bg-[#FEE500] px-4 text-[11px] font-bold text-[#191919] disabled:opacity-60"
              >
                {sharing ? <Loader2 size={19} className="animate-spin" /> : <MessageCircle size={19} fill="currentColor" />}
                공유
              </button>
              {isOwner ? (
                <Link
                  href={`/my-courses/${course.id}/publish`}
                  className="flex h-14 flex-1 items-center justify-center rounded-2xl bg-primary text-[16px] font-bold tracking-[-0.02em] text-white active:bg-primary-strong"
                >
                  {course.published ? "인증·게시 관리" : "다녀와서 인증하고 게시하기"}
                </Link>
              ) : (
                <button
                  onClick={() => {
                    setCollabOpen(true);
                    collab.load(true).then(() => app.refreshMe());
                  }}
                  className="flex h-14 flex-1 items-center justify-center gap-1.5 rounded-2xl bg-primary text-[16px] font-bold tracking-[-0.02em] text-white active:bg-primary-strong"
                >
                  <Users size={18} /> 함께 보는 사람 · 활동
                </button>
              )}
            </div>
          </>
        )}
      </div>

      {/* 더 보기 메뉴 */}
      <BottomSheet open={menuOpen} onClose={() => setMenuOpen(false)}>
        <ul className="px-3 pb-4">
          <MenuItem icon={Pencil} label="코스 제목 바꾸기" onClick={() => { setMenuOpen(false); setTitleOpen(true); }} />
          <MenuItem icon={CalendarDays} label={`요일 바꾸기 (지금 ${course.day}요일)`} onClick={() => { setMenuOpen(false); setDayOpen(true); }} />
          {isOwner && <MenuItem icon={Sparkles} label={lockedCount ? `고정한 ${lockedCount}곳만 남기고 AI로 다시 짜기` : "AI로 코스 다시 짜기"} onClick={() => { setMenuOpen(false); setRegen("confirm"); }} />}
          <MenuItem icon={Copy} label={duplicating ? "복제하는 중…" : "코스 복제하기"} onClick={duplicate} />
          <MenuItem icon={Users} label="함께 보기 · 편집 허용 설정" onClick={() => { setMenuOpen(false); setCollabOpen(true); collab.load(true).then(() => app.refreshMe()); }} />
          <MenuItem icon={MessageCircle} label="카카오톡으로 공유하기" onClick={() => { setMenuOpen(false); shareToKakao(); }} />
          <MenuItem icon={Link2} label="링크 복사하기" onClick={copyLink} />
          {canNativeShare && <MenuItem icon={Share2} label="다른 앱으로 공유하기" onClick={nativeShare} />}
          <li className="mx-3 my-1.5 border-t border-line" aria-hidden />
          <MenuItem icon={Trash2} label={isOwner ? "코스 삭제" : "함께 보기에서 나가기"} danger onClick={() => { setMenuOpen(false); setDeleteOpen(true); }} />
        </ul>
      </BottomSheet>

      <CollabSheet
        open={collabOpen}
        onClose={() => setCollabOpen(false)}
        state={collab.state}
        onChange={collab.change}
        onCopyLink={copyLink}
        onKakao={() => {
          setCollabOpen(false);
          shareToKakao();
        }}
        onLeave={
          isOwner
            ? undefined
            : () => {
                setCollabOpen(false);
                setDeleteOpen(true);
              }
        }
      />

      {/* 장소 상세: 사진 → 이름·시간 → 길찾기·카카오맵·바꾸기 → AI 요약 → 영업시간·주소 → 내 계획 */}
      <BottomSheet open={!!detailPlace} onClose={() => setDetailIdx(null)}>
        {detailPlace && detailStop && detailIdx !== null && (
          <div className="px-5 pb-5">
            <MockPhoto place={detailPlace} className="aspect-[16/9] rounded-2xl" emojiSize="text-6xl" credit />
            <p className="mt-4 text-xs font-semibold text-primary">
              <span className="font-num">
                {formatMin(times[detailIdx])}–{formatMin(times[detailIdx] + detailStop.duration)}
              </span>{" "}
              · {categoryLabel(detailPlace.category)}
            </p>
            <h3 className="mt-0.5 text-xl font-bold tracking-[-0.03em]">{detailPlace.name}</h3>
            {detailPlace.real && (
              <p className="mt-1 flex items-start gap-1 text-[12px] leading-snug text-stone">
                <Clock size={12} className="mt-px shrink-0" />
                {stayText(detailPlace, detailStop.duration, times[detailIdx])}
              </p>
            )}
            {/* 바로 쓰는 버튼 */}
            <div className="mt-4 grid grid-cols-3 gap-2">
              {hasXY(detailPlace) ? (
                <a
                  href={
                    detailIdx > 0 && hasXY(placeOf(stops[detailIdx - 1]))
                      ? kakaoRouteUrl(placeOf(stops[detailIdx - 1]), detailPlace, ROUTE_BY[legs[detailIdx - 1]?.mode ?? "transit"])
                      : `https://map.kakao.com/link/to/${encodeURIComponent(detailPlace.name.replace(/,/g, " "))},${detailPlace.y},${detailPlace.x}`
                  }
                  target="_blank"
                  rel="noreferrer"
                  className="flex h-14 flex-col items-center justify-center gap-0.5 rounded-2xl bg-primary text-[12px] font-bold text-white active:bg-primary-strong"
                >
                  <Navigation size={17} /> 길찾기
                </a>
              ) : (
                <span className="flex h-14 flex-col items-center justify-center gap-0.5 rounded-2xl bg-sand text-[12px] text-stone">
                  <Navigation size={17} /> 길찾기
                </span>
              )}
              <a
                href={detailPlace.url ?? `https://map.kakao.com/?q=${encodeURIComponent(detailPlace.name)}`}
                target="_blank"
                rel="noreferrer"
                className="flex h-14 flex-col items-center justify-center gap-0.5 rounded-2xl border border-line bg-surface text-[12px] font-semibold active:bg-sand"
              >
                <MapPin size={17} /> 카카오맵
              </a>
              {!detailStop.fixed ? (
                <button
                  onClick={() => {
                    setDetailIdx(null);
                    setSwapIdx(detailIdx);
                  }}
                  className="flex h-14 flex-col items-center justify-center gap-0.5 rounded-2xl border border-line bg-surface text-[12px] font-semibold active:bg-sand"
                >
                  <RefreshCw size={17} /> 바꾸기
                </button>
              ) : (
                <a
                  href={detailPlace.naverUrl ?? `https://map.naver.com/p/search/${encodeURIComponent(detailPlace.name)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex h-14 flex-col items-center justify-center gap-0.5 rounded-2xl border border-line bg-surface text-[12px] font-semibold active:bg-sand"
                >
                  <ExternalLink size={17} /> 네이버 지도
                </a>
              )}
            </div>
            <div className="mt-4 rounded-2xl border border-line bg-paper p-4">
              {/* 예비안에서 바꿔 넣은 곳은 기본 문구 대신 한 줄 소개 */}
              {detailPlace.blurb && /동선에 잘 맞는 곳이에요$/.test(detailPlace.summary[1]) ? (
                <p className="text-sm text-gray-700">{detailPlace.blurb}</p>
              ) : (
              <ol className="flex flex-col gap-1.5 text-sm text-gray-700">
                {detailPlace.summary.map((line, k) => (
                  <li key={k} className="flex gap-2">
                    {detailPlace.real ? (
                      <span className="w-14 shrink-0 font-bold text-primary">{SUMMARY_LABELS[k]}</span>
                    ) : (
                      <span className="font-bold text-primary">{k + 1}</span>
                    )}
                    <span>{line}</span>
                  </li>
                ))}
              </ol>
              )}
            </div>
            {detailPlace.real && (
              <div className="mt-3 flex flex-col gap-1 text-xs text-gray-500">
                <HoursLine
                  place={detailPlace}
                  day={course.day}
                  start={times[detailIdx]}
                  end={times[detailIdx] + detailStop.duration}
                  showUnknown
                />
                {detailPlace.openingHours && detailPlace.openingHours.weekdayText.length > 0 && (
                  <details className="text-gray-500">
                    <summary className="cursor-pointer py-1">요일별 영업시간 보기</summary>
                    <ul className="mt-1 ml-4 flex flex-col gap-0.5">
                      {detailPlace.openingHours.weekdayText.map((w) => (
                        <li key={w}>{w}</li>
                      ))}
                    </ul>
                  </details>
                )}
                {detailPlace.address && (
                  <p className="flex items-center gap-1">
                    <MapPin size={13} /> {detailPlace.address}
                  </p>
                )}
                {detailPlace.phone && (
                  <a href={`tel:${detailPlace.phone}`} className="flex min-h-9 items-center gap-1">
                    <Phone size={13} /> {detailPlace.phone}
                  </a>
                )}
              </div>
            )}
            {/* 내 계획: 메모·예상 비용 (적어 둔 게 있으면 펼쳐 두고, 없으면 접어 둬요) */}
            <details
              className="group mt-4 rounded-2xl border border-line"
              open={!!detailStop.note || typeof detailStop.cost === "number" || undefined}
            >
              <summary className="flex min-h-12 cursor-pointer list-none items-center gap-1 px-4 text-sm font-bold [&::-webkit-details-marker]:hidden">
                <NotebookPen size={15} className="text-stone" /> 내 계획
                <span className="ml-1 text-[12px] font-normal text-stone">메모 · 예상 비용</span>
                <ChevronDown size={16} className="ml-auto text-stone transition-transform group-open:rotate-180" />
              </summary>
              <div className="px-4 pb-4">
                <textarea
                  value={detailStop.note ?? ""}
                  maxLength={200}
                  rows={2}
                  onChange={(e) => patchStop(detailIdx, { note: e.target.value || undefined })}
                  placeholder="예: 6시 예약 · 시그니처 라떼 주문하기"
                  aria-label="이 장소 메모"
                  className="w-full resize-none rounded-xl border border-line bg-surface px-3 py-2.5 text-[14px] outline-none focus:ring-2 focus:ring-primary"
                />
                <label className="mt-2 flex items-center gap-2 text-[13px] text-stone">
                  예상 비용 (1인)
                  <span className="relative ml-auto w-36">
                    <input
                      inputMode="numeric"
                      value={typeof detailStop.cost === "number" ? detailStop.cost.toLocaleString() : ""}
                      onChange={(e) => {
                        const digits = e.target.value.replace(/[^0-9]/g, "").slice(0, 8);
                        patchStop(detailIdx, { cost: digits ? Number(digits) : undefined });
                      }}
                      placeholder="0"
                      aria-label="예상 비용 (1인, 원)"
                      className="font-num h-11 w-full rounded-xl border border-line bg-surface pr-8 pl-3 text-right text-[15px] text-foreground outline-none focus:ring-2 focus:ring-primary"
                    />
                    <span className="absolute top-1/2 right-3 -translate-y-1/2 text-[13px]">원</span>
                  </span>
                </label>
              </div>
            </details>
            {!detailStop.fixed && (
              <a
                href={detailPlace.naverUrl ?? `https://map.naver.com/p/search/${encodeURIComponent(detailPlace.name)}`}
                target="_blank"
                rel="noreferrer"
                className="mt-2 flex min-h-11 items-center justify-center gap-1 text-[12.5px] text-stone underline underline-offset-2"
              >
                네이버 지도에서도 보기 <ExternalLink size={12} />
              </a>
            )}
          </div>
        )}
      </BottomSheet>

      {/* 편집 모드 카드 [⋯]: 시간 조절 · 고정 · 바꾸기 · 빼기 */}
      <BottomSheet
        open={editing && stopMenuIdx !== null && !!stops[stopMenuIdx]}
        onClose={() => setStopMenuIdx(null)}
        title={stopMenuIdx !== null && stops[stopMenuIdx] ? `${stopMenuIdx + 1}. ${placeOf(stops[stopMenuIdx]).name}` : undefined}
      >
        {stopMenuIdx !== null && stops[stopMenuIdx] && (() => {
          const i = stopMenuIdx;
          const s = stops[i];
          const p = placeOf(s);
          return (
            <div className="px-5 pb-5">
              <p className="text-[13px] font-semibold">
                머무는 시간{" "}
                <span className="font-num text-primary">
                  {formatMin(times[i])}–{formatMin(times[i] + s.duration)}
                </span>
                <span className="ml-1 font-normal text-stone">({formatDuration(s.duration)})</span>
              </p>
              {/* 도착·떠나는 시각을 드래그 (앞에 생긴 틈은 여유 시간) */}
              <div data-no-sheet-drag className="mt-1 rounded-2xl border border-line px-4 pt-7 pb-2">
                <StopTimeSlider
                  start={times[i]}
                  end={times[i] + s.duration}
                  free={i > 0 ? times[i] - gapOf(stops, i) : undefined}
                  {...sliderRange(i, times, stops)}
                  onChange={(a, b) => setStopTime(i, a, b)}
                  onStart={() => {
                    sliderBefore.current = snapshot();
                  }}
                  onCommit={() => {
                    const before = sliderBefore.current;
                    sliderBefore.current = null;
                    if (before && (before.stops !== stopsRef.current || before.startMin !== course.startMin)) undoToast("시간을 바꿨어요", before);
                  }}
                />
              </div>
              <div className="mt-4 grid grid-cols-3 gap-2">
                <button
                  onClick={() => toggleLock(i)}
                  aria-pressed={!!s.locked}
                  className={cn(
                    "flex h-14 flex-col items-center justify-center gap-0.5 rounded-2xl border text-[12px] font-semibold",
                    s.locked ? "border-foreground bg-foreground text-white" : "border-line bg-surface active:bg-sand",
                  )}
                >
                  {s.locked ? <Lock size={17} /> : <LockOpen size={17} />} {s.locked ? "고정됨" : "고정"}
                </button>
                <button
                  onClick={() => {
                    setStopMenuIdx(null);
                    setSwapIdx(i);
                  }}
                  disabled={s.fixed}
                  className="flex h-14 flex-col items-center justify-center gap-0.5 rounded-2xl bg-primary-soft text-[12px] font-bold text-primary disabled:opacity-40"
                >
                  <RefreshCw size={17} /> {s.fixed ? "필수 장소" : "바꾸기"}
                </button>
                <button
                  onClick={() => {
                    setStopMenuIdx(null);
                    removeStop(i);
                  }}
                  disabled={stops.length <= 1}
                  aria-label={`${p.name} 코스에서 빼기`}
                  className="flex h-14 flex-col items-center justify-center gap-0.5 rounded-2xl border border-line bg-surface text-[12px] font-semibold text-stone active:bg-sand disabled:opacity-40"
                >
                  <Trash2 size={17} /> 빼기
                </button>
              </div>
              <p className="mt-3 text-[11.5px] leading-snug text-stone">
                고정한 곳은 [AI로 다시 짜기]를 해도 남아요 (최대 {MAX_LOCKED}곳). 순서는 카드를 길게 눌러 끌면 바뀌어요.
              </p>
            </div>
          );
        })()}
      </BottomSheet>

      {/* 예비안 B·C·D·E: 그 시간에 여는 곳을 위로, 동선이 어떻게 바뀌는지 함께 */}
      <BottomSheet open={!!swapStop} onClose={() => setSwapIdx(null)} title="🏆 장소 바꾸기 월드컵">
        {swapStop && swapIdx !== null && (
          <SwapList
            stops={stops}
            at={swapIdx}
            start={times[swapIdx]}
            day={course.day}
            altStatus={altStatus}
            onRetry={() => refreshAlternatives(swapIdx)}
            onPick={(k, lost) => finishCup(swapIdx, k, lost)}
            onPickPlace={(place) => swapToPlace(swapIdx, place)}
            onMore={() => refreshAlternatives(swapIdx)}
            profileId={course.profileId}
          />
        )}
      </BottomSheet>

      <LegModeSheet stops={stops} at={legIdx} onClose={() => setLegIdx(null)} onPick={(m) => legIdx !== null && setLegMode(legIdx, m)} />
      <DaySheet open={dayOpen} course={course} times={times} onClose={() => setDayOpen(false)} onPick={changeDay} />

      {/* AI로 다시 짜기 */}
      <Modal open={regen !== null} onClose={regen === "running" ? undefined : () => setRegen(null)}>
        {regen === "running" ? (
          <div className="flex flex-col items-center py-4 text-center">
            <Loader2 size={28} className="animate-spin text-primary" />
            <p className="mt-3 text-lg font-bold">AI가 코스를 다시 짜고 있어요</p>
            <p className="mt-1 text-sm text-gray-500">보통 10~30초 걸려요. 끝나면 [되돌리기]로 예전 코스로 돌아갈 수도 있어요</p>
          </div>
        ) : (
          <>
            <p className="text-center text-lg font-bold">AI로 코스를 다시 짤까요?</p>
            <p className="mt-2 text-center text-sm leading-relaxed text-gray-500">
              {lockedCount
                ? `고정한 ${lockedCount}곳(${stops.filter((s) => s.locked).map((s) => placeOf(s).name).join(", ")})은 남기고 나머지를 새로 골라요.`
                : "고정한 곳이 없어서 모든 장소를 새로 골라요. 남기고 싶은 곳은 편집에서 [고정]해 주세요."}
              {" "}같은 지역·요일·시간대로 짜요.
            </p>
            <div className="mt-5 flex gap-2">
              <button onClick={() => setRegen(null)} className="h-12 flex-1 rounded-2xl bg-sand font-semibold text-gray-600">
                취소
              </button>
              <button onClick={regenerate} className="h-12 flex-1 rounded-2xl bg-primary font-bold text-white active:bg-primary-strong">
                다시 짜기
              </button>
            </div>
          </>
        )}
      </Modal>

      {/* 다른 장소 넣기: 카테고리 → 근처 장소 */}
      <AddPlaceSheet
        at={addAt}
        course={course}
        times={times}
        onClose={() => setAddAt(null)}
        onPick={(picked, others, stay) => addAt !== null && insertPlace(addAt, picked, others, stay)}
      />
    </div>
  );
}

/** 슬라이더 양 끝: 30분·1시간 단위로 잡아서 손을 뗀 뒤 눈금이 덜 흔들려요 */
function sliderRange(i: number, times: number[], stops: EditorStop[]) {
  const end = times[i] + stops[i].duration;
  const min = i > 0 ? times[i] - gapOf(stops, i) : Math.max(0, Math.floor((times[0] - 180) / 30) * 30);
  const max = Math.min(24 * 60, Math.ceil(Math.max(min + 360, end + 90) / 60) * 60);
  return { min, max };
}

/** 카드에 보일 한 줄: AI가 고른 이유 → 예비안 한 줄 소개 (예전 기본 문구는 빼요) */
function reasonOf(p: Place) {
  const generic = /대신 갈 수 있는 근처|동선에 잘 맞는 곳이에요$|매장이에요$/;
  return [p.reason, p.blurb, p.real ? p.summary[1] : undefined].find((t) => t && !generic.test(t));
}

function MenuItem({ icon: Icon, label, onClick, danger }: { icon: LucideIcon; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <li>
      <button
        onClick={onClick}
        className={cn("flex h-13 w-full items-center gap-3 rounded-2xl px-3 py-3.5 text-left text-[15px] font-semibold active:bg-sand", danger && "text-red-600")}
      >
        <Icon size={19} className={danger ? "text-red-500" : "text-stone"} />
        {label}
      </button>
    </li>
  );
}

/** 저장 상태: 저장 중… → ✓ 저장됨 (잠깐 보였다가 사라져요) */
function SaveBadge({ status }: { status?: "saving" | "saved" | "error" }) {
  const [showSaved, setShowSaved] = useState(false);
  useEffect(() => {
    if (status !== "saved") return;
    setShowSaved(true);
    const t = setTimeout(() => setShowSaved(false), 2000);
    return () => clearTimeout(t);
  }, [status]);
  if (status === "saving")
    return (
      <span role="status" className="flex items-center gap-1 px-1 text-[11px] text-stone">
        <Loader2 size={12} className="animate-spin" /> 저장 중
      </span>
    );
  if (status === "error")
    return (
      <span role="status" className="px-1 text-[11px] font-semibold text-red-500">
        저장 실패
      </span>
    );
  if (status === "saved" && showSaved)
    return (
      <span role="status" className="flex items-center gap-0.5 px-1 text-[11px] text-sage-ink">
        <Check size={12} strokeWidth={2.6} /> 저장됨
      </span>
    );
  return null;
}

const MODE_ICON: Record<MoveMode, LucideIcon> = {
  walk: Footprints,
  transit: Bus,
  car: Car,
  taxi: CarTaxiFront,
  bike: Bike,
  kickboard: Scooter,
};
/** 이동 수단 → 카카오맵 길찾기 종류 */
const ROUTE_BY: Record<MoveMode, "traffic" | "car" | "walk" | "bicycle"> = {
  walk: "walk",
  transit: "traffic",
  car: "car",
  taxi: "car",
  bike: "bicycle",
  kickboard: "bicycle",
};

function RouteLink({ from, to, by }: { from: Place; to: Place; by: "traffic" | "car" | "walk" | "bicycle" }) {
  return (
    <a
      href={kakaoRouteUrl(from, to, by)}
      target="_blank"
      rel="noreferrer"
      aria-label={`${from.name}에서 ${to.name}까지 카카오맵 길찾기`}
      className="-my-2 ml-auto flex h-9 shrink-0 items-center gap-0.5 px-1 text-[12px] font-medium text-stone underline underline-offset-2"
    >
      길찾기 <ExternalLink size={11} />
    </a>
  );
}

/**
 * 장소 사이 이동 구간 배지.
 * 대중교통이면 실제 버스·지하철 노선과 정거장·시간까지, 도보·자전거·자가용·택시는 걸리는 시간만 보여 줘요.
 * 모든 구간에 그 수단에 맞는 카카오맵 길찾기 링크가 있어요.
 */
function MoveBadge({ leg, from, to, onChangeMode }: { leg: MoveLeg; from: Place; to: Place; onChangeMode?: () => void }) {
  const Icon = MODE_ICON[leg.mode];
  const isTransit = leg.mode === "transit";
  return (
    <div className="relative py-2.5 pl-[46px]">
      {/* 점선 위의 작은 이동 아이콘 */}
      <span
        aria-hidden
        className="absolute top-1/2 left-[7px] z-[1] flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full bg-background text-stone"
      >
        <Icon size={12} strokeWidth={2} />
      </span>
      <div className="min-w-0 rounded-2xl bg-sand px-3.5 py-2.5">
        <p className="flex items-center gap-1.5 text-[12px] font-semibold text-gray-700">
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-surface">
            <Icon size={11} className="text-primary" />
          </span>
          {moveModeLabel(leg.mode)} {leg.transit ? "" : "약 "}
          <span className="font-num">{leg.transit ? leg.transit.totalMinutes : leg.estimatedMoveMinutes}</span>분
          <span className="font-normal text-stone">· {formatDistance(leg.distanceMeters)}</span>
          {hasXY(from) && hasXY(to) && <RouteLink from={from} to={to} by={ROUTE_BY[leg.mode]} />}
        </p>
        {isTransit &&
          (leg.transit ? (
            <ol className="mt-1.5 flex flex-col gap-1">
              {leg.transit.steps.map((st, k) => (
                <TransitStepLine key={k} step={st} />
              ))}
              {leg.transit.fare ? <li className="text-[10px] text-gray-400">요금 약 {leg.transit.fare.toLocaleString()}원</li> : null}
            </ol>
          ) : (
            <p className="mt-0.5 text-[11px] text-gray-400">거리로 계산한 예상 시간이에요. 노선은 길찾기에서 확인해 주세요.</p>
          ))}
        {leg.recommend && !leg.chosen && <p className="mt-1 text-[11px] leading-snug font-medium text-primary">{leg.moveTip}</p>}
        {(onChangeMode || leg.chosen) && (
          <div className="mt-1.5 flex items-center gap-2">
            {leg.chosen && <span className="text-[11px] text-stone">직접 고른 수단이에요</span>}
            {onChangeMode && (
              <button
                onClick={onChangeMode}
                className="ml-auto h-9 rounded-full border border-line bg-surface px-3 text-[12px] font-semibold text-gray-700 active:scale-95"
              >
                이동 수단 바꾸기
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** 구간 이동 수단 고르기: 수단마다 예상 시간을 보여 주고, [자동 추천]으로 되돌릴 수 있어요 */
function LegModeSheet({
  stops,
  at,
  onClose,
  onPick,
}: {
  stops: EditorStop[];
  at: number | null;
  onClose: () => void;
  onPick: (mode: MoveMode | null) => void;
}) {
  const from = at !== null ? stops[at] && placeOf(stops[at]) : null;
  const to = at !== null && stops[at + 1] ? placeOf(stops[at + 1]) : null;
  const ctx = courseMoveContext(stops) ?? { modes: ["walk", "transit"] as MoveMode[], seoul: false, fragile: false, senior: false };
  const current = at !== null ? stops[at]?.moveMode : undefined;
  const chosen = current && to && current.toId === to.id ? current.mode : null;
  return (
    <BottomSheet open={at !== null && !!from && !!to} onClose={onClose} title="🚶 이동 수단 고르기">
      {from && to && (
        <div className="px-5 pb-5">
          <p className="-mt-1 mb-3 text-xs text-gray-500">
            &apos;{from.name}&apos; → &apos;{to.name}&apos; 구간을 어떻게 갈까요? 고르면 이동 시간과 뒤 일정이 바로 맞춰져요.
          </p>
          <ul className="flex flex-col gap-2">
            <li>
              <button
                onClick={() => onPick(null)}
                aria-pressed={!chosen}
                className={cn("flex h-13 w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left", !chosen ? "border-primary bg-primary-soft" : "border-line")}
              >
                <Sparkles size={18} className="text-primary" />
                <span className="flex-1 text-[14px] font-semibold">자동 추천</span>
                <span className="text-xs text-stone">거리·동행에 맞춰 골라요</span>
              </button>
            </li>
            {MOVE_MODES.map((m) => {
              const leg = planLegAs(from, to, ctx, m.id);
              const Icon = MODE_ICON[m.id];
              return (
                <li key={m.id}>
                  <button
                    onClick={() => onPick(m.id)}
                    aria-pressed={chosen === m.id}
                    className={cn(
                      "flex h-13 w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left",
                      chosen === m.id ? "border-primary bg-primary-soft" : "border-line",
                    )}
                  >
                    <Icon size={18} className="text-stone" />
                    <span className="flex-1 text-[14px] font-semibold">{m.label}</span>
                    {leg && <span className="font-num text-[13px] text-stone">약 {leg.estimatedMoveMinutes}분</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </BottomSheet>
  );
}

/** 요일 바꾸기: 요일마다 영업시간이 안 맞는 장소 수를 미리 보여 줘요 */
function DaySheet({
  open,
  course,
  times,
  onClose,
  onPick,
}: {
  open: boolean;
  course: MyCourse;
  times: number[];
  onClose: () => void;
  onPick: (day: string) => void;
}) {
  const warnsOn = (d: string) =>
    course.stops.filter((s, i) => {
      const p = placeOf(s);
      return p.real && isWarn(openStatus(p, d, times[i], times[i] + s.duration));
    }).length;
  // 영업시간 정보가 있는 장소가 하나도 없으면 '모두 영업'이라고 말할 수 없어요
  const known = course.stops.some((s) => !!placeOf(s).openingHours);
  return (
    <BottomSheet open={open} onClose={onClose} title="📅 요일 바꾸기">
      <div className="px-5 pb-5">
        <p className="-mt-1 mb-3 text-xs text-gray-500">요일을 바꾸면 그 요일 영업시간으로 다시 확인해요. 장소와 시간은 그대로예요.</p>
        <div className="grid grid-cols-4 gap-2">
          {DAYS.map((d) => {
            const n = warnsOn(d);
            const on = d === course.day;
            return (
              <button
                key={d}
                onClick={() => onPick(d)}
                aria-pressed={on}
                className={cn(
                  "flex h-16 flex-col items-center justify-center rounded-2xl border text-[15px] font-bold",
                  on ? "border-primary bg-primary text-white" : "border-line bg-surface",
                )}
              >
                {d}요일
                {known && (
                  <span className={cn("text-[10.5px] font-medium", on ? "text-white/85" : n ? "text-red-500" : "text-sage-ink")}>
                    {n ? `${n}곳 영업 안 함` : "영업시간 맞음"}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </BottomSheet>
  );
}

function TransitStepLine({ step }: { step: TransitStep }) {
  if (step.kind === "walk") {
    return (
      <li className="flex items-center gap-1 text-[11px] text-gray-400">
        <Footprints size={11} /> 도보 {step.minutes}분
      </li>
    );
  }
  const Icon = step.kind === "subway" ? TrainFront : Bus;
  return (
    <li className="flex items-start gap-1.5 text-[11px] leading-snug text-gray-700">
      <span
        className={cn(
          "flex shrink-0 items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-bold text-white",
          step.kind === "subway" ? "bg-primary" : "bg-sage-ink",
        )}
      >
        <Icon size={10} /> {step.line}
      </span>
      <span className="min-w-0">
        {step.from} → {step.to}
        <span className="text-gray-400">
          {" "}
          · {step.stops ? `${step.stops}정거장 · ` : ""}
          {step.minutes}분
        </span>
      </span>
    </li>
  );
}

/** 장소 사이 여유 시간: 있으면 보여 주고, 편집 중이면 줄이기·늘리기·없애기 */
function GapRow({ gap, editing, onChange }: { gap: number; editing: boolean; onChange: (g: number) => void }) {
  if (!gap) return null;
  const btn = "flex h-11 w-11 shrink-0 items-center justify-center active:scale-95";
  const dot = "flex h-8 w-8 items-center justify-center rounded-full border border-line bg-surface text-gray-600";
  return (
    <div className="pb-2.5 pl-[46px]">
      <div className={cn("flex min-w-0 items-center gap-1 rounded-2xl border border-dashed border-[#cfdcc9] bg-sage py-1 pl-3.5", editing ? "pr-1" : "py-2.5 pr-3.5")}>
        <span className="text-base">☕</span>
        <span className="ml-1 min-w-0 flex-1 text-xs">
          <b className="text-sage-ink">여유 시간 {formatDuration(gap)}</b>
          <span className="block text-[11px] text-stone">쉬어 가거나 자유롭게 둘러보는 시간이에요</span>
        </span>
        {editing && (
          <>
            <button onClick={() => onChange(gap - GAP_STEP)} aria-label="여유 시간 30분 줄이기" className={btn}>
              <span className={dot}>
                <Minus size={14} />
              </span>
            </button>
            <button onClick={() => onChange(gap + GAP_STEP)} aria-label="여유 시간 30분 늘리기" className={btn}>
              <span className={dot}>
                <Plus size={14} />
              </span>
            </button>
            <button onClick={() => onChange(0)} aria-label="여유 시간 없애기" className={cn(btn, "text-stone")}>
              <X size={16} />
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** 장소 사이 [+]: 누르면 [여유 시간 넣기]·[다른 장소 넣기] 두 가지 */
function InsertRow({ canGap, canPlace, onGap, onPlace }: { canGap: boolean; canPlace: boolean; onGap: () => void; onPlace: () => void }) {
  const [open, setOpen] = useState(false);
  if (!canGap && !canPlace) return null;
  return (
    <div className="flex min-h-11 items-center gap-1.5 pb-2 pl-[40px]">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={open ? "넣기 닫기" : "여기에 여유 시간이나 장소 넣기"}
        className={cn(
          "flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-transform active:scale-95",
          open && "rotate-45",
        )}
      >
        <span className={cn("flex h-8 w-8 items-center justify-center rounded-full border", open ? "border-foreground bg-foreground text-white" : "border-line-strong bg-surface text-stone")}>
          <Plus size={16} />
        </span>
      </button>
      {open && (
        <div className="flex animate-fade-in flex-wrap gap-1.5">
          {canGap && (
            <button
              onClick={() => {
                setOpen(false);
                onGap();
              }}
              className="flex h-10 items-center gap-1 rounded-full border border-[#cfdcc9] bg-sage px-3.5 text-[13px] font-semibold text-sage-ink active:scale-95"
            >
              ☕ 여유 시간 넣기
            </button>
          )}
          {canPlace && (
            <button
              onClick={() => {
                setOpen(false);
                onPlace();
              }}
              className="flex h-10 items-center gap-1 rounded-full border border-primary/30 bg-primary-soft px-3.5 text-[13px] font-semibold text-primary active:scale-95"
            >
              <MapPinPlus size={14} /> 다른 장소 넣기
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** 예비안 목록: 지금 장소를 맨 위에, 나머지는 그 시간에 영업하는 곳부터. 지금 장소와의 거리·이동 시간 변화를 함께 */
function SwapList({
  stops,
  at,
  start,
  day,
  altStatus,
  onRetry,
  onPick,
  onPickPlace,
  onMore,
  profileId,
}: {
  stops: EditorStop[];
  at: number;
  start: number;
  day: string;
  altStatus?: "loading" | "done" | "error";
  onRetry: () => void;
  /** 월드컵 결과: 우승 후보 + 진 후보들 */
  onPick: (optionIdx: number, lost: number[]) => void;
  /** 직접 검색해서 고른 장소로 바꾸기 */
  onPickPlace: (p: Place) => void;
  /** 지금 예비안을 버리고 새 후보 받기 */
  onMore?: () => void;
  profileId?: string;
}) {
  const stop = stops[at];
  const end = start + stop.duration;
  const cur = placeOf(stop);
  const prev = at > 0 ? placeOf(stops[at - 1]) : null;
  const next = stops[at + 1] ? placeOf(stops[at + 1]) : null;
  const ctx = courseMoveContext(stops);
  const legMin = (a: Place | null, b: Place) => (a && ctx ? (planLeg(a, b, ctx)?.estimatedMoveMinutes ?? 0) : 0);
  const moveOf = (p: Place) => legMin(prev, p) + (next ? legMin(p, next) : 0);

  /** 카드 아래 작은 정보: 지금 장소에서 거리 · 앞뒤 이동 시간 변화 · 영업시간 */
  const metaOf = (k: number): CupMeta => {
    const o = stop.options[k];
    const current = k === stop.selected;
    const status: OpenStatus = o.real ? openStatus(o, day, start, end) : "unknown";
    const chips: CupMeta["chips"] = [];
    if (!current && hasXY(cur) && hasXY(o)) chips.push({ text: formatDistance(haversineMeters(cur, o)) });
    if (!current && ctx && (prev || next) && hasXY(o)) {
      const delta = moveOf(o) - moveOf(cur);
      chips.push(delta === 0 ? { text: "이동 그대로" } : { text: `이동 ${delta > 0 ? "+" : "−"}${Math.abs(delta)}분`, tone: delta > 0 ? "bad" : "good" });
    }
    if (status === "open") chips.push({ text: "영업 중", tone: "good" });
    const warn = status === "closedDay" ? `${day}요일 휴무` : status === "outsideHours" ? "그 시간엔 닫아요" : undefined;
    return { chips, warn };
  };

  return (
    <div className="pb-5">
      <p className="-mt-1 mb-3 px-5 text-xs text-gray-500">
        {stop.altsPending
          ? "근처 후보를 찾고 있어요. 찾으면 바로 대결이 시작돼요."
          : "지금 장소와 후보를 하나씩 붙여 볼게요. 더 끌리는 곳을 누르면 그 곳이 남아요."}
      </p>
      <PlaceWorldCup
        options={stop.options}
        selected={stop.selected}
        pending={!!stop.altsPending}
        failed={altStatus === "error"}
        metaOf={metaOf}
        onRetry={onRetry}
        onChoose={onPick}
        onMore={onMore}
      />
      <div className="px-5">
      {/* 예비안에 없으면 직접 찾아서 바꾸기 */}
      <p className="mt-5 mb-2 text-[13px] font-bold">찾는 곳이 없나요?</p>
      <DirectPlaceSearch
        center={hasXY(cur) ? { x: cur.x, y: cur.y } : null}
        day={day}
        start={start}
        end={end}
        excludeIds={stops.flatMap((s) => [placeOf(s).id])}
        profileId={profileId}
        actionLabel="바꾸기"
        placeholder="가고 싶은 곳 이름으로 직접 찾기"
        onPick={onPickPlace}
      />
      </div>
    </div>
  );
}

function SkeletonList({ label }: { label: string }) {
  return (
    <ul className="mt-2.5 flex flex-col gap-2.5" aria-label={label}>
      {[0, 1].map((k) => (
        <li key={k} className="flex animate-pulse gap-3 rounded-2xl border border-line p-3">
          <div className="h-16 w-16 shrink-0 rounded-xl bg-gray-100" />
          <div className="flex flex-1 flex-col justify-center gap-2">
            <div className="h-3 w-2/3 rounded bg-gray-100" />
            <div className="h-3 w-1/3 rounded bg-gray-100" />
          </div>
        </li>
      ))}
      <li className="flex items-center justify-center gap-1.5 text-xs text-gray-400">
        <Loader2 size={13} className="animate-spin" /> {label}
      </li>
    </ul>
  );
}

/**
 * [+ 다른 장소 넣기]: 카테고리를 고르면 앞뒤 장소 사이 근처의 실제 매장을 찾아 보여 줘요.
 * 하나를 고르면 그 자리에 들어가고, 나머지는 그 장소의 예비안(바꾸기)이 돼요.
 */
function AddPlaceSheet({
  at,
  course,
  times,
  onClose,
  onPick,
}: {
  at: number | null;
  course: MyCourse;
  times: number[];
  onClose: () => void;
  onPick: (picked: Place, others: Place[], stay: number) => void;
}) {
  const [cat, setCat] = useState<AddCategory | null>(null);
  const [state, setState] = useState<{ status: "loading" | "done" | "error"; places: Place[]; error?: string }>({ status: "done", places: [] });
  const run = useRef(0);

  // 열 때마다 카테고리 고르기부터
  useEffect(() => {
    if (at === null) return;
    setCat(null);
    setState({ status: "done", places: [] });
  }, [at]);

  if (at === null) return null;
  const stops = course.stops;
  const prev = at > 0 ? placeOf(stops[at - 1]) : null;
  const next = stops[at] ? placeOf(stops[at]) : null;
  const anchors = [prev, next].filter(hasXY);
  const center = anchors.length
    ? { x: anchors.reduce((a, p) => a + p.x, 0) / anchors.length, y: anchors.reduce((a, p) => a + p.y, 0) / anchors.length }
    : null;
  const start = at > 0 ? times[at - 1] + stops[at - 1].duration + 15 : course.startMin;

  const search = async (c: AddCategory) => {
    setCat(c);
    if (!center) {
      setState({ status: "error", places: [], error: "장소 위치 정보가 없어 근처를 찾을 수 없어요" });
      return;
    }
    const my = ++run.current;
    setState({ status: "loading", places: [] });
    try {
      const body: NearbyRequest = {
        category: c.id,
        x: center.x,
        y: center.y,
        day: course.day,
        start,
        end: start + c.stay,
        excludeIds: stops.flatMap((s) => s.options.map((o) => o.id)),
        profileId: course.profileId,
      };
      const { places } = await api<{ places: Place[] }>("/api/places/nearby", "POST", body);
      if (my === run.current) setState({ status: "done", places });
    } catch (e) {
      if (my === run.current) setState({ status: "error", places: [], error: e instanceof Error ? e.message : "근처 장소를 찾지 못했어요" });
    }
  };

  const where = prev && next ? `'${prev.name}'와(과) '${next.name}' 사이` : prev ? `'${prev.name}' 다음` : "코스 맨 앞";

  return (
    <BottomSheet open onClose={onClose} title={cat ? `${cat.emoji} 근처 ${cat.label}` : "📍 어떤 곳을 넣을까요?"}>
      <div className="px-5 pb-5">
        {!cat ? (
          <>
            <p className="-mt-1 mb-3 text-xs text-gray-500">{where}에 넣을 곳을 직접 찾거나, 아래에서 종류를 골라 주세요.</p>
            <DirectPlaceSearch
              center={center}
              day={course.day}
              start={start}
              end={start + 60}
              excludeIds={stops.flatMap((s) => s.options.map((o) => o.id))}
              profileId={course.profileId}
              actionLabel="넣기"
              onPick={(p) => onPick(p, [], defaultStay(p.slotType))}
            />
            <p className="mt-5 mb-2 text-[13px] font-bold">종류로 찾기</p>
            <div className="grid grid-cols-3 gap-2">
              {ADD_CATEGORIES.map((c) => (
                <button
                  key={c.id}
                  onClick={() => search(c)}
                  className="flex h-20 flex-col items-center justify-center gap-1 rounded-2xl border border-line bg-surface text-[13px] font-semibold active:scale-[0.98] active:bg-sand"
                >
                  <span className="text-2xl">{c.emoji}</span>
                  {c.label}
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <button onClick={() => setCat(null)} className="-mt-2 mb-2 flex h-10 items-center gap-0.5 text-[13px] font-semibold text-stone">
              <ChevronLeft size={16} /> 다른 종류 고르기
            </button>
            <p className="mb-3 text-xs text-gray-500">
              {where} · <span className="font-num">{formatMin(start)}</span>쯤 도착 기준이에요. 고르면 바로 코스에 들어가요.
            </p>
            {state.status === "loading" ? (
              <SkeletonList label={`근처 ${cat.label}을(를) 찾는 중이에요`} />
            ) : state.status === "error" ? (
              <div className="flex items-center justify-between rounded-2xl bg-sand px-4 py-3 text-xs text-gray-600">
                {state.error}
                <button onClick={() => search(cat)} className="flex h-10 shrink-0 items-center gap-1 rounded-full bg-primary-soft px-3.5 font-bold text-primary">
                  <RefreshCw size={12} /> 다시 찾기
                </button>
              </div>
            ) : state.places.length === 0 ? (
              <p className="py-6 text-center text-sm text-gray-400">근처에서 {cat.label}을(를) 찾지 못했어요. 다른 종류를 골라 보세요.</p>
            ) : (
              <ul className="flex flex-col gap-2.5">
                {state.places.map((o) => {
                  const from = prev ?? next;
                  const dist = from && hasXY(from) && hasXY(o) ? haversineMeters(from, o) : null;
                  return (
                    <li key={o.id}>
                      <button
                        onClick={() => onPick(o, state.places, cat.stay)}
                        className="flex w-full gap-3 rounded-2xl border border-line bg-surface p-3 text-left active:bg-sand"
                      >
                        <MockPhoto place={o} className="h-16 w-16 shrink-0 rounded-xl" emojiSize="text-2xl" />
                        <span className="block min-w-0 flex-1">
                          <span className="block truncate text-sm font-bold">{o.name}</span>
                          <span className="mt-0.5 block text-xs text-gray-400">{categoryLabel(o.category)}</span>
                          {dist !== null && (
                            <span className="mt-1 inline-block rounded-full bg-sand px-1.5 py-0.5 text-[11px] text-stone">
                              {prev ? "앞 장소" : "다음 장소"}에서 {formatDistance(dist)}
                            </span>
                          )}
                          <HoursLine place={o} day={course.day} start={start} end={start + cat.stay} />
                        </span>
                        <span className="flex shrink-0 items-center">
                          <span className="flex h-9 items-center gap-0.5 rounded-full bg-primary px-3 text-xs font-bold text-white">
                            <Plus size={13} /> 넣기
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </div>
    </BottomSheet>
  );
}

/** 코스 주의사항: 첫 줄만 보여 주고 나머지는 [외 N건]으로 펼쳐요 */
function Notices({ notices }: { notices: string[] }) {
  const [open, setOpen] = useState(false);
  const shown = open ? notices : notices.slice(0, 1);
  return (
    <div className="mt-3 rounded-2xl border border-[#efdcc4] bg-[#fbf3e8] px-3.5 py-2.5 text-xs leading-relaxed text-[#8a5a24]">
      <ul className="flex flex-col gap-1">
        {shown.map((n) => (
          <li key={n} className={cn("flex gap-1.5", !open && "line-clamp-2")}>
            <TriangleAlert size={13} className="mt-0.5 shrink-0" />
            {n}
          </li>
        ))}
      </ul>
      {notices.length > 1 && (
        <button onClick={() => setOpen((v) => !v)} className="-mb-1 h-8 pl-5 text-[11.5px] font-semibold underline underline-offset-2">
          {open ? "접기" : `외 ${notices.length - 1}건 더 보기`}
        </button>
      )}
    </div>
  );
}

/** 카드 아래 영업시간 경고 + [다른 곳으로 바꾸기] */
function HoursWarning({ place, day, status, onSwap }: { place: Place; day: string; status: OpenStatus; onSwap?: () => void }) {
  const text = hoursTextFor(place, day);
  const closed = status === "closedDay";
  return (
    <div className={cn("mx-3.5 mb-3 flex items-center gap-2 rounded-xl px-3 py-2", closed ? "bg-red-50 text-red-600" : "bg-amber-50 text-amber-700")}>
      <TriangleAlert size={14} className="shrink-0" />
      <span className="min-w-0 flex-1 text-[12px] leading-snug font-semibold">
        {closed ? `${day}요일 휴무예요` : "이 시간엔 영업하지 않아요"}
        {!closed && text && <span className="block text-[11px] font-normal">영업시간 {text}</span>}
      </span>
      {onSwap && (
        <button onClick={onSwap} className="h-9 shrink-0 rounded-full bg-surface px-3 text-xs font-bold shadow-sm active:scale-95">
          다른 곳으로 바꾸기
        </button>
      )}
    </div>
  );
}

/** 그 요일·시간에 영업하는지 한 줄 표시 (시간을 바꾸면 바로 다시 계산). 버튼 안에도 들어가서 span으로 그려요 */
function HoursLine({
  place,
  day,
  start,
  end,
  showUnknown,
}: {
  place: Place;
  day: string;
  start: number;
  end: number;
  showUnknown?: boolean;
}) {
  if (!place.real) return null;
  const status = openStatus(place, day, start, end);
  const text = hoursTextFor(place, day);
  if (status === "unknown") {
    return showUnknown ? (
      <span className="flex items-center gap-1 text-[11px] text-gray-400">
        <Clock size={12} /> 영업시간 정보가 없어요. 방문 전 확인해 주세요
      </span>
    ) : null;
  }
  if (status === "closedDay") {
    return (
      <span className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold text-red-500">
        <TriangleAlert size={12} /> {day}요일 휴무예요
      </span>
    );
  }
  if (status === "outsideHours") {
    return (
      <span className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold text-amber-600">
        <TriangleAlert size={12} /> 이 시간엔 영업하지 않아요{text ? ` (${text})` : ""}
      </span>
    );
  }
  return (
    <span className="flex items-center gap-1 text-[11px] text-gray-500">
      <Clock size={12} /> {day}요일 {text ?? "영업 중"}
    </span>
  );
}

/** 코스 제목 바꾸기 (언제든지, 30자까지) */
function TitleEditModal({
  open,
  title,
  onClose,
  onSave,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  onSave: (t: string) => void;
}) {
  const [value, setValue] = useState(title);
  useEffect(() => {
    if (open) setValue(title);
  }, [open, title]);
  const v = value.trim();
  const save = () => {
    if (!v) return;
    if (v === title) onClose();
    else onSave(v);
  };
  return (
    <Modal open={open} onClose={onClose}>
      <h2 className="text-lg font-bold">코스 제목 바꾸기</h2>
      <input
        value={value}
        maxLength={30}
        autoFocus
        enterKeyHint="done"
        aria-label="코스 제목"
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            save();
          }
        }}
        className="mt-4 h-12 w-full rounded-2xl border border-line bg-surface px-4 text-[15px] outline-none focus:ring-2 focus:ring-primary"
      />
      <p className="font-num mt-1.5 text-right text-[11px] text-stone">{value.length}/30</p>
      <div className="mt-3 flex gap-2">
        <button onClick={onClose} className="h-12 flex-1 rounded-2xl bg-sand font-bold text-gray-700">
          취소
        </button>
        <button onClick={save} disabled={!v} className="h-12 flex-1 rounded-2xl bg-primary font-bold text-white disabled:bg-gray-200 disabled:text-gray-400">
          저장
        </button>
      </div>
    </Modal>
  );
}
