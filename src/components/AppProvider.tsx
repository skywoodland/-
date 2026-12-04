"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { signIn, signOut } from "next-auth/react";
import { api } from "@/lib/api";
import { stopStartTimes } from "@/lib/utils";
import { ALT_COUNT } from "@/lib/types";
import type {
  AlternativesRequest,
  AlternativesResponse,
  AuthProviderId,
  FootprintEntry,
  Me,
  GenerateCourseError,
  GenerateCourseRequest,
  GenerateCourseResponse,
  MyCourse,
  ProfileInput,
  TasteProfile,
} from "@/lib/types";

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
  createProfile: (p: ProfileInput) => Promise<TasteProfile>;
  updateProfile: (id: string, p: ProfileInput) => Promise<TasteProfile>;
  deleteProfile: (id: string) => Promise<void>;
  reorderProfiles: (list: TasteProfile[]) => Promise<void>;

  // 내 코스 (DB)
  myCourses: MyCourse[];
  /** 코스를 DB에 저장하고 목록 맨 앞에 추가. 저장된(DB id가 붙은) 코스를 돌려줘요 */
  saveCourse: (c: MyCourse) => Promise<MyCourse>;
  /** 화면은 바로 바꾸고, DB 저장은 잠깐 모았다가 한 번에 (연속 ±30분 클릭 대비) */
  updateMyCourse: (id: string, patch: Partial<MyCourse>) => void;
  /** 코스별 저장 상태 (화면의 '저장 중…/저장됨' 표시용, 없으면 바뀐 것 없음) */
  saveStatus: Record<string, "saving" | "saved" | "error">;
  /** 코스별 예비안 찾기 상태 (없으면 아직 시작 전) */
  altStatus: Record<string, "loading" | "done" | "error">;
  /** 아직 예비안이 없는 장소들의 B~E를 백그라운드로 찾아 붙이기 */
  /** extraExclude: [새 후보 받기]처럼 방금 보여 준 후보는 빼고 찾을 때 */
  loadAlternatives: (courseId: string, given?: MyCourse, extraExclude?: string[]) => Promise<void>;

  /** 내 코스 삭제 (DB에서도 지워요) */
  deleteCourse: (id: string) => Promise<void>;

  /** 커뮤니티 코스를 내 보관함으로 복사 (리믹스) */
  /** 복사해서 담기 (게시 전 코스는 공유 링크 서명 s가 필요해요) */
  remixCourse: (communityId: string, s?: string | null) => Promise<MyCourse>;
  /** 함께 보기: 공유 링크로 연 코스를 원본 그대로 내 코스 목록에 (주인이 허락하면 같이 편집) */
  joinCourse: (courseId: string, s?: string | null) => Promise<MyCourse>;
  /** 서버에서 코스 하나 다시 읽기 (다른 사람이 함께 편집했을 때). 저장 대기 중이면 건너뛰어요 */
  refreshCourse: (courseId: string) => Promise<void>;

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
}

const MIN_GENERATE_MS = 3000;
/** AI 과부하 시 자동 재시도: 대기 간격(초)과 전체 한도(약 8분) */
const RETRY_WAITS_SEC = [5, 10, 15, 20, 30, 30, 45, 60];
const RETRY_BUDGET_MS = 8 * 60 * 1000;

