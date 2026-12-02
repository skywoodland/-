"use client";

import { useState } from "react";
import { useApp } from "@/components/AppProvider";
import { Modal } from "@/components/ui";

/**
 * 코스 삭제 확인 팝업 ([취소]·[삭제하기]). 확인하면 DB에서 지우고 내 코스 목록을 바로 갱신해요.
 * 코스는 로그인한 회원만 만들 수 있고 DB에만 저장돼서, 따로 지울 로컬 저장본은 없어요.
 */
export function DeleteCourseModal({
  courseId,
  onClose,
  onDeleted,
}: {
  /** 지울 코스 id (null이면 닫힘) */
  courseId: string | null;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  const app = useApp();
  const [busy, setBusy] = useState(false);
  const course = app.myCourses.find((c) => c.id === courseId);

  const confirm = async () => {
    if (!course) return;
    setBusy(true);
    try {
      await app.deleteCourse(course.id);
      app.toast(`'${course.title}' 코스를 삭제했어요`);
      onClose();
      onDeleted?.();
    } catch (e) {
      app.toast(e instanceof Error ? e.message : "코스를 삭제하지 못했어요");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={!!course} onClose={() => !busy && onClose()}>
      {course && (
        <>
          <p className="text-center text-lg font-bold">이 코스를 정말 삭제할까요?</p>
          <p className="mt-2 text-center text-sm break-keep text-gray-500">
            &apos;{course.title}&apos;
            {course.published ? " · 커뮤니티 게시글과 인증 사진도 함께 사라져요" : ""}
          </p>
          <div className="mt-5 flex gap-2">
            <button onClick={onClose} disabled={busy} className="h-12 flex-1 rounded-2xl bg-sand font-semibold text-gray-600">
              취소
            </button>
            <button onClick={confirm} disabled={busy} className="h-12 flex-1 rounded-2xl bg-primary font-bold text-white active:bg-primary-strong disabled:opacity-50">
              {busy ? "삭제 중…" : "삭제하기"}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
