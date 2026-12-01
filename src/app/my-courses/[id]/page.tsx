"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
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
  Phone,
  Plus,
  RefreshCw,
  Scooter,
  Sparkles,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { hoursTextFor, openStatus } from "@/lib/hours";
import { useApp } from "@/components/AppProvider";
import { useLongPressReorder } from "@/components/useLongPressReorder";
import { BottomSheet, MockPhoto, SubHeader } from "@/components/ui";
import { CourseMap } from "@/components/CourseMap";
import type { EditorStop, MyCourse, Place } from "@/lib/types";
import { TRAVEL_MIN, cn, formatDuration, formatMin, stopStartTimes } from "@/lib/utils";
import { timeSlotText } from "@/lib/timeRange";
import { courseLegs, formatDistance, moveModeLabel, stayText, type MoveLeg, type MoveMode } from "@/lib/itinerary";

const LETTERS = ["A", "B", "C", "D", "E"];
const SUMMARY_LABELS = ["대표 메뉴", "핵심 장점", "방문 팁"];
const MIN_STAY = 30;
const MAX_STAY = 300;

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

  const adjust = (i: number, delta: number) => {
    const d = stops[i].duration + delta;
    if (d < MIN_STAY || d > MAX_STAY) return;
    navigator.vibrate?.(6);
    setStops(stops.map((s, j) => (j === i ? { ...s, duration: d } : s)));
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

  const detailStop = detailIdx !== null ? stops[detailIdx] : null;
  const detailPlace = detailStop ? detailStop.options[detailStop.selected] : null;
  const swapStop = swapIdx !== null ? stops[swapIdx] : null;

  return (
    <div className="pb-28">
      <SubHeader title={course.title} />

      <CourseMap
        points={stops.map((s) => {
          const p = s.options[s.selected];
          return { emoji: p.emoji, name: p.name, x: p.x, y: p.y };
        })}
      />

      <section className="px-4 pt-4">
        {course.source === "ai" ? (
          <p className="mb-2 flex items-center gap-1 text-xs font-semibold text-primary">
            <Sparkles size={13} /> AI가 카카오맵의 실제 장소로 만든 코스예요
          </p>
        ) : (
          <p className="mb-2 text-xs text-gray-400">목업 데이터로 만든 예시 코스예요</p>
        )}
        {course.summary && <p className="mb-3 text-[15px] font-medium text-gray-800">{course.summary}</p>}
        {course.notices && course.notices.length > 0 && (
          <ul className="mb-3 flex flex-col gap-1 rounded-xl bg-amber-50 px-3 py-2.5 text-xs text-amber-800">
            {course.notices.map((n) => (
              <li key={n} className="flex gap-1.5">
                <TriangleAlert size={13} className="mt-0.5 shrink-0" />
                {n}
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {profile && (
            <span className="rounded-full bg-primary-soft px-2.5 py-1 font-semibold text-primary">
              {profile.emoji} {profile.name}
            </span>
          )}
          <span className="rounded-full bg-gray-100 px-2.5 py-1 text-gray-600">{course.region}</span>
          <span className="rounded-full bg-gray-100 px-2.5 py-1 text-gray-600">{course.day}요일</span>
          <span className="rounded-full bg-gray-100 px-2.5 py-1 text-gray-600">{timeSlotText(course.timeSlot)}</span>
        </div>
        <p className="mt-3 text-sm text-gray-600">
          <b className="text-gray-900">{formatMin(course.startMin)}</b> 출발 · <b className="text-gray-900">{formatMin(endMin)}</b> 마무리
          · 총 {formatDuration(endMin - course.startMin)}
        </p>
        <p className="mt-1 text-xs text-gray-400">
          카드를 <b>길게 눌러 끌면</b> 순서가 바뀌고, −30분 / +30분으로 머무는 시간을 조절할 수 있어요.
        </p>
      </section>

      <ol ref={listRef} className="relative mt-4 flex flex-col px-4">
        {stops.map((s, i) => {
          const p = s.options[s.selected];
          return (
            <li key={s.key} ref={(el) => { itemRefs.current[i] = el; }}>
              {i > 0 &&
                (legs[i - 1] ? (
                  <MoveBadge leg={legs[i - 1]!} />
                ) : (
                  <div className="flex items-center gap-1.5 py-2 pl-12 text-xs text-gray-400">
                    <Footprints size={13} /> 이동 약 {TRAVEL_MIN}분
                  </div>
                ))}
              <div
                role="button"
                tabIndex={0}
                {...bind(i)}
                onClick={() => !shouldIgnoreClick() && setDetailIdx(i)}
                onKeyDown={(e) => e.key === "Enter" && setDetailIdx(i)}
                className={cn(
                  "flex gap-3 rounded-2xl border bg-white p-3 transition-[box-shadow,border-color,transform] duration-150 select-none [-webkit-touch-callout:none]",
                  dragIdx === i
                    ? "border-primary shadow-2xl"
                    : pressIdx === i
                      ? "scale-[0.98] border-primary/40 shadow-md"
                      : "border-gray-100 shadow-sm",
                )}
              >
                <span
                  data-drag-handle
                  aria-label="끌어서 순서 바꾸기"
                  className="-ml-1 flex w-6 cursor-grab touch-none items-center justify-center text-gray-300 active:cursor-grabbing"
                >
                  <GripVertical size={20} />
                </span>
                <MockPhoto place={p} className="h-20 w-20 shrink-0 rounded-xl" emojiSize="text-3xl" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-primary tabular-nums">
                    {formatMin(times[i])} ~ {formatMin(times[i] + s.duration)}
                  </p>
                  <p className="mt-0.5 truncate text-[15px] font-bold">
                    {s.fixed ? "📍 " : ""}
                    {p.name}
                  </p>
                  <p className="truncate text-xs text-gray-400">
                    {p.category} · {formatDuration(s.duration)}
                  </p>
                  {p.real && (
                    <p className="mt-1 text-[11px] leading-snug text-gray-500">
                      ⏱️ {stayText(p, s.duration, times[i])}
                      <span className="text-gray-400"> · 총 {formatDuration(s.duration)}</span>
                    </p>
                  )}
                  {/* 머무는 시간 막대 (±30분에 따라 부드럽게 늘고 줄어듦) */}
                  <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-gray-100">
                    <div
                      className="h-full rounded-full bg-primary/70 transition-[width] duration-300 ease-out"
                      style={{ width: `${(s.duration / MAX_STAY) * 100}%` }}
                    />
                  </div>
                  <HoursLine place={p} day={course.day} start={times[i]} end={times[i] + s.duration} />
                  <div className="mt-2 flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                    <button
                      onClick={() => adjust(i, -30)}
                      disabled={s.duration <= MIN_STAY}
                      aria-label="30분 줄이기"
                      className="flex h-8 items-center gap-0.5 rounded-lg bg-gray-100 px-2.5 text-xs font-semibold text-gray-600 transition active:scale-95 active:bg-gray-200 disabled:opacity-40"
                    >
                      <Minus size={12} />
                      30분
                    </button>
                    <button
                      onClick={() => adjust(i, 30)}
                      disabled={s.duration >= MAX_STAY}
                      aria-label="30분 늘리기"
                      className="flex h-8 items-center gap-0.5 rounded-lg bg-gray-100 px-2.5 text-xs font-semibold text-gray-600 transition active:scale-95 active:bg-gray-200 disabled:opacity-40"
                    >
                      <Plus size={12} />
                      30분
                    </button>
                    {s.fixed ? (
                      <span className="ml-auto text-[11px] text-gray-400">필수 장소</span>
                    ) : (
                      <button
                        onClick={() => setSwapIdx(i)}
                        className="ml-auto flex h-8 items-center gap-1 rounded-lg bg-primary-soft px-2.5 text-xs font-bold text-primary transition active:scale-95"
                      >
                        <RefreshCw size={12} /> 바꾸기
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ol>

      <div className="fixed bottom-0 left-1/2 z-30 w-full max-w-[430px] -translate-x-1/2 border-t border-gray-100 bg-white px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))]">
        {course.published && (
          <Link href={`/community/${course.id}`} className="mb-2 block text-center text-xs font-semibold text-primary">
            {course.verified ? "🏅 인증 코스" : "게시 중인 코스"} · 커뮤니티에서 보기
          </Link>
        )}
        <Link
          href={`/my-courses/${course.id}/publish`}
          className="flex h-14 w-full items-center justify-center rounded-2xl bg-primary text-[16px] font-bold text-white"
        >
          {course.published ? "인증·게시 관리" : "다녀와서 인증하고 게시하기"}
        </Link>
      </div>

      {/* 장소 상세: AI 3줄 요약 */}
      <BottomSheet open={!!detailPlace} onClose={() => setDetailIdx(null)}>
        {detailPlace && detailStop && detailIdx !== null && (
          <div className="px-5 pb-5">
            <MockPhoto place={detailPlace} className="aspect-[16/9] rounded-2xl" emojiSize="text-6xl" />
            <p className="mt-4 text-xs font-semibold text-primary">
              {formatMin(times[detailIdx])} · {detailPlace.category}
              {detailPlace.bestTime && <span className="ml-1 font-normal text-gray-400">· AI 추천 {detailPlace.bestTime}</span>}
            </p>
            <h3 className="mt-0.5 text-xl font-bold">{detailPlace.name}</h3>
            <div className="mt-4 rounded-2xl bg-gray-50 p-4">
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
                className="flex h-12 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#03C75A] font-semibold text-white"
              >
                네이버 지도 보기 <ExternalLink size={15} />
              </a>
              {!detailStop.fixed && (
                <button
                  onClick={() => {
                    setDetailIdx(null);
                    setSwapIdx(detailIdx);
                  }}
                  className="flex h-12 items-center gap-1 rounded-xl bg-gray-100 px-4 font-semibold"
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
                        current ? "border-primary bg-primary-soft" : "border-gray-100 active:bg-gray-50",
                      )}
                    >
                      <MockPhoto place={o} className="h-16 w-16 shrink-0 rounded-xl" emojiSize="text-2xl" />
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-1.5 text-sm font-bold">
                          <span
                            className={cn(
                              "flex h-5 w-5 items-center justify-center rounded-md text-[11px]",
                              current ? "bg-primary text-white" : "bg-gray-900 text-white",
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
                <div className="mt-3 flex items-center justify-between rounded-2xl bg-gray-50 px-4 py-3 text-xs text-gray-600">
                  예비안을 불러오지 못했어요
                  <button
                    onClick={() => app.loadAlternatives(course.id)}
                    className="flex items-center gap-1 rounded-lg bg-primary-soft px-2.5 py-1.5 font-bold text-primary"
                  >
                    <RefreshCw size={12} /> 다시 찾기
                  </button>
                </div>
              ) : (
                <ul className="mt-2.5 flex flex-col gap-2.5" aria-label="예비안을 찾는 중">
                  {[0, 1].map((k) => (
                    <li key={k} className="flex animate-pulse gap-3 rounded-2xl border border-gray-100 p-3">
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

/** 장소 사이 이동 구간 배지: 이동 수단·시간·거리 + 이동 팁 (따릉이·킥보드 추천이면 강조) */
function MoveBadge({ leg }: { leg: MoveLeg }) {
  const Icon = MODE_ICON[leg.mode];
  const micro = /따릉이|킥보드|공유 자전거/.test(leg.moveTip);
  return (
    <div className="flex gap-2 py-2 pl-3">
      <span className="flex w-6 shrink-0 justify-center" aria-hidden>
        <span className="w-px border-l-2 border-dashed border-gray-200" />
      </span>
      <div className={cn("min-w-0 flex-1 rounded-xl px-3 py-2", micro ? "bg-primary-soft" : "bg-gray-50")}>
        <p className="flex items-center gap-1.5 text-xs font-semibold text-gray-800">
          <Icon size={14} className="shrink-0 text-primary" />
          {moveModeLabel(leg.mode)} 약 {leg.estimatedMoveMinutes}분
          <span className="font-normal text-gray-400">· {formatDistance(leg.distanceMeters)}</span>
        </p>
        <p className={cn("mt-0.5 text-[11px] leading-snug", micro ? "font-medium text-primary" : "text-gray-500")}>{leg.moveTip}</p>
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
