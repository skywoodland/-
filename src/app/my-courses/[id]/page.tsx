"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { DeleteCourseModal } from "@/components/DeleteCourseModal";
import {
  Bike,
  Bus,
  Car,
  CarTaxiFront,
  Check,
  ChevronLeft,
  Clock,
  ExternalLink,
  Footprints,
  GripVertical,
  Link2,
  Loader2,
  MapPin,
  MapPinPlus,
  MessageCircle,
  Minus,
  MoreHorizontal,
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
import { ADD_CATEGORIES, type AddCategory, type NearbyRequest } from "@/lib/addPlace";
import type { EditorStop, MyCourse, Place } from "@/lib/types";
import { TRAVEL_MIN, cn, formatDuration, formatMin, stopStartTimes } from "@/lib/utils";
import { timeSlotText } from "@/lib/timeRange";
import {
  courseLegs,
  courseMoveContext,
  formatDistance,
  gapOf,
  haversineMeters,
  kakaoRouteUrl,
  moveModeLabel,
  planLeg,
  stayText,
  transitLegsToFetch,
  type MoveLeg,
  type MoveMode,
  type TransitRoute,
  type TransitStep,
} from "@/lib/itinerary";

const LETTERS = ["A", "B", "C", "D", "E"];
const SUMMARY_LABELS = ["대표 메뉴", "핵심 장점", "방문 팁"];
/** 장소 사이 여유 시간 버튼 단위·최대 */
const GAP_STEP = 30;
const MAX_GAP = 720;
/** 한 코스에 넣을 수 있는 장소 수 (서버 검사와 같아요) */
const MAX_STOPS = 12;
/** 편집 모드 처음 들어갔을 때 사용법 안내를 봤는지 */
const TIP_KEY = "mamdaero:editor-tip:v1";
/** 서버에 대중교통 길찾기 키(ODSAY_API_KEY)가 없으면 이번 접속 동안은 다시 묻지 않아요 */
let transitOff = false;

interface TransitResponse {
  enabled: boolean;
  /** "출발 장소 id>도착 장소 id" → 경로 (null = 경로 없음) */
  routes: Record<string, TransitRoute | null>;
}

type Snapshot = Pick<MyCourse, "stops" | "startMin">;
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

  const stops = course.stops;
  const times = stopStartTimes(course.startMin, stops);
  // 장소를 바꾸거나 순서를 바꾸면 지금 고른 장소 기준으로 구간을 다시 계산해요
  const legs = courseLegs(stops);
  const endMin = times[times.length - 1] + stops[stops.length - 1].duration;
  const profile = app.profiles.find((p) => p.id === course.profileId);
  const hours = stops.map((s, i) => (placeOf(s).real ? openStatus(placeOf(s), course.day, times[i], times[i] + s.duration) : "unknown"));
  const warnIdx = hours.flatMap((h, i) => (isWarn(h) ? [i] : []));

  /* ---- 변경 + 되돌리기: 바꾸기 전 상태를 기억해 두고 토스트의 [되돌리기]로 복원해요 ---- */
  const snapshot = (): Snapshot => ({ stops: course.stops, startMin: course.startMin });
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

  const insertPlace = (at: number, picked: Place, others: Place[], cat: AddCategory) => {
    const stop: EditorStop = {
      key: `add-${Date.now().toString(36)}`,
      options: [picked, ...others.filter((o) => o.id !== picked.id)].slice(0, 5),
      selected: 0,
      duration: cat.stay,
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
  const routeArt = <RouteArtSection courseId={course.id} className={course.verified ? "mt-5 px-4" : "mt-10 px-4"} />;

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
              <>
                <button
                  onClick={startEditing}
                  className="flex h-10 items-center gap-1 rounded-full border border-line bg-surface px-3.5 text-[14px] font-semibold active:bg-sand"
                >
                  <Pencil size={14} /> 편집
                </button>
                <button
                  aria-label="더 보기"
                  onClick={() => setMenuOpen(true)}
                  className="flex h-10 w-10 items-center justify-center rounded-full text-stone active:bg-sand"
                >
                  <MoreHorizontal size={20} />
                </button>
              </>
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
          return { emoji: p.emoji, name: p.name, x: p.x, y: p.y, url: p.url, sub: `${formatMin(times[i])} — ${formatMin(times[i] + s.duration)} · ${p.category}` };
        })}
        onPinClick={scrollToStop}
      />

      <section className="px-5 pt-5">
        {course.source === "ai" ? (
          <p className="mb-2 flex items-center gap-1 text-[11px] font-semibold text-primary">
            <Sparkles size={12} /> AI가 카카오맵의 실제 장소로 만든 코스예요
          </p>
        ) : (
          <p className="mb-2 text-[11px] text-stone">목업 데이터로 만든 예시 코스예요</p>
        )}
        {course.summary && (
          <p className="mb-4 text-[16px] leading-relaxed font-semibold tracking-[-0.02em] text-foreground">{course.summary}</p>
        )}
        {course.notices && course.notices.length > 0 && (
          <ul className="mb-4 flex flex-col gap-1 rounded-2xl border border-[#efdcc4] bg-[#fbf3e8] px-3.5 py-3 text-xs leading-relaxed text-[#8a5a24]">
            {course.notices.map((n) => (
              <li key={n} className="flex gap-1.5">
                <TriangleAlert size={13} className="mt-0.5 shrink-0" />
                {n}
              </li>
            ))}
          </ul>
        )}
        {/* 영업시간이 안 맞는 장소: 누르면 첫 번째 장소 카드로 */}
        {warnIdx.length > 0 && (
          <button
            onClick={() => scrollToStop(warnIdx[0])}
            className="mb-4 flex min-h-11 w-full items-center gap-2 rounded-2xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-left text-[13px] font-semibold text-red-600 active:bg-red-100"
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
        <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
          {profile && (
            <span className="rounded-full bg-primary-soft px-2.5 py-1 font-semibold text-primary">
              {profile.emoji} {profile.name}
            </span>
          )}
          <span className="rounded-full border border-line bg-surface px-2.5 py-1 text-stone">{course.region}</span>
          <span className="rounded-full border border-line bg-surface px-2.5 py-1 text-stone">{course.day}요일</span>
          <span className="rounded-full border border-line bg-surface px-2.5 py-1 text-stone">{timeSlotText(course.timeSlot)}</span>
        </div>
        {/* 일정 요약: 여행 노트의 머리말처럼 */}
        <div className="mt-4 flex items-stretch rounded-2xl border border-line bg-surface">
          <div className="flex-1 px-4 py-3">
            <p className="text-[10px] font-medium tracking-[0.14em] text-stone">출발</p>
            <p className="font-num mt-0.5 text-[17px] font-semibold">{formatMin(course.startMin)}</p>
          </div>
          <div className="my-3 border-l border-dashed border-line-strong" />
          <div className="flex-1 px-4 py-3">
            <p className="text-[10px] font-medium tracking-[0.14em] text-stone">마무리</p>
            <p className="font-num mt-0.5 text-[17px] font-semibold">{formatMin(endMin)}</p>
          </div>
          <div className="my-3 border-l border-dashed border-line-strong" />
          <div className="flex-1 px-4 py-3">
            <p className="text-[10px] font-medium tracking-[0.14em] text-stone">총 시간</p>
            <p className="mt-0.5 text-[15px] leading-[25px] font-semibold">{formatDuration(endMin - course.startMin)}</p>
          </div>
        </div>
      </section>

      {/* 인증을 마친 코스는 그림 지도를 위에, 인증 전 안내는 일정 아래에 */}
      {course.verified && routeArt}

      {/* 편집 모드 첫 안내 (한 번만) */}
      {editing && tipOpen && (
        <div className="mx-4 mt-5 flex gap-2.5 rounded-2xl border border-primary/25 bg-primary-soft/50 px-4 py-3">
          <Sparkles size={16} className="mt-0.5 shrink-0 text-primary" />
          <ul className="flex flex-1 flex-col gap-1 text-[12.5px] leading-relaxed text-gray-700">
            <li>
              카드를 <b className="font-semibold">길게 눌러 끌면</b> 순서가 바뀌어요
            </li>
            <li>카드 아래 막대를 끌어 도착·떠나는 시각을 바꿔요</li>
            <li>
              장소 사이 <b className="font-semibold">+</b>로 여유 시간이나 다른 장소를 넣어요
            </li>
          </ul>
          <button onClick={closeTip} className="h-9 shrink-0 self-start rounded-full bg-surface px-3 text-xs font-bold text-primary">
            알겠어요
          </button>
        </div>
      )}

      <ol ref={listRef} className="relative mt-6 flex flex-col pr-4 pl-3">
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
                    <MoveBadge leg={legs[i - 1]!} from={placeOf(stops[i - 1])} to={p} />
                  ) : (
                    <div className="flex items-center gap-2 py-2 pl-[46px]">
                      <span className="flex items-center gap-1.5 rounded-full bg-sand px-3 py-1.5 text-[11px] text-stone">
                        <Footprints size={12} /> 이동 약 {TRAVEL_MIN}분
                      </span>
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
                      onClick={() => !shouldIgnoreClick() && setDetailIdx(i)}
                      aria-label={`${i + 1}번 ${p.name}, ${formatMin(times[i])}부터 ${formatMin(times[i] + s.duration)}까지. 상세 보기`}
                      className="flex min-w-0 flex-1 gap-3 text-left"
                    >
                      <MockPhoto place={p} className="h-[72px] w-[72px] shrink-0 rounded-xl" emojiSize="text-3xl" />
                      <span className="block min-w-0 flex-1">
                        <span className="font-num block text-[12px] font-semibold text-primary">
                          {formatMin(times[i])}
                          <span className="mx-1 text-line-strong">—</span>
                          {formatMin(times[i] + s.duration)}
                        </span>
                        <span className="mt-0.5 block truncate text-[15px] font-bold tracking-[-0.02em]">
                          {s.fixed ? "📍 " : ""}
                          {p.name}
                        </span>
                        {/* 이 장소를 넣은 이유 (AI, 취향 기준) */}
                        {(p.reason || (p.real && p.summary[1])) && (
                          <span className="mt-1 line-clamp-2 text-[12px] leading-snug text-gray-600">
                            <Sparkles size={11} className="mr-0.5 inline -translate-y-px text-primary" />
                            {p.reason ?? p.summary[1]}
                          </span>
                        )}
                        <span className="mt-1.5 block truncate text-[11px] text-stone">{p.category}</span>
                        {p.real && <span className="block text-[11px] leading-snug text-stone">⏱️ {stayText(p, s.duration, times[i])}</span>}
                        {!isWarn(status) && <HoursLine place={p} day={course.day} start={times[i]} end={times[i] + s.duration} />}
                      </span>
                    </button>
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
                  {editing && (
                    <>
                      <div className="flex items-center gap-2 px-3.5 pb-3">
                        {s.fixed && <span className="text-[11px] text-stone">📍 필수 장소</span>}
                        {!s.fixed && (
                          <button
                            onClick={() => setSwapIdx(i)}
                            className="ml-auto flex h-10 items-center gap-1 rounded-full bg-primary-soft px-4 text-[13px] font-bold text-primary active:scale-95"
                          >
                            <RefreshCw size={13} /> 바꾸기
                          </button>
                        )}
                        <button
                          onClick={() => removeStop(i)}
                          disabled={stops.length <= 1}
                          aria-label={`${p.name} 코스에서 빼기`}
                          className={cn(
                            "flex h-10 items-center gap-1 rounded-full border border-line px-4 text-[13px] font-semibold text-stone active:scale-95 disabled:opacity-40",
                            s.fixed && "ml-auto",
                          )}
                        >
                          <Trash2 size={13} /> 빼기
                        </button>
                      </div>
                      {/* 티켓 절취선: 양옆 반달 홈 + 점선 */}
                      <div aria-hidden className="relative">
                        <div className="mx-3 border-t border-dashed border-line-strong" />
                        <span className="absolute top-0 -left-[7px] h-3.5 w-3.5 -translate-y-1/2 rounded-full border border-line bg-background" />
                        <span className="absolute top-0 -right-[7px] h-3.5 w-3.5 -translate-y-1/2 rounded-full border border-line bg-background" />
                      </div>
                      {/* 시간 조절: 도착·떠나는 시각을 드래그 (앞에 생긴 틈은 여유 시간) */}
                      <div className="px-4 pt-6 pb-2">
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
                            if (before && (before.stops !== stopsRef.current || before.startMin !== course.startMin))
                              undoToast("시간을 바꿨어요", before);
                          }}
                        />
                      </div>
                    </>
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
              <Link
                href={`/my-courses/${course.id}/publish`}
                className="flex h-14 flex-1 items-center justify-center rounded-2xl bg-primary text-[16px] font-bold tracking-[-0.02em] text-white active:bg-primary-strong"
              >
                {course.published ? "인증·게시 관리" : "다녀와서 인증하고 게시하기"}
              </Link>
            </div>
          </>
        )}
      </div>

      {/* 더 보기 메뉴 */}
      <BottomSheet open={menuOpen} onClose={() => setMenuOpen(false)}>
        <ul className="px-3 pb-4">
          <MenuItem icon={Pencil} label="코스 제목 바꾸기" onClick={() => { setMenuOpen(false); setTitleOpen(true); }} />
          <MenuItem icon={MessageCircle} label="카카오톡으로 공유하기" onClick={() => { setMenuOpen(false); shareToKakao(); }} />
          <MenuItem icon={Link2} label="링크 복사하기" onClick={copyLink} />
          {canNativeShare && <MenuItem icon={Share2} label="다른 앱으로 공유하기" onClick={nativeShare} />}
          <li className="mx-3 my-1.5 border-t border-line" aria-hidden />
          <MenuItem icon={Trash2} label="코스 삭제" danger onClick={() => { setMenuOpen(false); setDeleteOpen(true); }} />
        </ul>
      </BottomSheet>

      {/* 장소 상세: AI 3줄 요약 */}
      <BottomSheet open={!!detailPlace} onClose={() => setDetailIdx(null)}>
        {detailPlace && detailStop && detailIdx !== null && (
          <div className="px-5 pb-5">
            <MockPhoto place={detailPlace} className="aspect-[16/9] rounded-2xl" emojiSize="text-6xl" />
            <p className="mt-4 text-xs font-semibold text-primary">
              <span className="font-num">{formatMin(times[detailIdx])}</span> · {detailPlace.category}
              {detailPlace.bestTime && <span className="ml-1 font-normal text-gray-400">· AI 추천 {detailPlace.bestTime}</span>}
            </p>
            <h3 className="mt-0.5 text-xl font-bold">{detailPlace.name}</h3>
            <div className="mt-4 rounded-2xl border border-line bg-paper p-4">
              <p className="mb-2 flex items-center gap-1 text-sm font-bold">
                <Sparkles size={16} className="text-primary" /> AI 3줄 요약
              </p>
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
                {detailPlace.url && (
                  <a href={detailPlace.url} target="_blank" rel="noreferrer" className="flex min-h-9 items-center gap-1 underline">
                    <ExternalLink size={13} /> 카카오맵 장소 정보
                  </a>
                )}
              </div>
            )}
            <div className="mt-4 flex gap-2">
              <a
                href={detailPlace.naverUrl ?? `https://map.naver.com/p/search/${encodeURIComponent(detailPlace.name)}`}
                target="_blank"
                rel="noreferrer"
                className="flex h-12 flex-1 items-center justify-center gap-1.5 rounded-2xl bg-[#03C75A] font-semibold text-white"
              >
                네이버 지도 보기 <ExternalLink size={15} />
              </a>
              {!detailStop.fixed && (
                <button
                  onClick={() => {
                    setDetailIdx(null);
                    setSwapIdx(detailIdx);
                  }}
                  className="flex h-12 items-center gap-1 rounded-2xl border border-line bg-surface px-4 font-semibold"
                >
                  <RefreshCw size={16} /> 바꾸기
                </button>
              )}
            </div>
          </div>
        )}
      </BottomSheet>

      {/* 예비안 B·C·D·E: 그 시간에 여는 곳을 위로, 동선이 어떻게 바뀌는지 함께 */}
      <BottomSheet open={!!swapStop} onClose={() => setSwapIdx(null)} title="🔄 다른 장소로 바꾸기">
        {swapStop && swapIdx !== null && (
          <SwapList
            stops={stops}
            at={swapIdx}
            start={times[swapIdx]}
            day={course.day}
            altStatus={altStatus}
            onRetry={() => app.loadAlternatives(course.id)}
            onPick={(k) => swapTo(swapIdx, k)}
          />
        )}
      </BottomSheet>

      {/* 다른 장소 넣기: 카테고리 → 근처 장소 */}
      <AddPlaceSheet
        at={addAt}
        course={course}
        times={times}
        onClose={() => setAddAt(null)}
        onPick={(picked, others, cat) => addAt !== null && insertPlace(addAt, picked, others, cat)}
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
function MoveBadge({ leg, from, to }: { leg: MoveLeg; from: Place; to: Place }) {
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
        {leg.recommend && <p className="mt-1 text-[11px] leading-snug font-medium text-primary">{leg.moveTip}</p>}
      </div>
    </div>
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
}: {
  stops: EditorStop[];
  at: number;
  start: number;
  day: string;
  altStatus?: "loading" | "done" | "error";
  onRetry: () => void;
  onPick: (optionIdx: number) => void;
}) {
  const stop = stops[at];
  const end = start + stop.duration;
  const cur = placeOf(stop);
  const prev = at > 0 ? placeOf(stops[at - 1]) : null;
  const next = stops[at + 1] ? placeOf(stops[at + 1]) : null;
  const ctx = courseMoveContext(stops);
  const legMin = (a: Place | null, b: Place) => (a && ctx ? (planLeg(a, b, ctx)?.estimatedMoveMinutes ?? 0) : 0);
  const moveOf = (p: Place) => legMin(prev, p) + (next ? legMin(p, next) : 0);
  const rank = (p: Place) => ({ open: 0, unknown: 1, outsideHours: 2, closedDay: 3 })[p.real ? openStatus(p, day, start, end) : "unknown"];
  const order = stop.options
    .map((_, k) => k)
    .sort((a, b) => (a === stop.selected ? -1 : b === stop.selected ? 1 : rank(stop.options[a]) - rank(stop.options[b])));

  return (
    <div className="px-5 pb-5">
      <p className="-mt-1 mb-3 text-xs text-gray-500">
        {stop.altsPending ? "근처의 다른 장소를 찾고 있어요." : "근처에서 찾은 예비안이에요. 그 시간에 여는 곳부터 보여 드려요."}
      </p>
      <ul className="flex flex-col gap-2.5">
        {order.map((k) => {
          const o = stop.options[k];
          const current = k === stop.selected;
          const status: OpenStatus = o.real ? openStatus(o, day, start, end) : "unknown";
          const dist = !current && hasXY(cur) && hasXY(o) ? haversineMeters(cur, o) : null;
          const delta = !current && ctx && (prev || next) && hasXY(o) ? moveOf(o) - moveOf(cur) : null;
          return (
            <li key={o.id}>
              <button
                disabled={current}
                onClick={() => onPick(k)}
                className={cn(
                  "flex w-full gap-3 rounded-2xl border p-3 text-left",
                  current ? "border-primary bg-primary-soft" : "border-line bg-surface active:bg-sand",
                )}
              >
                <MockPhoto place={o} className="h-16 w-16 shrink-0 rounded-xl" emojiSize="text-2xl" />
                <span className="block min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-sm font-bold">
                    <span
                      className={cn(
                        "font-ordinal flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px]",
                        current ? "bg-primary text-white" : "border border-line-strong text-foreground",
                      )}
                    >
                      {LETTERS[k]}
                    </span>
                    <span className="truncate">{o.name}</span>
                    {current && <span className="ml-auto shrink-0 text-[11px] text-primary">현재</span>}
                    {!current && status === "open" && (
                      <span className="ml-auto shrink-0 rounded-full bg-sage px-1.5 py-0.5 text-[10px] font-semibold text-sage-ink">영업 중</span>
                    )}
                  </span>
                  <span className="mt-0.5 block text-xs text-gray-400">{o.category}</span>
                  {/* 동선 변화: 지금 장소에서 얼마나 떨어졌는지, 앞뒤 이동 시간이 얼마나 바뀌는지 */}
                  {(dist !== null || delta !== null) && (
                    <span className="mt-1 flex flex-wrap gap-1 text-[11px]">
                      {dist !== null && (
                        <span className="rounded-full bg-sand px-1.5 py-0.5 text-stone">지금 장소에서 {formatDistance(dist)}</span>
                      )}
                      {delta !== null && (
                        <span
                          className={cn(
                            "font-num rounded-full px-1.5 py-0.5 font-semibold",
                            delta > 0 ? "bg-[#fbf3e8] text-[#8a5a24]" : delta < 0 ? "bg-sage text-sage-ink" : "bg-sand text-stone",
                          )}
                        >
                          {delta === 0 ? "이동 시간 그대로" : `이동 ${delta > 0 ? "+" : "−"}${Math.abs(delta)}분`}
                        </span>
                      )}
                    </span>
                  )}
                  {status !== "open" && <HoursLine place={o} day={day} start={start} end={end} />}
                  <span className="mt-1 line-clamp-2 text-xs text-gray-600">{o.real ? o.summary[1] : o.summary[0]}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {stop.altsPending ? (
        altStatus === "error" ? (
          <div className="mt-3 flex items-center justify-between rounded-2xl bg-sand px-4 py-3 text-xs text-gray-600">
            예비안을 불러오지 못했어요
            <button onClick={onRetry} className="flex h-10 items-center gap-1 rounded-full bg-primary-soft px-3.5 font-bold text-primary">
              <RefreshCw size={12} /> 다시 찾기
            </button>
          </div>
        ) : (
          <SkeletonList label="다른 장소를 찾는 중이에요" />
        )
      ) : (
        stop.options.length === 1 && <p className="mt-3 text-center text-xs text-gray-400">근처에서 대신 갈 만한 곳을 찾지 못했어요</p>
      )}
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
  onPick: (picked: Place, others: Place[], cat: AddCategory) => void;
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
            <p className="-mt-1 mb-3 text-xs text-gray-500">{where}에 넣을 장소 종류를 골라 주세요. 근처의 실제 매장을 찾아 드려요.</p>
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
                        onClick={() => onPick(o, state.places, cat)}
                        className="flex w-full gap-3 rounded-2xl border border-line bg-surface p-3 text-left active:bg-sand"
                      >
                        <MockPhoto place={o} className="h-16 w-16 shrink-0 rounded-xl" emojiSize="text-2xl" />
                        <span className="block min-w-0 flex-1">
                          <span className="block truncate text-sm font-bold">{o.name}</span>
                          <span className="mt-0.5 block text-xs text-gray-400">{o.category}</span>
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
