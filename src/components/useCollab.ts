"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/components/AppProvider";
import type { CollabState, CollabVotes } from "@/lib/types";

/** 함께 보는 코스를 열어 둔 동안 다른 사람의 편집·투표를 가져오는 간격 */
const POLL_MS = 15_000;

/**
 * 코스 편집 화면의 함께 보기 상태: 설정·사람·활동·투표.
 * 함께 보는 코스(shared)면 화면이 보이는 동안 15초마다 다시 읽고, 다른 사람이 고쳤으면 코스도 새로 받아요.
 */
export function useCollab(courseId: string, shared: boolean) {
  const app = useApp();
  const [state, setState] = useState<CollabState | null>(null);
  const lastUpdated = useRef<string | null>(null);
  const [voteBusy, setVoteBusy] = useState<string | null>(null);

  const load = useCallback(
    async (seen = false) => {
      try {
        const s = await api<CollabState>(`/api/courses/${courseId}/collab${seen ? "?seen=1" : ""}`);
        setState(s);
        // 처음 읽은 뒤로 서버 코스가 바뀌었으면 (다른 사람이 고침) 코스를 다시 받아요
        if (lastUpdated.current && lastUpdated.current !== s.updatedAt) await app.refreshCourse(courseId);
        lastUpdated.current = s.updatedAt;
        return s;
      } catch {
        return null;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [courseId],
  );

  useEffect(() => {
    lastUpdated.current = null;
    load(shared);
    if (!shared) return;
    const tick = () => {
      if (document.visibilityState === "visible") load(false);
    };
    const t = setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [courseId, shared, load]);

  /** 내가 저장하면 서버 시각이 바뀌니, 내 저장 때문에 다시 받지 않도록 기준을 옮겨요 */
  const saveStatus = app.saveStatus[courseId];
  useEffect(() => {
    if (saveStatus !== "saved" || !shared) return;
    api<CollabState>(`/api/courses/${courseId}/collab`)
      .then((s) => {
        lastUpdated.current = s.updatedAt;
        setState(s);
      })
      .catch(() => {});
  }, [saveStatus, shared, courseId]);

  const change = async (patch: { linkRole?: "view" | "edit"; allowVotes?: boolean; notify?: boolean; removeUserId?: string }) => {
    try {
      const s = await api<CollabState>(`/api/courses/${courseId}/collab`, "PATCH", patch);
      setState(s);
      if (patch.linkRole) app.toast(patch.linkRole === "edit" ? "링크를 받은 사람도 함께 편집할 수 있어요" : "링크를 받은 사람은 보기·투표만 할 수 있어요");
      else if (patch.notify !== undefined) app.toast(patch.notify ? "알림을 켰어요" : "알림을 껐어요");
      else if (patch.removeUserId) app.toast("함께 보기에서 내보냈어요");
      app.refreshMe();
    } catch (e) {
      app.toast(e instanceof Error ? e.message : "설정을 바꾸지 못했어요");
    }
  };

  const vote = async (stopKey: string, value: 1 | -1 | 0) => {
    if (voteBusy) return;
    setVoteBusy(stopKey);
    try {
      const r = await api<{ votes: CollabVotes }>(`/api/community/${courseId}/vote`, "POST", { stopKey, value });
      setState((s) => (s ? { ...s, votes: r.votes } : s));
    } catch (e) {
      app.toast(e instanceof Error ? e.message : "투표하지 못했어요");
    } finally {
      setVoteBusy(null);
    }
  };

  const unread = state?.activity.filter((a) => a.unread).length ?? 0;
  return { state, load, change, vote, voteBusy, unread };
}
