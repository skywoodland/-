"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { INITIAL_COMMENTS, INITIAL_MY_COURSES, INITIAL_PROFILES } from "@/lib/mock";
import type { Comment, GenerateCourseRequest, GenerateCourseResponse, MyCourse, TasteProfile } from "@/lib/types";

type PointColor = "blue" | "coral";

interface Toast {
  id: number;
  message: string;
  action?: { label: string; onClick: () => void };
}

interface Generation {
  status: "idle" | "pending" | "done" | "error";
  courseId?: string;
  /** 실패 사유 (서버가 알려 준 그대로) */
  error?: string;
  notify: boolean;
}

interface AppState {
  // 유저 (목업 로그인)
  loggedIn: boolean;
  nickname: string;
  setNickname: (n: string) => void;
  login: () => void;
  logout: () => void;
  /** 로그인이 필요한 동작을 감쌉니다. 비로그인이면 로그인 시트를 띄웁니다. */
  requireLogin: (fn: () => void) => void;
  loginSheetOpen: boolean;
  closeLoginSheet: () => void;

  // 취향 프로필
  profiles: TasteProfile[];
  setProfiles: (p: TasteProfile[]) => void;

  // 내 코스
  myCourses: MyCourse[];
  addMyCourse: (c: MyCourse) => void;
  updateMyCourse: (id: string, patch: Partial<MyCourse>) => void;

  // 커뮤니티 반응
  liked: Record<string, boolean>;
  toggleLike: (id: string) => void;
  savedExtra: Record<string, number>;
  markSaved: (id: string) => void;
  comments: Record<string, Comment[]>;
  addComment: (courseId: string, text: string) => void;

  // 코스 생성
  generation: Generation;
  setNotify: (v: boolean) => void;
  /** /api/generate-course 호출. 완료되면 내 코스에 추가하고 status=done */
  generateCourse: (req: GenerateCourseRequest) => Promise<MyCourse>;
  clearGeneration: () => void;

  // 토스트
  toasts: Toast[];
  toast: (message: string, action?: Toast["action"]) => void;

  // 포인트 컬러 미리보기 (확정 전 임시)
  pointColor: PointColor;
  setPointColor: (c: PointColor) => void;
}

const MIN_GENERATE_MS = 3000;

const Ctx = createContext<AppState | null>(null);

export function useApp() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp must be used inside AppProvider");
  return v;
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [loggedIn, setLoggedIn] = useState(true);
  const [nickname, setNickname] = useState("느긋한여행자");
  const [loginSheetOpen, setLoginSheetOpen] = useState(false);
  const pendingAction = useRef<(() => void) | null>(null);

  const [profiles, setProfiles] = useState(INITIAL_PROFILES);
  const [myCourses, setMyCourses] = useState(INITIAL_MY_COURSES);
  const [liked, setLiked] = useState<Record<string, boolean>>({});
  const [savedExtra, setSavedExtra] = useState<Record<string, number>>({});
  const [comments, setComments] = useState(INITIAL_COMMENTS);
  const [generation, setGeneration] = useState<Generation>({ status: "idle", notify: true });
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [pointColor, setPointColor] = useState<PointColor>("blue");

  // 포인트 컬러 미리보기는 새로고침해도 유지 (기기별 편의 설정)
  useEffect(() => {
    try {
      const saved = localStorage.getItem("mamdaero:point");
      if (saved === "blue" || saved === "coral") setPointColor(saved);
    } catch {}
  }, []);
  useEffect(() => {
    document.documentElement.dataset.point = pointColor;
    try {
      localStorage.setItem("mamdaero:point", pointColor);
    } catch {}
  }, [pointColor]);

  const toast = useCallback<AppState["toast"]>((message, action) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, message, action }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), Math.max(2800, message.length * 70));
  }, []);

  const requireLogin = useCallback(
    (fn: () => void) => {
      if (loggedIn) fn();
      else {
        pendingAction.current = fn;
        setLoginSheetOpen(true);
      }
    },
    [loggedIn],
  );

  const login = () => {
    setLoggedIn(true);
    setLoginSheetOpen(false);
    const fn = pendingAction.current;
    pendingAction.current = null;
    if (fn) setTimeout(fn, 0);
  };

  const value: AppState = {
    loggedIn,
    nickname,
    setNickname,
    login,
    logout: () => setLoggedIn(false),
    requireLogin,
    loginSheetOpen,
    closeLoginSheet: () => {
      pendingAction.current = null;
      setLoginSheetOpen(false);
    },
    profiles,
    setProfiles,
    myCourses,
    addMyCourse: (c) => setMyCourses((list) => [c, ...list]),
    updateMyCourse: (id, patch) =>
      setMyCourses((list) => list.map((c) => (c.id === id ? { ...c, ...patch } : c))),
    liked,
    toggleLike: (id) => setLiked((l) => ({ ...l, [id]: !l[id] })),
    savedExtra,
    markSaved: (id) => setSavedExtra((s) => ({ ...s, [id]: (s[id] ?? 0) + 1 })),
    comments,
    addComment: (courseId, text) =>
      setComments((all) => ({
        ...all,
        [courseId]: [...(all[courseId] ?? []), { id: String(Date.now()), nickname, text, ago: "방금" }],
      })),
    generation,
    setNotify: (v) => setGeneration((g) => ({ ...g, notify: v })),
    generateCourse: async (req) => {
      setGeneration((g) => ({ status: "pending", notify: g.notify }));
      const started = Date.now();
      try {
        const res = await fetch("/api/generate-course", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(req),
        });
        const data = (await res.json().catch(() => ({}))) as Partial<GenerateCourseResponse> & { error?: string };
        if (!res.ok || !data.course) throw new Error(data.error || `코스를 만들지 못했어요 (HTTP ${res.status})`);
        // 너무 빨리 끝나도 생성 모달·배너 흐름이 보이도록 최소 3초
        const wait = MIN_GENERATE_MS - (Date.now() - started);
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
        const course = data.course;
        setMyCourses((list) => [course, ...list]);
        setGeneration((g) => ({ ...g, status: "done", courseId: course.id }));
        return course;
      } catch (e) {
        const message =
          e instanceof TypeError ? "서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요" : e instanceof Error ? e.message : String(e);
        setGeneration((g) => ({ status: "error", notify: g.notify, error: message }));
        throw new Error(message);
      }
    },
    clearGeneration: () => setGeneration((g) => ({ status: "idle", notify: g.notify })),
    toasts,
    toast,
    pointColor,
    setPointColor,
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