/** DB에 저장하는 코스 필드 (isNew 같은 화면용 값은 제외) */
const PERSISTED: (keyof MyCourse)[] = ["pinned", "stops", "title", "startMin", "day"];
const SAVE_DELAY_MS = 600;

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
  /** 서버로 보내는 중인 코스 (그동안 다시 읽으면 내 변경 전 값이 올 수 있어요) */
  const flushing = useRef(new Set<string>());
  const [generation, setGeneration] = useState<Generation>({ status: "idle", notify: true });
  const [toasts, setToasts] = useState<Toast[]>([]);
  const genRun = useRef(0);
  const [saveStatus, setSaveStatus] = useState<Record<string, "saving" | "saved" | "error">>({});
  const [altStatus, setAltStatus] = useState<Record<string, "loading" | "done" | "error">>({});
  const altInflight = useRef(new Set<string>());
  const altAgain = useRef(new Set<string>());

  /** action(예: 되돌리기)이 있는 토스트는 새로 뜨면 이전 action 토스트를 대신하고, 버튼을 누르면 바로 닫혀요 */
  const toast = useCallback<AppState["toast"]>((message, action) => {
    const id = Date.now() + Math.random();
    const close = () => setToasts((t) => t.filter((x) => x.id !== id));
    const act = action && {
      label: action.label,
      onClick: () => {
        close();
        action.onClick();
      },
    };
    // 되돌리기 토스트는 마지막 것 하나만 (여러 개 쌓이면 무엇을 되돌리는지 헷갈려요)
    setToasts((t) => [...(act ? t.filter((x) => !x.action) : t), { id, message, action: act }]);
    setTimeout(close, Math.max(act ? 5000 : 2800, message.length * 70));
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
        // 아직 서버로 보내는 중인 코스는 화면의 최신 값을 지켜요 (다시 읽는 사이 내 변경이 사라지지 않게)
        const local = new Map(prev.map((c) => [c.id, c]));
        return (d.courses ?? []).map((c) => {
          const mine = local.get(c.id);
          if (mine && (saveTimers.current[c.id] || flushing.current.has(c.id))) return { ...mine, shared: c.shared };
          return isNew.has(c.id) ? { ...c, isNew: true } : c;
        });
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
      flushing.current.add(id);
      try {
        await api(`/api/courses/${id}`, "PATCH", entry.patch);
        // 보내는 사이 또 바뀌었으면 계속 '저장 중'
        if (!saveTimers.current[id]) setSaveStatus((m) => ({ ...m, [id]: "saved" }));
      } catch (e) {
        setSaveStatus((m) => ({ ...m, [id]: "error" }));
        handleErr(e, "코스를 저장하지 못했어요");
      } finally {
        flushing.current.delete(id);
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

  const updateMyCourse = (id: string, patch: Partial<MyCourse>) => {
    setMyCourses((list) => list.map((c) => (c.id === id ? { ...c, ...patch } : c)));
    // 같은 렌더 안에서 이어서 읽어도 최신 값이 보이게
    coursesRef.current = coursesRef.current.map((c) => (c.id === id ? { ...c, ...patch } : c));
    const persist: Partial<MyCourse> = {};
    for (const k of PERSISTED) if (k in patch) (persist as Record<string, unknown>)[k] = patch[k];
    if (!Object.keys(persist).length) return;
    const prev = saveTimers.current[id];
    if (prev) clearTimeout(prev.timer);
    const merged = { ...prev?.patch, ...persist };
    setSaveStatus((m) => (m[id] === "saving" ? m : { ...m, [id]: "saving" }));
    saveTimers.current[id] = { patch: merged, timer: setTimeout(() => flushCourse(id), SAVE_DELAY_MS) };
  };

  /**
   * 예비안 B~E를 백그라운드로 찾아서 코스에 붙여요.
   * 받는 사이 순서·시간을 바꿔도 되도록, 응답이 오면 그때의 최신 코스에 장소 key로 합쳐요.
   */
  const loadAlternatives = async (courseId: string, given?: MyCourse, extraExclude: string[] = []) => {
    if (altInflight.current.has(courseId)) {
      // 찾는 중에 또 부르면 (다른 장소의 새 후보 등) 끝난 뒤 한 번 더 찾아요
      altAgain.current.add(courseId);
      return;
    }
    const course = given ?? coursesRef.current.find((c) => c.id === courseId);
    if (!course) return;
    const times = stopStartTimes(course.startMin, course.stops);
    const pending = course.stops
      .map((s, i) => ({ s, i }))
      .filter(({ s }) => s.altsPending && !s.fixed);
    if (!pending.length) return;

    altInflight.current.add(courseId);
    setAltStatus((m) => ({ ...m, [courseId]: "loading" }));
    try {
      const body: AlternativesRequest = {
        profileId: course.profileId,
        day: course.day,
        // 지금 코스의 모든 후보 + 이미 보여 줬거나 월드컵에서 떨어진 곳은 다시 내놓지 않아요
        excludeIds: [
          ...new Set([
            ...course.stops.flatMap((s) => s.options.map((o) => o.id)),
            ...course.stops.flatMap((s) => s.seenIds ?? []),
            ...extraExclude,
          ]),
        ].slice(0, 400),
        stops: pending.map(({ s, i }) => {
          const p = s.options[s.selected];
          return {
            key: s.key,
            place: { id: p.id, name: p.name, category: p.category, kind: p.kind, slotType: p.slotType, x: p.x, y: p.y },
            start: times[i],
            end: times[i] + s.duration,
          };
        }),
      };
      const { alternatives } = await api<AlternativesResponse>("/api/alternatives", "POST", body);
      const latest = coursesRef.current.find((c) => c.id === courseId);
      if (latest) {
        const stops = latest.stops.map((s) => {
          if (!s.altsPending || !(s.key in alternatives)) return s;
          const have = new Set(s.options.map((o) => o.id));
          const extra = alternatives[s.key].filter((o) => !have.has(o.id));
          const next = { ...s, options: [...s.options, ...extra].slice(0, 1 + ALT_COUNT) };
          delete next.altsPending;
          return next;
        });
        updateMyCourse(courseId, { stops });
      }
      setAltStatus((m) => ({ ...m, [courseId]: "done" }));
    } catch (e) {
      console.warn("[alternatives]", e);
      setAltStatus((m) => ({ ...m, [courseId]: "error" }));
    } finally {
      altInflight.current.delete(courseId);
      if (altAgain.current.delete(courseId)) loadAlternatives(courseId);
    }
  };

  const saveCourse = async (c: MyCourse) => {
    const { course, inviteReward } = await api<{ course: MyCourse; inviteReward?: number }>("/api/courses", "POST", { course: c });
    const saved = { ...course, isNew: true };
    setMyCourses((list) => [saved, ...list]);
    if (inviteReward) {
      toast(`🎉 친구 초대 보상으로 발자국 ${inviteReward}개를 받았어요`);
      refreshMe();
    }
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
    updateProfile: async (id, p) => {
      const { profile } = await api<{ profile: TasteProfile }>(`/api/profiles/${id}`, "PATCH", p);
      setProfiles((list) => list.map((x) => (x.id === id ? profile : x)));
      return profile;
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
    updateMyCourse,
    saveStatus,
    altStatus,
    loadAlternatives,
    deleteCourse: async (id) => {
      // 저장 대기 중인 변경은 버려요 (지운 코스를 다시 저장하지 않게)
      const pending = saveTimers.current[id];
      if (pending) clearTimeout(pending.timer);
      delete saveTimers.current[id];
      await api(`/api/courses/${id}`, "DELETE");
      setMyCourses((list) => list.filter((c) => c.id !== id));
      coursesRef.current = coursesRef.current.filter((c) => c.id !== id);
    },
    remixCourse: async (communityId, s) => {
      const { course } = await api<{ course: MyCourse }>(`/api/community/${communityId}/remix`, "POST", { s: s ?? undefined });
      const saved = { ...course, isNew: true };
      setMyCourses((list) => [saved, ...list]);
      return saved;
    },
    joinCourse: async (courseId, s) => {
      const { course } = await api<{ course: MyCourse }>(`/api/community/${courseId}/join`, "POST", { s: s ?? undefined });
      setMyCourses((list) => [course, ...list.filter((c) => c.id !== course.id)]);
      coursesRef.current = [course, ...coursesRef.current.filter((c) => c.id !== course.id)];
      return course;
    },
    refreshCourse: async (courseId) => {
      if (saveTimers.current[courseId] || flushing.current.has(courseId)) return;
      try {
        const { course } = await api<{ course: MyCourse }>(`/api/courses/${courseId}`);
        // 받는 사이에 내가 고쳤으면 내 변경을 지켜요
        if (saveTimers.current[courseId] || flushing.current.has(courseId)) return;
        const merge = (c: MyCourse) => (c.id === courseId ? { ...course, isNew: c.isNew } : c);
        setMyCourses((list) => list.map(merge));
        coursesRef.current = coursesRef.current.map(merge);
      } catch {
        /* 다음에 다시 */
      }
    },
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
            // 코스는 바로 보여 주고, 예비안은 뒤에서 찾아 붙여요
            void loadAlternatives(course.id, course);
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
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

