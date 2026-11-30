"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { signIn, signOut } from "next-auth/react";
import { INITIAL_COMMENTS } from "@/lib/mock";
import type {
  AuthProviderId,
  Comment,
  FootprintEntry,
  Me,
  GenerateCourseError,
  GenerateCourseRequest,
  GenerateCourseResponse,
  MyCourse,
  TasteProfile,
} from "@/lib/types";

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
  /** AI 서버가 붐벼서 자동 재시도 중일 때 안내 문구 */
  retryNote?: string;
  notify: boolean;
}

/** 서버 로그인 상태 */
interface Session {
  status: "loading" | "guest" | "member" | "error";
  /** 서버에 DB·로그인 키가 다 있는지 */
  configured: boolean;
  missing: string[];
  providers: AuthProviderId[];
  error?: string;
}

interface AppState {
  // 유저 (카카오·네이버 로그인, DB 회원)
  session: Session;
  loggedIn: boolean;
  me: Me | null;
  nickname: string;
  footprints: FootprintEntry[];
  /** 서버에서 회원 정보 다시 읽기 */
  refreshMe: () => Promise<void>;
  setMe: (m: Me) => void;
  updateNickname: (n: string) => Promise<void>;
  acceptTerms: (t: { service: boolean; privacy: boolean; age14: boolean; marketing: boolean }) => Promise<void>;
  login: (provider: AuthProviderId) => void;
  logout: () => void;
  /** 로그인이 필요한 동작을 감쌉니다. 비로그인이면 로그인 시트를 띄웁니다. */
  requireLogin: (fn: () => void) => void;
  loginSheetOpen: boolean;
  closeLoginSheet: () => void;

  // 취향 프로필 (DB)
  profiles: TasteProfile[];
  createProfile: (p: Omit<TasteProfile, "id">) => Promise<TasteProfile>;
  updateProfile: (p: TasteProfile) => Promise<void>;
  deleteProfile: (id: string) => Promise<void>;
  reorderProfiles: (list: TasteProfile[]) => Promise<void>;

  // 내 코스 (DB)
  myCourses: MyCourse[];
  /** 코스를 DB에 저장하고 목록 맨 앞에 추가. 저장된(DB id가 붙은) 코스를 돌려줘요 */
  saveCourse: (c: MyCourse) => Promise<MyCourse>;
  /** 화면은 바로 바꾸고, DB 저장은 잠깐 모았다가 한 번에 (연속 ±30분 클릭 대비) */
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
  /** 진행 중인 생성(자동 재시도 포함) 중단 */
  cancelGeneration: () => void;
  clearGeneration: () => void;

  // 토스트
  toasts: Toast[];
  toast: (message: string, action?: Toast["action"]) => void;

  // 포인트 컬러 미리보기 (확정 전 임시)
  pointColor: PointColor;
  setPointColor: (c: PointColor) => void;
}

const MIN_GENERATE_MS = 3000;
/** AI 과부하 시 자동 재시도: 대기 간격(초)과 전체 한도(약 8분) */
const RETRY_WAITS_SEC = [5, 10, 15, 20, 30, 30, 45, 60];
const RETRY_BUDGET_MS = 8 * 60 * 1000;

/** DB에 저장하는 코스 필드 (isNew 같은 화면용 값은 제외) */
const PERSISTED: (keyof MyCourse)[] = ["pinned", "stops", "title", "startMin"];
const SAVE_DELAY_MS = 600;

/** API 호출: 실패하면 서버가 알려 준 문구로 Error */
async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error || `요청에 실패했어요 (HTTP ${res.status})`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return data as T;
}

interface MeResponse {
  configured: boolean;
  missing: string[];
  providers: AuthProviderId[];
  user: Me | null;
  profiles?: TasteProfile[];
  courses?: MyCourse[];
  footprints?: FootprintEntry[];
}

const Ctx = createContext<AppState | null>(null);

