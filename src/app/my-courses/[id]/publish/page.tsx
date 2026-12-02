"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Camera, Check, Hash, Loader2, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { BottomSheet, SubHeader, Switch } from "@/components/ui";
import { TagPin } from "@/components/PhotoTags";
import { api } from "@/lib/api";
import { BOOKING_PROVIDERS, isLodging, validBookingUrl } from "@/lib/booking";
import { chipLabels } from "@/lib/taste";
import type { BookingProvider, CourseDetail, MyCourse, Place, StoredTag } from "@/lib/types";
import { uploadPhoto } from "@/lib/upload";
import { cn } from "@/lib/utils";

const MAX_TAGS = 8;

interface Draft {
  photoUrl?: string;
  tags: StoredTag[];
  bookingProvider?: BookingProvider;
  bookingUrl?: string;
  uploading?: boolean;
}

export default function PublishPage() {
  const { id } = useParams<{ id: string }>();
  const app = useApp();
  const course = app.myCourses.find((c) => c.id === id);
  if (!course) {
    return (
      <div>
        <SubHeader title="인증하고 게시하기" />
        <p className="py-24 text-center text-gray-400">
          {app.session.status === "loading" ? "불러오는 중이에요…" : "코스를 찾을 수 없어요."}
        </p>
      </div>
    );
  }
  return <PublishForm course={course} />;
}

