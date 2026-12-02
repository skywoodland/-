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
  Clock,
  ExternalLink,
  Footprints,
  GripVertical,
  Loader2,
  MapPin,
  Minus,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Scooter,
  Sparkles,
  TrainFront,
  Trash2,
  MessageCircle,
  TriangleAlert,
  X,
  type LucideIcon,
} from "lucide-react";
import { hoursTextFor, openStatus } from "@/lib/hours";
import { useApp } from "@/components/AppProvider";
import { useLongPressReorder } from "@/components/useLongPressReorder";
import { BottomSheet, MockPhoto, Modal, SubHeader } from "@/components/ui";
import { StopTimeSlider } from "@/components/StopTimeSlider";
import { api } from "@/lib/api";
import { loadKakaoShare, sendCourseToKakao, type ShareInfo } from "@/lib/kakaoShare";
import { CourseMap } from "@/components/CourseMap";
import { RouteArtSection } from "@/components/RouteArtSection";
import type { EditorStop, MyCourse, Place } from "@/lib/types";
import { TRAVEL_MIN, cn, formatDuration, formatMin, stopStartTimes } from "@/lib/utils";
import { timeSlotText } from "@/lib/timeRange";
import {
  courseLegs,
  formatDistance,
  gapOf,
  kakaoRouteUrl,
  moveModeLabel,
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
/** 서버에 대중교통 길찾기 키(ODSAY_API_KEY)가 없으면 이번 접속 동안은 다시 묻지 않아요 */
let transitOff = false;

interface TransitResponse {
  enabled: boolean;
  /** "출발 장소 id>도착 장소 id" → 경로 (null = 경로 없음) */
  routes: Record<string, TransitRoute | null>;
}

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
  const [detailIdx, setDetailIdx] = useState<number | null>(null);
  const [swapIdx, setSwapIdx] = useState<number | null>(null);

  const stops = course.stops;
  const times = stopStartTimes(course.startMin, stops);
  // 장소를 바꾸거나 순서를 바꾸면 지금 고른 장소 기준으로 구간을 다시 계산해요
  const legs = courseLegs(stops);
  const endMin = times[times.length - 1] + stops[stops.length - 1].duration;
  const profile = app.profiles.find((p) => p.id === course.profileId);

  const setStops = (next: EditorStop[]) => app.updateMyCourse(course.id, { stops: next });

  // 예비안이 아직 없는 장소가 있으면 백그라운드로 찾기 (생성 직후 놓쳤거나, 앱을 다시 연 경우)
  const altStatus = app.altStatus[course.id];
  const hasPending = stops.some((s) => s.altsPending && !s.fixed);
  useEffect(() => {
    if (hasPending && !altStatus) app.loadAlternatives(course.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [course.id, hasPending, altStatus]);

  const [removeIdx, setRemoveIdx] = useState<number | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [titleOpen, setTitleOpen] = useState(false);

  /* ---- 카카오톡 공유: SDK와 공유 정보를 미리 받아 두면 누르자마자 카톡이 열려요 (늦게 열면 PC 브라우저가 창을 막아요) ---- */
  const [shareInfo, setShareInfo] = useState<ShareInfo | null>(null);
  const [sharing, setSharing] = useState(false);
  useEffect(() => {
    loadKakaoShare().catch(() => {});
    api<ShareInfo>(`/api/courses/${course.id}/share`, "POST").then(setShareInfo).catch(() => {});
  }, [course.id]);
  const shareToKakao = async () => {
    setSharing(true);
    try {
      const info = shareInfo ?? (await api<ShareInfo>(`/api/courses/${course.id}/share`, "POST"));
      setShareInfo(info);
      sendCourseToKakao(await loadKakaoShare(), info);
    } catch (e) {
      app.toast(e instanceof Error ? e.message : "카카오톡으로 공유하지 못했어요");
    } finally {
      setSharing(false);
    }
  };
  const router = useRouter();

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
    setStops(next);
  };

  const setGap = (i: number, gap: number) => {
    const g = Math.max(0, Math.min(MAX_GAP, gap));
    navigator.vibrate?.(6);
    setStops(stops.map((s, j) => (j === i ? { ...s, gapBefore: g || undefined } : s)));
  };

  const removeStop = (i: number) => {
    const name = stops[i].options[stops[i].selected].name;
    const next = stops.filter((_, j) => j !== i);
    // 첫 장소를 빼면 다음 장소가 원래 시각에 시작하도록 출발 시각을 옮겨요
    if (i === 0) app.updateMyCourse(course.id, { startMin: times[1], stops: next.map((s, j) => (j === 0 ? { ...s, gapBefore: undefined } : s)) });
    else setStops(next);
    setRemoveIdx(null);
    app.toast(`'${name}'을(를) 코스에서 뺐어요`);
  };

  const swapTo = (i: number, optionIdx: number) => {
    setStops(stops.map((s, j) => (j === i ? { ...s, selected: optionIdx } : s)));
    setSwapIdx(null);
    app.toast(`${stops[i].options[optionIdx].name}(으)로 바꿨어요`);
  };

  /* ---- 길게 눌러 드래그로 순서(=시간) 바꾸기 ---- */
  const stopsRef = useRef(stops);
  stopsRef.current = stops;
  const { listRef, itemRefs, dragIdx, pressIdx, bind, shouldIgnoreClick } = useLongPressReorder({
    keys: stops.map((s) => s.key),
    onMove: (from, to) => {
      const next = [...stopsRef.current];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      stopsRef.current = next;
      setStops(next);
    },
    onEnd: (moved) => moved && app.toast("순서를 바꾸고 시간을 다시 맞췄어요"),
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
          const fromId = s.options[s.selected].id;
          const toId = to.options[to.selected].id;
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
  const detailPlace = detailStop ? detailStop.options[detailStop.selected] : null;
  const swapStop = swapIdx !== null ? stops[swapIdx] : null;

  return (
    <div className="pb-28">
      <SubHeader
        title={course.title}
        right={
          <>
          <button
            aria-label="코스 제목 바꾸기"
            onClick={() => setTitleOpen(true)}
            className="flex h-9 w-9 items-center justify-center rounded-full text-stone active:bg-sand"
          >
            <Pencil size={16} />
          </button>
          <button
            aria-label="코스 삭제"
            onClick={() => setDeleteOpen(true)}
            className="flex h-9 items-center gap-1 rounded-full border border-line px-3 text-[13px] font-semibold text-stone active:bg-sand"
          >
            <Trash2 size={15} /> 삭제
          </button>
          </>
        }
      />
      <TitleEditModal
        open={titleOpen}
        title={course.title}
        onClose={() => setTitleOpen(false)}
        onSave={(t) => {
          app.updateMyCourse(course.id, { title: t });
          setTitleOpen(false);
          app.toast("코스 제목을 바꿨어요");
        }}
      />
      <DeleteCourseModal
        courseId={deleteOpen ? course.id : null}
        onClose={() => setDeleteOpen(false)}
        onDeleted={() => router.replace("/my-courses")}
      />

      <CourseMap
        points={stops.map((s) => {
          const p = s.options[s.selected];
          return { emoji: p.emoji, name: p.name, x: p.x, y: p.y };
        })}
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
        {/* 카카오톡 공유 (받은 사람은 로그인 없이 코스와 지도를 볼 수 있어요) */}
        <button
          onClick={shareToKakao}
          disabled={sharing}
          className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#FEE500] text-[15px] font-bold text-[#191919] transition active:scale-[0.99] disabled:opacity-60"
        >
          <MessageCircle size={19} fill="currentColor" /> 카카오톡으로 공유하기
        </button>
        <p className="mt-3 text-[11.5px] leading-relaxed text-stone">
          카드를 <b className="font-semibold text-gray-700">길게 눌러 끌면</b> 순서가 바뀌어요. 카드 아래 막대를 드래그해 시간을 바꾸고, 장소 사이에{" "}
          <b className="font-semibold text-gray-700">여유 시간</b>을 넣어 쉬어 갈 수 있어요.
        </p>
      </section>

      {/* 다녀와서 인증하면 그림 지도 (인증 전에는 안내만) */}
      <RouteArtSection courseId={course.id} className="mt-4 px-4" />

      <ol ref={listRef} className="relative mt-6 flex flex-col pr-4 pl-3">
        {/* 여행 일정표의 세로 점선 */}
        <span aria-hidden className="pointer-events-none absolute top-6 bottom-10 left-[29px] border-l border-dashed border-[#DDD7CD]" />
        {stops.map((s, i) => {
          const p = s.options[s.selected];
          return (
            <li key={s.key} ref={(el) => { itemRefs.current[i] = el; }}>
              {i > 0 && (
                <>
                  {legs[i - 1] ? (
                    <MoveBadge leg={legs[i - 1]!} from={stops[i - 1].options[stops[i - 1].selected]} to={p} />
                  ) : (
                    <div className="flex items-center py-2 pl-[46px]">
                      <span className="flex items-center gap-1.5 rounded-full bg-sand px-3 py-1.5 text-[11px] text-stone">
                        <Footprints size={12} /> 이동 약 {TRAVEL_MIN}분
                      </span>
                    </div>
                  )}
                  <GapRow gap={gapOf(stops, i)} onChange={(g) => setGap(i, g)} />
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
                className={cn(
                  "relative overflow-hidden rounded-2xl border bg-surface transition-[box-shadow,border-color,transform] duration-150",
                  dragIdx === i
                    ? "border-primary shadow-xl"
                    : pressIdx === i
                      ? "scale-[0.98] border-primary/40 shadow-md"
                      : "border-line",
                )}
              >
              <div
                role="button"
                tabIndex={0}
                {...bind(i)}
                onClick={() => !shouldIgnoreClick() && setDetailIdx(i)}
                onKeyDown={(e) => e.key === "Enter" && setDetailIdx(i)}
                className="flex gap-3 p-3.5 pl-2 select-none [-webkit-touch-callout:none]"
              >
                <span
                  data-drag-handle
                  aria-label="끌어서 순서 바꾸기"
                  className="flex w-5 shrink-0 cursor-grab touch-none items-center justify-center text-line-strong active:cursor-grabbing"
                >
                  <GripVertical size={18} />
                </span>
                <MockPhoto place={p} className="h-[72px] w-[72px] shrink-0 rounded-xl" emojiSize="text-3xl" />
                <div className="min-w-0 flex-1">
                  <p className="font-num text-[12px] font-semibold text-primary">
                    {formatMin(times[i])}
                    <span className="mx-1 text-line-strong">—</span>
                    {formatMin(times[i] + s.duration)}
                  </p>
                  <p className="mt-0.5 truncate text-[15px] font-bold tracking-[-0.02em]">
                    {s.fixed ? "📍 " : ""}
                    {p.name}
                  </p>
                  {/* 이 장소를 넣은 이유 (AI, 취향 기준) */}
                  {(p.reason || (p.real && p.summary[1])) && (
                    <p className="mt-1 line-clamp-2 text-[12px] leading-snug text-gray-600">
                      <Sparkles size={11} className="mr-0.5 inline -translate-y-px text-primary" />
                      {p.reason ?? p.summary[1]}
                    </p>
                  )}
                  <p className="mt-1.5 truncate text-[11px] text-stone">{p.category}</p>
                  {p.real && <p className="text-[11px] leading-snug text-stone">⏱️ {stayText(p, s.duration, times[i])}</p>}
                  <HoursLine place={p} day={course.day} start={times[i]} end={times[i] + s.duration} />
                  <div className="mt-2.5 flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                    {s.fixed && <span className="text-[11px] text-stone">📍 필수 장소</span>}
                    {!s.fixed && (
                      <button
                        onClick={() => setSwapIdx(i)}
                        className="ml-auto flex h-8 items-center gap-1 rounded-full bg-primary-soft px-3 text-xs font-bold text-primary active:scale-95"
                      >
                        <RefreshCw size={12} /> 바꾸기
                      </button>
                    )}
                    <button
                      onClick={() => setRemoveIdx(i)}
                      disabled={stops.length <= 1}
                      aria-label={`${p.name} 삭제`}
                      className={cn(
                        "flex h-8 items-center gap-1 rounded-full border border-line px-3 text-xs font-semibold text-stone active:scale-95 disabled:opacity-40",
                        s.fixed && "ml-auto",
                      )}
                    >
                      <Trash2 size={12} /> 삭제
                    </button>
                  </div>
                </div>
              </div>
              {/* 티켓 절취선: 양옆 반달 홈 + 점선 */}
              <div aria-hidden className="relative">
                <div className="mx-3 border-t border-dashed border-line-strong" />
                <span className="absolute top-0 -left-[7px] h-3.5 w-3.5 -translate-y-1/2 rounded-full border border-line bg-background" />
                <span className="absolute top-0 -right-[7px] h-3.5 w-3.5 -translate-y-1/2 rounded-full border border-line bg-background" />
              </div>
              {/* 시간 조절: 도착·떠나는 시각을 드래그 (앞에 생긴 틈은 여유 시간) */}
              <div className="px-4 pt-1 pb-2">
                <StopTimeSlider
                  start={times[i]}
                  end={times[i] + s.duration}
                  free={i > 0 ? times[i] - gapOf(stops, i) : undefined}
                  min={i > 0 ? times[i] - gapOf(stops, i) : Math.max(0, Math.floor((times[0] - 180) / 30) * 30)}
                  max={Math.min(
                    24 * 60,
                    Math.max(
                      (i > 0 ? times[i] - gapOf(stops, i) : Math.max(0, Math.floor((times[0] - 180) / 30) * 30)) + 360,
                      times[i] + s.duration + 60,
                    ),
                  )}
                  onChange={(a, b) => setStopTime(i, a, b)}
                />
              </div>
              </div>
              </div>
            </li>
          );
        })}
      </ol>

      <div className="fixed bottom-0 left-1/2 z-30 w-full max-w-[430px] -translate-x-1/2 border-t border-line bg-background/92 px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] backdrop-blur">
        {course.published && (
          <Link href={`/community/${course.id}`} className="mb-2 block text-center text-xs font-semibold text-primary">
            {course.verified ? "🏅 인증 코스" : "게시 중인 코스"} · 커뮤니티에서 보기
          </Link>
        )}
        <Link
          href={`/my-courses/${course.id}/publish`}
          className="flex h-14 w-full items-center justify-center rounded-2xl bg-primary text-[16px] font-bold tracking-[-0.02em] text-white active:bg-primary-strong"
        >
          {course.published ? "인증·게시 관리" : "다녀와서 인증하고 게시하기"}
        </Link>
      </div>

      {/* 장소 삭제 확인 */}
      <Modal open={removeIdx !== null} onClose={() => setRemoveIdx(null)}>
        {removeIdx !== null && stops[removeIdx] && (
          <>
            <p className="text-center text-lg font-bold">이 장소를 코스에서 뺄까요?</p>
            <p className="mt-2 text-center text-sm text-gray-500">
              &apos;{stops[removeIdx].options[stops[removeIdx].selected].name}&apos; · 뒤 장소들의 시간이 앞당겨져요
            </p>
            <div className="mt-5 flex gap-2">
              <button onClick={() => setRemoveIdx(null)} className="h-12 flex-1 rounded-2xl bg-sand font-semibold text-gray-600">
                취소
              </button>
              <button onClick={() => removeStop(removeIdx)} className="h-12 flex-1 rounded-2xl bg-primary font-bold text-white active:bg-primary-strong">
                삭제하기
              </button>
            </div>
          </>
        )}
      </Modal>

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
                    <summary className="cursor-pointer">요일별 영업시간 보기</summary>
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
                  <a href={`tel:${detailPlace.phone}`} className="flex items-center gap-1">
                    <Phone size={13} /> {detailPlace.phone}
                  </a>
                )}
                {detailPlace.url && (
                  <a href={detailPlace.url} target="_blank" rel="noreferrer" className="flex items-center gap-1 underline">
                    <ExternalLink size={13} /> 카카오맵 장소 정보
                  </a>
                )}
              </div>
            )}
            <div className="mt-4 flex gap-2">
              <a
                href={
                  detailPlace.naverUrl ??
                  `https://map.naver.com/p/search/${encodeURIComponent(detailPlace.name)}`
                }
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

      {/* 예비안 B·C·D·E */}
      <BottomSheet open={!!swapStop} onClose={() => setSwapIdx(null)} title="🔄 다른 장소로 바꾸기">
        {swapStop && swapIdx !== null && (
          <div className="px-5 pb-5">
            <p className="-mt-1 mb-3 text-xs text-gray-500">
              {swapStop.altsPending ? "근처의 다른 장소를 찾고 있어요." : "근처에서 찾은 예비안이에요. 누르면 바로 바뀌어요."}
            </p>
            <ul className="flex flex-col gap-2.5">
              {swapStop.options.map((o, k) => {
                const current = k === swapStop.selected;
                return (
                  <li key={o.id}>
                    <button
                      disabled={current}
                      onClick={() => swapTo(swapIdx, k)}
                      className={cn(
                        "flex w-full gap-3 rounded-2xl border p-3 text-left",
                        current ? "border-primary bg-primary-soft" : "border-line bg-surface active:bg-sand",
                      )}
                    >
                      <MockPhoto place={o} className="h-16 w-16 shrink-0 rounded-xl" emojiSize="text-2xl" />
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-1.5 text-sm font-bold">
                          <span
                            className={cn(
                              "font-ordinal flex h-5 w-5 items-center justify-center rounded-full text-[11px]",
                              current ? "bg-primary text-white" : "border border-line-strong text-foreground",
                            )}
                          >
                            {LETTERS[k]}
                          </span>
                          <span className="truncate">{o.name}</span>
                          {current && <span className="ml-auto shrink-0 text-[11px] text-primary">현재</span>}
                        </p>
                                <p className="mt-0.5 text-xs text-gray-400">{o.category}</p>
                        <HoursLine place={o} day={course.day} start={times[swapIdx]} end={times[swapIdx] + swapStop.duration} />
                        <p className="mt-1 line-clamp-2 text-xs text-gray-600">{o.real ? o.summary[1] : o.summary[0]}</p>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
            {swapStop.altsPending ? (
              altStatus === "error" ? (
                <div className="mt-3 flex items-center justify-between rounded-2xl bg-sand px-4 py-3 text-xs text-gray-600">
                  예비안을 불러오지 못했어요
                  <button
                    onClick={() => app.loadAlternatives(course.id)}
                    className="flex items-center gap-1 rounded-full bg-primary-soft px-3 py-1.5 font-bold text-primary"
                  >
                    <RefreshCw size={12} /> 다시 찾기
                  </button>
                </div>
              ) : (
                <ul className="mt-2.5 flex flex-col gap-2.5" aria-label="예비안을 찾는 중">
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
                    <Loader2 size={13} className="animate-spin" /> 다른 장소를 찾는 중이에요
                  </li>
                </ul>
              )
            ) : (
              swapStop.options.length === 1 && (
                <p className="mt-3 text-center text-xs text-gray-400">근처에서 대신 갈 만한 곳을 찾지 못했어요</p>
              )
            )}
          </div>
        )}
      </BottomSheet>
    </div>
  );
}

const MODE_ICON: Record<MoveMode, LucideIcon> = {
  walk: Footprints,
  transit: Bus,
  car: Car,
  taxi: CarTaxiFront,
  bike: Bike,
  kickboard: Scooter,
};

/**
 * 장소 사이 이동 구간 배지.
 * 대중교통이면 실제 버스·지하철 노선과 정거장·시간까지, 도보·자전거·자가용·택시는 걸리는 시간만 보여 줘요.
 * 따릉이·킥보드·택시 권유 같은 추천이 있으면 파란 한 줄로 덧붙여요.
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
          {isTransit && (
            <a
              href={kakaoRouteUrl(from, to, "traffic")}
              target="_blank"
              rel="noreferrer"
              className="ml-auto flex shrink-0 items-center gap-0.5 font-medium text-stone underline underline-offset-2"
            >
              길찾기 <ExternalLink size={11} />
            </a>
          )}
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

/** 장소 사이 여유 시간: 없으면 '+ 여유 시간' 버튼, 있으면 줄이기·늘리기·없애기 */
function GapRow({ gap, onChange }: { gap: number; onChange: (g: number) => void }) {
  if (!gap) {
    return (
      <div className="flex pb-2 pl-[42px]">
        <button
          onClick={() => onChange(GAP_STEP)}
          className="flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold text-stone/80 active:bg-sand"
        >
          <Plus size={12} /> 여유 시간 넣기
        </button>
      </div>
    );
  }
  return (
    <div className="pb-2.5 pl-[46px]">
      <div className="flex min-w-0 items-center gap-2 rounded-2xl border border-dashed border-[#cfdcc9] bg-sage px-3.5 py-2.5">
        <span className="text-base">☕</span>
        <span className="min-w-0 flex-1 text-xs">
          <b className="text-sage-ink">여유 시간 {formatDuration(gap)}</b>
          <span className="block text-[11px] text-stone">쉬어 가거나 자유롭게 둘러보는 시간이에요</span>
        </span>
        <button
          onClick={() => onChange(gap - GAP_STEP)}
          aria-label="여유 시간 30분 줄이기"
          className="flex h-7 w-7 items-center justify-center rounded-full border border-line bg-surface text-gray-600 active:scale-95"
        >
          <Minus size={13} />
        </button>
        <button
          onClick={() => onChange(gap + GAP_STEP)}
          aria-label="여유 시간 30분 늘리기"
          className="flex h-7 w-7 items-center justify-center rounded-full border border-line bg-surface text-gray-600 active:scale-95"
        >
          <Plus size={13} />
        </button>
        <button onClick={() => onChange(0)} aria-label="여유 시간 없애기" className="flex h-7 w-7 items-center justify-center text-stone">
          <X size={14} />
        </button>
      </div>
    </div>
  );
}

/** 그 요일·시간에 영업하는지 한 줄 표시 (시간을 바꾸면 바로 다시 계산) */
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
      <p className="flex items-center gap-1 text-[11px] text-gray-400">
        <Clock size={12} /> 영업시간 정보가 없어요. 방문 전 확인해 주세요
      </p>
    ) : null;
  }
  if (status === "closedDay") {
    return (
      <p className="flex items-center gap-1 text-[11px] font-semibold text-red-500">
        <TriangleAlert size={12} /> {day}요일 휴무예요
      </p>
    );
  }
  if (status === "outsideHours") {
    return (
      <p className="flex items-center gap-1 text-[11px] font-semibold text-amber-600">
        <TriangleAlert size={12} /> 이 시간엔 영업하지 않아요{text ? ` (${text})` : ""}
      </p>
    );
  }
  return (
    <p className="flex items-center gap-1 text-[11px] text-gray-500">
      <Clock size={12} /> {day}요일 {text ?? "영업 중"}
    </p>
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
