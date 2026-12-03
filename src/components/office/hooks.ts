"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/components/AppProvider";
import { DEFAULT_OFFICE_RADIUS, OFFICE_RADII, type OfficeCenter, type OfficeRadius, type WorkplaceDto } from "@/lib/office";

/* ---------- 내 직장 ---------- */

let cached: { userId: string; workplace: WorkplaceDto | null } | null = null;

/** 내 직장 (로그인했을 때만 불러와요). notReady: DB 업그레이드 전 */
export function useWorkplace() {
  const app = useApp();
  const userId = app.me?.id ?? null;
  const [workplace, setWorkplace] = useState<WorkplaceDto | null>(cached && cached.userId === userId ? cached.workplace : null);
  const [loading, setLoading] = useState(!!userId && !(cached && cached.userId === userId));
  const [notReady, setNotReady] = useState(false);

  useEffect(() => {
    if (!userId) {
      setWorkplace(null);
      setLoading(false);
      return;
    }
    if (cached && cached.userId === userId) {
      setWorkplace(cached.workplace);
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    api<{ workplace: WorkplaceDto | null }>("/api/office/workplace")
      .then((d) => {
        cached = { userId, workplace: d.workplace };
        if (alive) setWorkplace(d.workplace);
      })
      .catch((e: Error & { code?: string }) => {
        if (alive && e.code === "OFFICE_NOT_READY") setNotReady(true);
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [userId]);

  const save = useCallback(
    async (input: { placeName: string; companyName: string; showCompany: boolean; x: number; y: number }) => {
      const d = await api<{ workplace: WorkplaceDto }>("/api/office/workplace", "PUT", input);
      if (userId) cached = { userId, workplace: d.workplace };
      setWorkplace(d.workplace);
      return d.workplace;
    },
    [userId],
  );
  const remove = useCallback(async () => {
    await api("/api/office/workplace", "DELETE");
    if (userId) cached = { userId, workplace: null };
    setWorkplace(null);
  }, [userId]);

  return { workplace, loading, notReady, save, remove };
}

/* ---------- 어디 근처를 볼지 ---------- */

const CENTER_KEY = "mamdaero:office-center:v1";

interface Stored {
  center: OfficeCenter | null;
  radius: OfficeRadius;
  /** [전체 보기]를 골랐으면 true (내 직장으로 자동으로 돌아가지 않아요) */
  all?: boolean;
}

function readStored(): Stored {
  try {
    const raw = localStorage.getItem(CENTER_KEY);
    if (raw) {
      const s = JSON.parse(raw) as Partial<Stored>;
      const c = s.center;
      const center =
        c && typeof c.x === "number" && typeof c.y === "number" && typeof c.name === "string" && ["workplace", "here", "area"].includes(c.source) ? c : null;
      const radius = OFFICE_RADII.includes(s.radius as OfficeRadius) ? (s.radius as OfficeRadius) : DEFAULT_OFFICE_RADIUS;
      return { center, radius, all: !center && s.all === true };
    }
  } catch {}
  return { center: null, radius: DEFAULT_OFFICE_RADIUS, all: false };
}

/**
 * 기준 위치와 반경 (이 기기에 기억). 처음이면 내 직장, 없으면 고르기 전 상태(null).
 * [전체 보기]를 고르면 center null + all true (전국, 내 직장으로 자동으로 돌아가지 않아요).
 * 내 직장을 바꾸면 '내 직장' 기준도 새 위치로 따라가요.
 */
export function useOfficeCenter(workplace: WorkplaceDto | null, workplaceLoading: boolean) {
  const [ready, setReady] = useState(false);
  const [center, setCenterState] = useState<OfficeCenter | null>(null);
  const [radius, setRadiusState] = useState<OfficeRadius>(DEFAULT_OFFICE_RADIUS);
  const [all, setAll] = useState(false);

  useEffect(() => {
    const s = readStored();
    setCenterState(s.center);
    setRadiusState(s.radius);
    setAll(!!s.all);
    setReady(true);
  }, []);

  const persist = (c: OfficeCenter | null, r: OfficeRadius, isAll = all) => {
    try {
      localStorage.setItem(CENTER_KEY, JSON.stringify({ center: c, radius: r, all: !c && isAll }));
    } catch {}
  };

  // 처음 열 때 기준이 없으면 내 직장으로('전체 보기'를 고른 게 아니면), '내 직장' 기준이면 최신 직장 위치로
  useEffect(() => {
    if (!ready || workplaceLoading || all) return;
    setCenterState((cur) => {
      let next = cur;
      if (workplace && (!cur || cur.source === "workplace")) next = { source: "workplace", name: workplace.areaName, x: workplace.x, y: workplace.y };
      else if (!workplace && cur?.source === "workplace") next = null;
      if (next !== cur) persist(next, radius);
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, workplaceLoading, workplace?.x, workplace?.y, workplace?.areaName]);

  /** null이면 [전체 보기] */
  const setCenter = (c: OfficeCenter | null) => {
    setCenterState(c);
    setAll(!c);
    persist(c, radius, !c);
  };
  const setRadius = (r: OfficeRadius) => {
    setRadiusState(r);
    persist(center, r);
  };
  return { ready, center, radius, all, setCenter, setRadius };
}

/** 기준 위치·반경을 API 주소 뒤에 붙일 쿼리로 */
export function centerQuery(center: OfficeCenter | null, radius: number) {
  return center ? `x=${center.x}&y=${center.y}&r=${radius}` : "";
}