function PublishForm({ course }: { course: MyCourse }) {
  const app = useApp();
  const router = useRouter();
  const places: Place[] = course.stops.map((s) => s.options[s.selected]);
  const profile = app.profiles.find((p) => p.id === course.profileId);
  const [drafts, setDrafts] = useState<Draft[]>(() => places.map(() => ({ tags: [] })));
  const [showTaste, setShowTaste] = useState(course.showTasteCards ?? true);
  const [agreed, setAgreed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [openTag, setOpenTag] = useState<string | null>(null);
  /** 태그 추가 중: 어느 사진의 어디를 눌렀는지 */
  const [pending, setPending] = useState<{ stop: number; x: number; y: number } | null>(null);

  // 이미 게시·인증한 코스면 올린 사진과 태그를 불러와요
  useEffect(() => {
    api<{ course: CourseDetail }>(`/api/community/${course.id}`)
      .then(({ course: d }) => {
        setShowTaste(d.showTasteCards);
        setDrafts((prev) =>
          prev.map((p, i) => {
            const ph = d.photos.find((x) => x.stopIndex === i && x.placeId === places[i].id);
            return ph ? { photoUrl: ph.photoUrl, tags: ph.tags, bookingProvider: ph.bookingProvider, bookingUrl: ph.bookingUrl } : p;
          }),
        );
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [course.id]);

  const patch = (i: number, p: Partial<Draft>) => setDrafts((d) => d.map((x, j) => (j === i ? { ...x, ...p } : x)));

  const pick = async (i: number, file: File | undefined) => {
    if (!file) return;
    patch(i, { uploading: true });
    try {
      const url = await uploadPhoto(file, course.id);
      // 사진을 바꾸면 이전 사진의 태그는 위치가 안 맞으니 지워요
      patch(i, { photoUrl: url, tags: [], uploading: false });
    } catch (e) {
      patch(i, { uploading: false });
      app.toast(e instanceof Error ? e.message : "사진을 올리지 못했어요");
    }
  };

  const photoCount = drafts.filter((d) => d.photoUrl).length;
  const allPhotos = photoCount === places.length;
  const uploading = drafts.some((d) => d.uploading);
  const bookingError = drafts.some((d, i) => isLodging(places[i].category) && d.bookingProvider && d.bookingUrl && !validBookingUrl(d.bookingProvider, d.bookingUrl));
  const canSubmit = loaded && !busy && !uploading && !bookingError && (photoCount === 0 || agreed);

  const submit = async () => {
    setBusy(true);
    try {
      const r = await api<{ course: MyCourse; reward: number; rewardNote?: string }>(`/api/courses/${course.id}/publish`, "POST", {
        showTasteCards: showTaste,
        agreed,
        photos: drafts.flatMap((d, i) =>
          d.photoUrl
            ? [{ stopIndex: i, photoUrl: d.photoUrl, tags: d.tags, bookingProvider: d.bookingUrl ? d.bookingProvider : undefined, bookingUrl: d.bookingUrl || undefined }]
            : [],
        ),
      });
      app.updateMyCourse(course.id, {
        published: true,
        verified: r.course.verified,
        coverPhotoUrl: r.course.coverPhotoUrl,
        showTasteCards: r.course.showTasteCards,
      });
      if (r.reward) {
        app.toast(`🏅 인증 완료! 발자국 ${r.reward}개를 받았어요`);
        app.refreshMe();
      } else app.toast(r.rewardNote ?? (r.course.verified ? "인증 내용을 저장했어요" : "커뮤니티에 게시했어요"));
      // 모든 장소 인증을 마쳤으면 그림 지도 스타일 고르기 창을 바로 띄워요
      router.replace(`/community/${course.id}${r.course.verified ? "?art=1" : ""}`);
    } catch (e) {
      app.toast(e instanceof Error ? e.message : "게시하지 못했어요");
      setBusy(false);
    }
  };

  const unpublish = async () => {
    setBusy(true);
    try {
      await api(`/api/courses/${course.id}/publish`, "DELETE");
      app.updateMyCourse(course.id, { published: false });
      app.toast("게시를 취소했어요. 이제 나만 볼 수 있어요");
      router.back();
    } catch (e) {
      app.toast(e instanceof Error ? e.message : "게시를 취소하지 못했어요");
      setBusy(false);
    }
  };

  return (
    <div className="pb-64" onClick={() => setOpenTag(null)}>
      <SubHeader title="인증하고 게시하기" />
      <div className="px-4 pt-4">
        <h1 className="text-lg font-extrabold">{course.title}</h1>
        <p className="mt-1 text-sm leading-relaxed text-gray-500">
          장소마다 직접 찍은 대표 사진을 1장씩 올려 주세요. 모든 장소에 사진이 있으면 <b className="text-primary">🏅 인증 코스</b>가 되고,
          하루 한 번 <b className="text-primary">발자국 3개</b>를 받아요.
        </p>
        <p className="mt-2 text-xs text-gray-400">
          사진 {photoCount}/{places.length}장 · 사진을 누르면 그 위치에 태그를 달 수 있어요
        </p>
      </div>

      <ol className="mt-4 flex flex-col gap-6 px-4">
        {places.map((p, i) => {
          const d = drafts[i];
          const lodging = isLodging(p.category);
          return (
            <li key={`${p.id}-${i}`}>
              <p className="mb-2 flex items-center gap-2 text-[15px] font-bold">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-xs text-white">{i + 1}</span>
                <span className="truncate">{p.name}</span>
                <span className="shrink-0 text-xs font-normal text-gray-400">{p.category.split(" > ").pop()}</span>
                {d.photoUrl && <Check size={16} className="ml-auto shrink-0 text-primary" />}
              </p>

              {d.photoUrl ? (
                <>
                  <div
                    className="relative aspect-square cursor-crosshair overflow-hidden rounded-2xl bg-gray-100"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (openTag) return setOpenTag(null);
                      if (d.tags.length >= MAX_TAGS) return app.toast(`태그는 사진마다 ${MAX_TAGS}개까지 달 수 있어요`);
                      const r = e.currentTarget.getBoundingClientRect();
                      setPending({
                        stop: i,
                        x: Math.min(95, Math.max(5, ((e.clientX - r.left) / r.width) * 100)),
                        y: Math.min(95, Math.max(5, ((e.clientY - r.top) / r.height) * 100)),
                      });
                    }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={d.photoUrl} alt={`${p.name} 인증 사진`} className="h-full w-full object-cover" draggable={false} />
                    {d.tags.map((t, ti) => (
                      <TagPin
                        key={ti}
                        tag={t}
                        open={openTag === `${i}-${ti}`}
                        onToggle={() => setOpenTag(openTag === `${i}-${ti}` ? null : `${i}-${ti}`)}
                        onRemove={() => {
                          patch(i, { tags: d.tags.filter((_, k) => k !== ti) });
                          setOpenTag(null);
                        }}
                      />
                    ))}
                    {d.tags.length === 0 && (
                      <span className="pointer-events-none absolute inset-x-0 bottom-3 mx-auto w-fit rounded-full bg-black/50 px-3 py-1.5 text-xs font-medium text-white">
                        사진을 눌러 + 메뉴 / # 스팟 태그 달기
                      </span>
                    )}
                    {d.uploading && <UploadingCover />}
                  </div>
                  <div className="mt-2 flex gap-2">
                    <label className="flex h-9 flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg bg-gray-100 text-xs font-semibold text-gray-600">
                      <RefreshCw size={13} /> 사진 바꾸기
                      <input type="file" accept="image/*" className="hidden" onChange={(e) => pick(i, e.target.files?.[0])} />
                    </label>
                    <button
                      onClick={() => patch(i, { photoUrl: undefined, tags: [] })}
                      className="flex h-9 items-center gap-1 rounded-lg bg-gray-100 px-3 text-xs font-semibold text-gray-500"
                    >
                      <Trash2 size={13} /> 빼기
                    </button>
                  </div>
                </>
              ) : (
                <label className="relative flex aspect-[16/9] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-gray-200 bg-gray-50 text-sm font-semibold text-gray-500">
                  <Camera size={26} className="text-gray-400" />
                  대표 사진 올리기
                  <span className="text-xs font-normal text-gray-400">직접 찍은 사진 1장</span>
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => pick(i, e.target.files?.[0])} />
                  {d.uploading && <UploadingCover />}
                </label>
              )}

              {lodging && (
                <div className="mt-3 rounded-2xl bg-gray-50 p-3">
                  <p className="text-xs font-semibold text-gray-600">🏨 숙소 예약처 (선택)</p>
                  <div className="mt-2 flex gap-1.5">
                    {BOOKING_PROVIDERS.map((b) => (
                      <button
                        key={b.id}
                        onClick={() => patch(i, { bookingProvider: d.bookingProvider === b.id ? undefined : b.id })}
                        className={cn(
                          "rounded-full border px-3 py-1.5 text-xs font-semibold",
                          d.bookingProvider === b.id ? "border-primary bg-primary-soft text-primary" : "border-gray-200 bg-white text-gray-600",
                        )}
                      >
                        {b.label}
                      </button>
                    ))}
                  </div>
                  {d.bookingProvider && (
                    <>
                      <input
                        value={d.bookingUrl ?? ""}
                        onChange={(e) => patch(i, { bookingUrl: e.target.value.trim() })}
                        placeholder={BOOKING_PROVIDERS.find((b) => b.id === d.bookingProvider)?.example}
                        inputMode="url"
                        className="mt-2 h-10 w-full rounded-lg bg-white px-3 text-sm outline-none focus:ring-2 focus:ring-primary"
                      />
                      {d.bookingUrl && !validBookingUrl(d.bookingProvider, d.bookingUrl) && (
                        <p className="mt-1 text-xs text-red-500">
                          {BOOKING_PROVIDERS.find((b) => b.id === d.bookingProvider)?.label} 링크(https://…)를 붙여 넣어 주세요
                        </p>
                      )}
                    </>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>

      {/* 하단: 취향 공개 · 동의 · 게시 */}
      <div className="fixed bottom-0 left-1/2 z-30 w-full max-w-[430px] -translate-x-1/2 border-t border-line bg-background/92 backdrop-blur px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))]">
        <div className="flex items-center gap-3">
          <div className="flex-1">
            <p className="text-sm font-semibold">내 취향 카드 공개</p>
            <p className="truncate text-xs text-gray-500">
              {profile
                ? `${profile.emoji} ${chipLabels(profile.tasteCardIds).join(" · ")}`
                : "이 코스에 연결된 프로필이 없어요"}
            </p>
          </div>
          <Switch checked={showTaste} onChange={setShowTaste} label="내 취향 카드 공개" />
        </div>
        {photoCount > 0 && (
          <label className="mt-3 flex cursor-pointer items-start gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-xs leading-relaxed text-amber-900">
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--primary)]" />
            <span>
              <b>(필수)</b> 직접 촬영한 사진이며, 허위 사진이나 다른 사람의 사진을 도용하면 이용이 제한될 수 있다는 점에 동의해요.
            </span>
          </label>
        )}
        <button
          disabled={!canSubmit}
          onClick={submit}
          className="mt-3 h-14 w-full rounded-2xl bg-primary text-[16px] font-bold text-white disabled:bg-gray-200 disabled:text-gray-400"
        >
          {busy
            ? "저장하는 중…"
            : uploading
              ? "사진 올리는 중…"
              : photoCount > 0 && !agreed
                ? "사진 동의에 체크해 주세요"
                : allPhotos
                  ? course.verified
                    ? "인증 내용 저장하기"
                    : "🏅 인증하고 게시하기"
                  : photoCount
                    ? `게시하기 (사진 ${places.length - photoCount}장 더 올리면 인증)`
                    : "사진 없이 게시하기"}
        </button>
        {course.published && (
          <button onClick={unpublish} disabled={busy} className="mt-1 w-full py-2 text-xs text-gray-400 underline">
            게시 취소하기
          </button>
        )}
      </div>

      <TagSheet
        pending={pending}
        place={pending ? places[pending.stop] : null}
        onClose={() => setPending(null)}
        onAdd={(t) => {
          if (!pending) return;
          patch(pending.stop, { tags: [...drafts[pending.stop].tags, t] });
          setPending(null);
        }}
      />
    </div>
  );
}

function UploadingCover() {
  return (
    <span className="absolute inset-0 flex items-center justify-center gap-2 bg-white/70 text-sm font-semibold text-gray-600">
      <Loader2 size={18} className="animate-spin" /> 사진 올리는 중…
    </span>
  );
}

/** 태그 종류(+ 메뉴 / # 스팟)와 글자 입력 */
function TagSheet({
  pending,
  place,
  onClose,
  onAdd,
}: {
  pending: { stop: number; x: number; y: number } | null;
  place: Place | null;
  onClose: () => void;
  onAdd: (t: StoredTag) => void;
}) {
  const food = !!place && /음식|카페|술집|베이커리|디저트/.test(place.category);
  const [kind, setKind] = useState<"menu" | "spot">("menu");
  const [label, setLabel] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!pending) return;
    setKind(food ? "menu" : "spot");
    setLabel("");
    setTimeout(() => inputRef.current?.focus(), 50);
  }, [pending, food]);

  return (
    <BottomSheet open={!!pending} onClose={onClose} title="태그 달기">
      <div className="px-5 pb-5">
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              ["menu", Plus, "메뉴 태그", "음식·음료·디저트"],
              ["spot", Hash, "스팟 태그", "풍경·포토존·위치"],
            ] as const
          ).map(([k, Icon, title, desc]) => (
            <button
              key={k}
              onClick={() => setKind(k)}
              className={cn("rounded-xl border p-3 text-left", kind === k ? "border-primary bg-primary-soft" : "border-gray-200")}
            >
              <p className={cn("flex items-center gap-1 text-sm font-bold", kind === k && "text-primary")}>
                <Icon size={15} strokeWidth={3} /> {title}
              </p>
              <p className="mt-0.5 text-xs text-gray-500">{desc}</p>
            </button>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const v = label.trim();
            if (v && pending) onAdd({ x: Math.round(pending.x * 10) / 10, y: Math.round(pending.y * 10) / 10, kind, label: v });
          }}
        >
          <input
            ref={inputRef}
            value={label}
            maxLength={30}
            onChange={(e) => setLabel(e.target.value)}
            placeholder={kind === "menu" ? "예: 시그니처 라떼 6,500원" : "예: 2층 창가 자리 노을 뷰"}
            className="mt-4 h-12 w-full rounded-2xl border border-line bg-surface px-4 text-[15px] outline-none focus:ring-2 focus:ring-primary"
          />
          <button disabled={!label.trim()} className="mt-3 h-12 w-full rounded-2xl bg-primary font-bold text-white disabled:bg-gray-200 disabled:text-gray-400">
            태그 달기
          </button>
        </form>
      </div>
    </BottomSheet>
  );
}