export function useApp() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp must be used inside AppProvider");
  return v;
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session>({ status: "loading", configured: true, missing: [], providers: [] });
  const [me, setMe] = useState<Me | null>(null);
  const [footprints, setFootprints] = useState<FootprintEntry[]>([]);
  const [loginSheetOpen, setLoginSheetOpen] = useState(false);
  const pendingAction = useRef<(() => void) | null>(null);
  const loggedIn = session.status === "member";
  const nickname = me?.nickname ?? "";

  const [profiles, setProfiles] = useState<TasteProfile[]>([]);
  const [myCourses, setMyCourses] = useState<MyCourse[]>([]);
  const coursesRef = useRef<MyCourse[]>([]);
  coursesRef.current = myCourses;
  const saveTimers = useRef<Record<string, { timer: ReturnType<typeof setTimeout>; patch: Partial<MyCourse> }>>({});
  const [liked, setLiked] = useState<Record<string, boolean>>({});
  const [savedExtra, setSavedExtra] = useState<Record<string, number>>({});
  const [comments, setComments] = useState(INITIAL_COMMENTS);
  const [generation, setGeneration] = useState<Generation>({ status: "idle", notify: true });
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [pointColor, setPointColor] = useState<PointColor>("blue");
  const genRun = useRef(0);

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

  const refreshMe = useCallback(async () => {
    try {
      const d = await api<MeResponse>("/api/me");
      setSession({ status: d.user ? "member" : "guest", configured: d.configured, missing: d.missing, providers: d.providers });
      setMe(d.user);
      setProfiles(d.profiles ?? []);
      setMyCourses((prev) => {
        // 화면에서만 쓰는 NEW 표시는 유지
        const isNew = new Set(prev.filter((c) => c.isNew).map((c) => c.id));
        return (d.courses ?? []).map((c) => (isNew.has(c.id) ? { ...c, isNew: true } : c));
      });
      setFootprints(d.footprints ?? []);
    } catch (e) {
      setSession((s) => ({ ...s, status: "error", error: e instanceof Error ? e.message : String(e) }));
    }
  }, []);

  useEffect(() => {
    refreshMe();
  }, [refreshMe]);

  /** 로그인이 풀린 상태(401)면 손님으로 전환 */
  const handleErr = useCallback(
    (e: unknown, fallback: string) => {
      const err = e as Error & { status?: number };
      if (err.status === 401) {
        setSession((s) => ({ ...s, status: "guest" }));
        setMe(null);
        toast("로그인이 풀렸어요. 다시 로그인해 주세요");
      } else toast(err.message || fallback);
    },
    [toast],
  );

  const flushCourse = useCallback(
    async (id: string) => {
      const entry = saveTimers.current[id];
      if (!entry) return;
      delete saveTimers.current[id];
      try {
        await api(`/api/courses/${id}`, "PATCH", entry.patch);
      } catch (e) {
        handleErr(e, "코스를 저장하지 못했어요");
      }
    },
    [handleErr],
  );

  // 창을 닫기 전에 모아 둔 변경을 바로 보내기
  useEffect(() => {
    const onHide = () => {
      for (const [id, entry] of Object.entries(saveTimers.current)) {
        clearTimeout(entry.timer);
        navigator.sendBeacon?.(
          `/api/courses/${id}?beacon=1`,
          new Blob([JSON.stringify(entry.patch)], { type: "application/json" }),
        );
      }
      saveTimers.current = {};
    };
    window.addEventListener("pagehide", onHide);
    return () => window.removeEventListener("pagehide", onHide);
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

  // 소셜 로그인은 카카오/네이버 페이지로 갔다가 돌아와요 (돌아오면 지금 화면으로)
  const login = (provider: AuthProviderId) => {
    pendingAction.current = null;
    signIn(provider, { redirectTo: window.location.pathname + window.location.search });
  };

  const saveCourse = async (c: MyCourse) => {
    const { course } = await api<{ course: MyCourse }>("/api/courses", "POST", { course: c });
    const saved = { ...course, isNew: true };
    setMyCourses((list) => [saved, ...list]);
    return saved;
  };

  const value: AppState = {
    session,
    loggedIn,
    me,
    nickname,
    footprints,
    refreshMe,
    setMe,
    updateNickname: async (n) => {
      const { user } = await api<{ user: Me }>("/api/me", "PATCH", { nickname: n });
      setMe(user);
      // 초대 보상 같은 발자국 변화 반영
      if (!me?.nickname) refreshMe();
    },
    acceptTerms: async (t) => {
      const { user } = await api<{ user: Me }>("/api/me/terms", "POST", t);
      setMe(user);
    },
    login,
    logout: () => {
      signOut({ redirectTo: "/community" });
    },
    requireLogin,
    loginSheetOpen,
    closeLoginSheet: () => {
      pendingAction.current = null;
      setLoginSheetOpen(false);
    },
    profiles,
    createProfile: async (p) => {
      const { profile } = await api<{ profile: TasteProfile }>("/api/profiles", "POST", p);
      setProfiles((list) => [...list, profile]);
      return profile;
    },
    updateProfile: async (p) => {
      const { profile } = await api<{ profile: TasteProfile }>(`/api/profiles/${p.id}`, "PATCH", p);
      setProfiles((list) => list.map((x) => (x.id === p.id ? profile : x)));
    },
    deleteProfile: async (id) => {
      await api(`/api/profiles/${id}`, "DELETE");
      setProfiles((list) => list.filter((x) => x.id !== id));
      setMyCourses((list) => list.map((c) => (c.profileId === id ? { ...c, profileId: undefined } : c)));
    },
    reorderProfiles: async (list) => {
      const before = profiles;
      setProfiles(list);
      try {
        await api("/api/profiles/order", "PUT", { ids: list.map((p) => p.id) });
      } catch (e) {
        setProfiles(before);
        throw e;
      }
    },
    myCourses,
    saveCourse,
    updateMyCourse: (id, patch) => {
      setMyCourses((list) => list.map((c) => (c.id === id ? { ...c, ...patch } : c)));
      const persist: Partial<MyCourse> = {};
      for (const k of PERSISTED) if (k in patch) (persist as Record<string, unknown>)[k] = patch[k];
      if (!Object.keys(persist).length) return;
      const prev = saveTimers.current[id];
      if (prev) clearTimeout(prev.timer);
      const merged = { ...prev?.patch, ...persist };
      saveTimers.current[id] = { patch: merged, timer: setTimeout(() => flushCourse(id), SAVE_DELAY_MS) };
    },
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
      const runId = ++genRun.current;
      const cancelled = () => genRun.current !== runId;
      setGeneration((g) => ({ status: "pending", notify: g.notify }));
      const started = Date.now();
      let attempt = 0;
      try {
        // AI 서버가 붐비면(재시도 가능 에러) 포기하지 않고 간격을 늘려 가며 계속 다시 요청
        for (;;) {
          attempt++;
          let res: Response;
          try {
            res = await fetch("/api/generate-course", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(req),
            });
          } catch {
            throw new Error("서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요");
          }
          if (cancelled()) throw new Error("코스 만들기를 취소했어요");
          const data = (await res.json().catch(() => ({}))) as Partial<GenerateCourseResponse> &
            Partial<GenerateCourseError>;
          if (res.ok && data.course) {
            const wait = MIN_GENERATE_MS - (Date.now() - started);
            if (wait > 0) await new Promise((r) => setTimeout(r, wait));
            if (cancelled()) throw new Error("코스 만들기를 취소했어요");
            // 만든 코스를 바로 DB에 저장 (저장된 코스는 DB id로 바뀌어요)
            let course: MyCourse;
            try {
              course = await saveCourse(data.course);
            } catch (e) {
              throw new Error(`코스는 만들었지만 저장하지 못했어요: ${e instanceof Error ? e.message : e}`);
            }
            if (cancelled()) throw new Error("코스 만들기를 취소했어요");
            setGeneration((g) => ({ ...g, status: "done", courseId: course.id, retryNote: undefined }));
            return course;
          }
          // 504: 서버 함수 시간 초과도 다시 시도할 만한 경우
          const retryable = data.retryable || res.status === 504;
          const elapsed = Date.now() - started;
          if (!retryable || elapsed > RETRY_BUDGET_MS) {
            throw new Error(
              retryable
                ? `${Math.round(elapsed / 60000)}분 동안 ${attempt}번 시도했지만 AI 서버가 계속 붐볐어요. 잠시 뒤 다시 만들어 주세요. (${data.error ?? res.status})`
                : data.error || `코스를 만들지 못했어요 (HTTP ${res.status})`,
            );
          }
          const waitSec = RETRY_WAITS_SEC[Math.min(attempt - 1, RETRY_WAITS_SEC.length - 1)];
          setGeneration((g) => ({
            ...g,
            status: "pending",
            retryNote: `AI 서버가 붐벼서 ${waitSec}초 뒤 다시 시도해요 (${attempt}번째 대기 중)`,
          }));
          await new Promise((r) => setTimeout(r, waitSec * 1000));
          if (cancelled()) throw new Error("코스 만들기를 취소했어요");
          setGeneration((g) => ({ ...g, retryNote: `다시 시도하는 중이에요 (${attempt + 1}번째)` }));
        }
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        if (!cancelled()) setGeneration((g) => ({ status: "error", notify: g.notify, error: message }));
        throw new Error(message);
      }
    },
    cancelGeneration: () => {
      genRun.current++;
      setGeneration((g) => ({ status: "idle", notify: g.notify }));
    },

    clearGeneration: () => setGeneration((g) => ({ status: "idle", notify: g.notify })),
    toasts,
    toast,
    pointColor,
    setPointColor,
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

