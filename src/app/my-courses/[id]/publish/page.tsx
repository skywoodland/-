"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Camera, Check, Eye, Hash, ImagePlus, Loader2, Plus, RefreshCw, Star, Trash2, X } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { BottomSheet, MockPhoto, SubHeader, Switch } from "@/components/ui";
import { TagPin } from "@/components/PhotoTags";
import { api } from "@/lib/api";
import { BOOKING_PROVIDERS, isLodging, validBookingUrl } from "@/lib/booking";
import type { ShareInfo } from "@/lib/kakaoShare";
import { chipLabels } from "@/lib/taste";
import {
  AUDIENCES,
  type AudienceId,
  type BookingProvider,
  type CourseDetail,
  type MyCourse,
  type Place,
  type PublishMeta,
  type StoredTag,
  type Visibility,
} from "@/lib/types";
import { uploadPhoto } from "@/lib/upload";
import { cn, formatMin, stopStartTimes } from "@/lib/utils";

const MAX_TAGS = 8;
const MAX_EXTRA = 4;
const MAX_HASHTAGS = 8;

interface Draft {
  photoUrl?: string;
  tags: StoredTag[];
  bookingProvider?: BookingProvider;
  bookingUrl?: string;
  uploading?: boolean;
  /** 1~5 */
  rating?: number;
  review?: string;
  /** 대표 사진 말고 더 올린 사진 (최대 4장) */
  extra: string[];
  extraUploading?: boolean;
}

/** '#성수 데이트' → '성수데이트' (화면·서버 같은 규칙) */
const cleanTag = (v: string) =>
  v
    .trim()
    .replace(/^#+/, "")
    .replace(/[^\p{L}\p{N}_]/gu, "")
    .slice(0, 15);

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
  const times = stopStartTimes(course.startMin, course.stops);
  const profile = app.profiles.find((p) => p.id === course.profileId);
  const [drafts, setDrafts] = useState<Draft[]>(() => places.map(() => ({ tags: [], extra: [] })));
  const [showTaste, setShowTaste] = useState(course.showTasteCards ?? true);
  const [agreed, setAgreed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [openTag, setOpenTag] = useState<string | null>(null);
  /** 태그 추가 중: 어느 사진의 어디를 눌렀는지 */
  const [pending, setPending] = useState<{ stop: number; x: number; y: number } | null>(null);
  // 게시 꾸미기
  const [intro, setIntro] = useState("");
  const [hashtags, setHashtags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");
  const [audience, setAudience] = useState<AudienceId[]>([]);
  const [show, setShow] = useState({ times: true, cost: false, memo: false });
  const [visibility, setVisibility] = useState<Visibility>("public");
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const hasMemo = course.stops.some((s) => s.note);
  const hasCost = course.stops.some((s) => typeof s.cost === "number");

  // 이미 게시·인증한 코스면 올린 사진·태그·꾸미기를 불러와요
  useEffect(() => {
    api<{ course: CourseDetail }>(`/api/community/${course.id}`)
      .then(({ course: d }) => {
        setShowTaste(d.showTasteCards);
        if (d.coverPhotoUrl) setCoverUrl(d.coverPhotoUrl);
        // 사진이 있는데 커뮤니티 목록에는 없으면 '링크로만 공유'로 올린 코스
        if (!d.published && d.photos.length) setVisibility("link");
        const m: PublishMeta = d.meta ?? {};
        setIntro(m.intro ?? "");
        setHashtags(m.hashtags ?? []);
        setAudience(m.audience ?? []);
        if (m.show) setShow(m.show);
        setDrafts((prev) =>
          prev.map((p, i) => {
            const ph = d.photos.find((x) => x.stopIndex === i && x.placeId === places[i].id);
            const sm = m.stops?.[String(i)];
            const ok = sm && sm.placeId === places[i].id ? sm : undefined;
            return {
              ...p,
              ...(ph ? { photoUrl: ph.photoUrl, tags: ph.tags, bookingProvider: ph.bookingProvider, bookingUrl: ph.bookingUrl } : {}),
              rating: ok?.rating,
              review: ok?.review,
              extra: ok?.photos ?? [],
            };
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
      if (coverUrl && coverUrl === drafts[i].photoUrl) setCoverUrl(url);
      patch(i, { photoUrl: url, tags: [], uploading: false });
    } catch (e) {
      patch(i, { uploading: false });
      app.toast(e instanceof Error ? e.message : "사진을 올리지 못했어요");
    }
  };

  const addExtra = async (i: number, files: FileList | null) => {
    if (!files?.length) return;
    const room = MAX_EXTRA - drafts[i].extra.length;
    if (room <= 0) return app.toast(`사진은 장소마다 대표 1장 + ${MAX_EXTRA}장까지 올릴 수 있어요`);
    patch(i, { extraUploading: true });
    try {
      const urls: string[] = [];
      for (const f of Array.from(files).slice(0, room)) urls.push(await uploadPhoto(f, course.id));
      setDrafts((d) => d.map((x, j) => (j === i ? { ...x, extra: [...x.extra, ...urls].slice(0, MAX_EXTRA), extraUploading: false } : x)));
    } catch (e) {
      patch(i, { extraUploading: false });
      app.toast(e instanceof Error ? e.message : "사진을 올리지 못했어요");
    }
  };
  const moveExtra = (i: number, k: number, dir: -1 | 1) => {
    const list = [...drafts[i].extra];
    const t = k + dir;
    if (t < 0 || t >= list.length) return;
    [list[k], list[t]] = [list[t], list[k]];
    patch(i, { extra: list });
  };
  /** 추가 사진을 대표 사진으로 (태그는 대표 사진 위치 기준이라 지워요) */
  const promoteExtra = (i: number, k: number) => {
    const d = drafts[i];
    const list = [...d.extra];
    const [url] = list.splice(k, 1);
    if (d.photoUrl) list.splice(k, 0, d.photoUrl);
    patch(i, { photoUrl: url, tags: [], extra: list });
    app.toast("대표 사진을 바꿨어요. 사진 위 태그는 다시 달아 주세요");
  };

  const addHashtag = (raw: string) => {
    const parts = raw.split(/[,\s]+/).map(cleanTag).filter(Boolean);
    if (!parts.length) return;
    setHashtags((cur) => [...new Set([...cur, ...parts])].slice(0, MAX_HASHTAGS));
    setTagInput("");
  };

  const photoCount = drafts.filter((d) => d.photoUrl).length;
  const allPhotos = photoCount === places.length;
  const anyPhoto = drafts.some((d) => d.photoUrl || d.extra.length);
  const uploading = drafts.some((d) => d.uploading || d.extraUploading);
  const bookingError = drafts.some((d, i) => isLodging(places[i].category) && d.bookingProvider && d.bookingUrl && !validBookingUrl(d.bookingProvider, d.bookingUrl));
  const canSubmit = loaded && !busy && !uploading && !bookingError && (!anyPhoto || agreed);
  const allUrls = drafts.flatMap((d) => [d.photoUrl, ...d.extra].filter((u): u is string => !!u));
  const cover = coverUrl && allUrls.includes(coverUrl) ? coverUrl : allUrls[0] ?? null;

  const buildMeta = (): PublishMeta => ({
    intro: intro.trim() || undefined,
    hashtags: hashtags.length ? hashtags : undefined,
    audience: audience.length ? audience : undefined,
    show,
    stops: Object.fromEntries(
      drafts.flatMap((d, i) =>
        d.rating || d.review?.trim() || d.extra.length
          ? [[String(i), { placeId: places[i].id, rating: d.rating, review: d.review?.trim() || undefined, photos: d.extra.length ? d.extra : undefined }]]
          : [],
      ),
    ),
  });

  const submit = async () => {
    setBusy(true);
    try {
      const r = await api<{ course: MyCourse; reward: number; rewardNote?: string; metaSaved: boolean; visibility: Visibility }>(
        `/api/courses/${course.id}/publish`,
        "POST",
        {
          showTasteCards: showTaste,
          agreed,
          visibility,
          coverUrl: cover,
          meta: buildMeta(),
          photos: drafts.flatMap((d, i) =>
            d.photoUrl
              ? [{ stopIndex: i, photoUrl: d.photoUrl, tags: d.tags, bookingProvider: d.bookingUrl ? d.bookingProvider : undefined, bookingUrl: d.bookingUrl || undefined }]
              : [],
          ),
        },
      );
      app.updateMyCourse(course.id, {
        published: r.course.published,
        verified: r.course.verified,
        coverPhotoUrl: r.course.coverPhotoUrl,
        showTasteCards: r.course.showTasteCards,
      });
      if (r.reward) {
        app.toast(`🏅 인증 완료! 발자국 ${r.reward}개를 받았어요`);
        app.refreshMe();
      } else if (!r.metaSaved && (intro.trim() || hashtags.length || audience.length || drafts.some((d) => d.rating || d.review || d.extra.length))) {
        app.toast("게시했어요. 소개글·별점·추가 사진은 서버 업데이트가 끝나면 저장할 수 있어요");
      } else
        app.toast(
          r.rewardNote ??
            (r.visibility === "link" ? "링크로만 공유되게 저장했어요. 링크를 받은 사람만 볼 수 있어요" : r.course.verified ? "인증 내용을 저장했어요" : "커뮤니티에 게시했어요"),
        );
      // 링크 공유면 서명된 링크로 열어요 (모든 장소를 인증했으면 그림 지도 스타일 고르기 창도)
      let target = `/community/${course.id}`;
      if (r.visibility === "link") {
        const info = await api<ShareInfo>(`/api/courses/${course.id}/share`, "POST").catch(() => null);
        if (info) target = new URL(info.url).pathname + new URL(info.url).search;
      }
      if (r.course.verified) target += target.includes("?") ? "&art=1" : "?art=1";
      router.replace(target);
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

  const submitLabel = busy
    ? "저장하는 중…"
    : uploading
      ? "사진 올리는 중…"
      : anyPhoto && !agreed
        ? "사진 동의에 체크해 주세요"
        : visibility === "link"
          ? "링크로만 공유하기"
          : allPhotos
            ? course.verified
              ? "인증 내용 저장하기"
              : "🏅 인증하고 게시하기"
            : photoCount
              ? `게시하기 (사진 ${places.length - photoCount}장 더 올리면 인증)`
              : "사진 없이 게시하기";

  return (
    <div className="pb-56" onClick={() => setOpenTag(null)}>
      <SubHeader title="인증하고 게시하기" />
      <div className="px-4 pt-4">
        <h1 className="text-lg font-extrabold">{course.title}</h1>
        <p className="mt-1 text-sm leading-relaxed text-gray-500">
          장소마다 직접 찍은 대표 사진을 올려 주세요. 모든 장소에 사진이 있으면 <b className="text-primary">🏅 인증 코스</b>가 되고,
          하루 한 번 <b className="text-primary">발자국 3개</b>를 받아요. 사진이 일부만 있어도 게시할 수 있어요.
        </p>
        <p className="mt-2 text-xs text-gray-400">
          대표 사진 {photoCount}/{places.length}장 · 사진을 누르면 그 위치에 태그를 달 수 있어요
        </p>
      </div>

      {/* 코스 소개 */}
      <section className="mx-4 mt-5 rounded-2xl border border-line bg-surface p-4">
        <h2 className="text-[15px] font-bold">코스 소개</h2>
        <textarea
          value={intro}
          maxLength={300}
          rows={3}
          onChange={(e) => setIntro(e.target.value)}
          placeholder="어떤 하루였나요? 이 코스를 추천하는 이유를 적어 주세요"
          aria-label="코스 소개글"
          className="mt-2 w-full resize-none rounded-xl border border-line bg-paper px-3 py-2.5 text-[14px] outline-none focus:ring-2 focus:ring-primary"
        />
        <p className="font-num text-right text-[11px] text-stone">{intro.length}/300</p>

        <p className="mt-2 mb-1.5 text-xs font-semibold text-gray-600">해시태그 · 최대 {MAX_HASHTAGS}개</p>
        <div className="flex flex-wrap gap-1.5">
          {hashtags.map((t) => (
            <button
              key={t}
              onClick={() => setHashtags(hashtags.filter((x) => x !== t))}
              aria-label={`#${t} 빼기`}
              className="flex h-9 items-center gap-1 rounded-full bg-sand px-3 text-[13px] font-semibold text-gray-700"
            >
              #{t} <X size={12} />
            </button>
          ))}
          {hashtags.length < MAX_HASHTAGS && (
            <input
              value={tagInput}
              onChange={(e) => {
                const v = e.target.value;
                if (/[,\s]$/.test(v)) addHashtag(v);
                else setTagInput(v);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  addHashtag(tagInput);
                }
              }}
              onBlur={() => addHashtag(tagInput)}
              enterKeyHint="done"
              placeholder="#비오는날 #데이트"
              aria-label="해시태그 입력"
              className="h-9 min-w-32 flex-1 rounded-full border border-line px-3 text-[13px] outline-none focus:ring-2 focus:ring-primary"
            />
          )}
        </div>

        <p className="mt-4 mb-1.5 text-xs font-semibold text-gray-600">이런 분께 추천해요</p>
        <div className="flex flex-wrap gap-1.5">
          {AUDIENCES.map((a) => {
            const on = audience.includes(a.id);
            return (
              <button
                key={a.id}
                onClick={() => setAudience(on ? audience.filter((x) => x !== a.id) : [...audience, a.id])}
                aria-pressed={on}
                className={cn(
                  "h-9 rounded-full border px-3.5 text-[13px] font-semibold",
                  on ? "border-primary bg-primary-soft text-primary" : "border-line text-gray-600",
                )}
              >
                {a.label}
              </button>
            );
          })}
        </div>
      </section>

      <ol className="mt-6 flex flex-col gap-7 px-4">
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
                    {cover === d.photoUrl && <CoverBadge />}
                    {d.tags.length === 0 && (
                      <span className="pointer-events-none absolute inset-x-0 bottom-3 mx-auto w-fit rounded-full bg-black/50 px-3 py-1.5 text-xs font-medium text-white">
                        사진을 눌러 + 메뉴 / # 스팟 태그 달기
                      </span>
                    )}
                    {d.uploading && <UploadingCover />}
                  </div>
                  <div className="mt-2 flex gap-2">
                    <label className="flex h-10 flex-1 cursor-pointer items-center justify-center gap-1 rounded-xl bg-gray-100 text-xs font-semibold text-gray-600">
                      <RefreshCw size={13} /> 사진 바꾸기
                      <input type="file" accept="image/*" className="hidden" onChange={(e) => pick(i, e.target.files?.[0])} />
                    </label>
                    {cover !== d.photoUrl && (
                      <button onClick={() => setCoverUrl(d.photoUrl!)} className="flex h-10 items-center gap-1 rounded-xl bg-gray-100 px-3 text-xs font-semibold text-gray-600">
                        커버로
                      </button>
                    )}
                    <button
                      onClick={() => patch(i, { photoUrl: undefined, tags: [] })}
                      className="flex h-10 items-center gap-1 rounded-xl bg-gray-100 px-3 text-xs font-semibold text-gray-500"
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

              {/* 추가 사진 (최대 4장): 순서 바꾸기·대표로·커버로·빼기 */}
              <div className="no-scrollbar mt-2 flex gap-2 overflow-x-auto">
                {d.extra.map((url, k) => (
                  <div key={url} className="relative h-28 w-28 shrink-0 overflow-hidden rounded-xl bg-gray-100">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={url} alt={`${p.name} 추가 사진 ${k + 1}`} className="h-full w-full object-cover" />
                    {cover === url && <CoverBadge small />}
                    <div className="absolute inset-x-0 bottom-0 flex justify-between bg-gradient-to-t from-black/60 to-transparent p-1">
                      <IconBtn label="앞으로" onClick={() => moveExtra(i, k, -1)} disabled={k === 0}>
                        <ArrowLeft size={13} />
                      </IconBtn>
                      <IconBtn label="대표 사진으로" onClick={() => promoteExtra(i, k)}>
                        <Star size={13} />
                      </IconBtn>
                      <IconBtn label="커버로" onClick={() => setCoverUrl(url)}>
                        <span className="text-[10px] font-bold">커버</span>
                      </IconBtn>
                      <IconBtn label="뒤로" onClick={() => moveExtra(i, k, 1)} disabled={k === d.extra.length - 1}>
                        <ArrowRight size={13} />
                      </IconBtn>
                    </div>
                    <button
                      onClick={() => patch(i, { extra: d.extra.filter((_, j) => j !== k) })}
                      aria-label="추가 사진 빼기"
                      className="absolute top-1 right-1 flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white"
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
                {d.extra.length < MAX_EXTRA && (
                  <label className="relative flex h-28 w-28 shrink-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-line-strong text-[12px] font-semibold text-stone">
                    {d.extraUploading ? <Loader2 size={18} className="animate-spin" /> : <ImagePlus size={20} />}
                    사진 더 올리기
                    <span className="text-[10.5px] font-normal">{d.extra.length}/{MAX_EXTRA}</span>
                    <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => addExtra(i, e.target.files)} />
                  </label>
                )}
              </div>

              {/* 별점·한줄평 */}
              <div className="mt-3 rounded-2xl bg-sand/60 p-3">
                <div className="flex items-center gap-0.5" role="radiogroup" aria-label={`${p.name} 별점`}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      role="radio"
                      aria-checked={d.rating === n}
                      aria-label={`${n}점`}
                      onClick={() => patch(i, { rating: d.rating === n ? undefined : n })}
                      className="flex h-10 w-10 items-center justify-center"
                    >
                      <Star size={24} className={cn((d.rating ?? 0) >= n ? "fill-primary text-primary" : "text-line-strong")} />
                    </button>
                  ))}
                  <span className="ml-1 text-xs text-stone">{d.rating ? `${d.rating}점` : "별점 (선택)"}</span>
                </div>
                <input
                  value={d.review ?? ""}
                  maxLength={100}
                  onChange={(e) => patch(i, { review: e.target.value })}
                  placeholder="한줄평 (예: 웨이팅 20분, 그래도 라떼는 꼭!)"
                  aria-label={`${p.name} 한줄평`}
                  className="mt-1 h-11 w-full rounded-xl border border-line bg-surface px-3 text-[14px] outline-none focus:ring-2 focus:ring-primary"
                />
              </div>

              {lodging && (
                <div className="mt-3 rounded-2xl bg-gray-50 p-3">
                  <p className="text-xs font-semibold text-gray-600">🏨 숙소 예약처 (선택)</p>
                  <div className="mt-2 flex gap-1.5">
                    {BOOKING_PROVIDERS.map((b) => (
                      <button
                        key={b.id}
                        onClick={() => patch(i, { bookingProvider: d.bookingProvider === b.id ? undefined : b.id })}
                        className={cn(
                          "h-9 rounded-full border px-3 text-xs font-semibold",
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

      {/* 공개 설정 */}
      <section className="mx-4 mt-8 rounded-2xl border border-line bg-surface p-4">
        <h2 className="text-[15px] font-bold">공개 설정</h2>
        <p className="mt-3 mb-1.5 text-xs font-semibold text-gray-600">공개 범위</p>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="공개 범위">
          {(
            [
              ["public", "전체 공개", "커뮤니티 목록에 올라가요"],
              ["link", "링크로만 공유", "링크를 받은 사람만 봐요"],
            ] as const
          ).map(([v, title, desc]) => (
            <button
              key={v}
              role="radio"
              aria-checked={visibility === v}
              onClick={() => setVisibility(v)}
              className={cn("rounded-xl border p-3 text-left", visibility === v ? "border-primary bg-primary-soft" : "border-line")}
            >
              <p className={cn("text-sm font-bold", visibility === v && "text-primary")}>{title}</p>
              <p className="mt-0.5 text-[11.5px] text-gray-500">{desc}</p>
            </button>
          ))}
        </div>
        <p className="mt-4 mb-1 text-xs font-semibold text-gray-600">공개할 항목</p>
        <ToggleRow label="시간표 (도착 시각)" desc="장소마다 몇 시에 가는지" checked={show.times} onChange={(v) => setShow({ ...show, times: v })} />
        <ToggleRow
          label="예상 비용"
          desc={hasCost ? "편집에서 적은 장소별 비용" : "편집 화면 장소 상세에서 비용을 적을 수 있어요"}
          checked={show.cost}
          onChange={(v) => setShow({ ...show, cost: v })}
        />
        <ToggleRow
          label="내 메모"
          desc={hasMemo ? "편집에서 적은 장소별 메모" : "편집 화면 장소 상세에서 메모를 적을 수 있어요"}
          checked={show.memo}
          onChange={(v) => setShow({ ...show, memo: v })}
        />
        <ToggleRow
          label="내 취향 카드"
          desc={profile ? `${profile.emoji} ${chipLabels(profile.tasteCardIds).join(" · ")}` : "이 코스에 연결된 프로필이 없어요"}
          checked={showTaste}
          onChange={setShowTaste}
        />
      </section>

      {/* 하단: 동의 · 미리보기 · 게시 */}
      <div className="fixed bottom-0 left-1/2 z-30 w-full max-w-[430px] -translate-x-1/2 border-t border-line bg-background/92 px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] backdrop-blur">
        {anyPhoto && (
          <label className="mb-3 flex cursor-pointer items-start gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-xs leading-relaxed text-amber-900">
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--primary)]" />
            <span>
              <b>(필수)</b> 직접 촬영한 사진이며, 허위 사진이나 다른 사람의 사진을 도용하면 이용이 제한될 수 있다는 점에 동의해요.
            </span>
          </label>
        )}
        <div className="flex gap-2">
          <button
            onClick={() => setPreviewOpen(true)}
            className="flex h-14 shrink-0 items-center gap-1 rounded-2xl border border-line bg-surface px-4 text-[14px] font-bold text-gray-700"
          >
            <Eye size={17} /> 미리보기
          </button>
          <button
            disabled={!canSubmit}
            onClick={submit}
            className="h-14 flex-1 rounded-2xl bg-primary text-[15px] font-bold text-white disabled:bg-gray-200 disabled:text-gray-400"
          >
            {submitLabel}
          </button>
        </div>
        {course.published && (
          <button onClick={unpublish} disabled={busy} className="mt-1 w-full py-2 text-xs text-gray-400 underline">
            게시 취소하기
          </button>
        )}
      </div>

      {/* 미리보기: 다른 사람에게 보일 모습 */}
      <BottomSheet open={previewOpen} onClose={() => setPreviewOpen(false)} title="👀 다른 사람에게 이렇게 보여요">
        <div className="px-5 pb-6">
          <p className="-mt-1 mb-3 text-xs text-gray-500">{visibility === "public" ? "커뮤니티 목록과 상세 화면" : "링크로 연 상세 화면"} 기준이에요</p>
          {cover ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={cover} alt="커버 사진" className="aspect-[4/3] w-full rounded-2xl object-cover" />
          ) : (
            <MockPhoto place={places[0]} className="aspect-[4/3] rounded-2xl" emojiSize="text-6xl" />
          )}
          <h3 className="mt-3 text-lg font-extrabold">
            {course.title} {allPhotos && "🏅"}
          </h3>
          {intro.trim() && <p className="mt-1.5 text-sm leading-relaxed whitespace-pre-line text-gray-700">{intro.trim()}</p>}
          {(hashtags.length > 0 || audience.length > 0) && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {audience.map((a) => (
                <span key={a} className="rounded-full bg-primary-soft px-2.5 py-1 text-xs font-semibold text-primary">
                  {AUDIENCES.find((x) => x.id === a)?.label} 추천
                </span>
              ))}
              {hashtags.map((t) => (
                <span key={t} className="rounded-full bg-sand px-2.5 py-1 text-xs font-semibold text-gray-700">
                  #{t}
                </span>
              ))}
            </div>
          )}
          <ol className="mt-4 flex flex-col gap-4">
            {places.map((p, i) => {
              const d = drafts[i];
              const s = course.stops[i];
              const pics = [d.photoUrl, ...d.extra].filter((u): u is string => !!u);
              return (
                <li key={`${p.id}-${i}`} className="rounded-2xl border border-line p-3">
                  <p className="text-sm font-bold">
                    {i + 1}. {p.name}
                    {show.times && <span className="font-num ml-1.5 text-xs font-semibold text-primary">{formatMin(times[i])}</span>}
                    {d.photoUrl && <span className="ml-1.5 text-[11px] font-semibold text-sage-ink">📸 인증</span>}
                  </p>
                  {pics.length > 0 && (
                    <div className="no-scrollbar mt-2 flex gap-1.5 overflow-x-auto">
                      {pics.map((u) => (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img key={u} src={u} alt="" className="h-24 w-24 shrink-0 rounded-xl object-cover" />
                      ))}
                    </div>
                  )}
                  {d.rating && <Stars n={d.rating} />}
                  {d.review?.trim() && <p className="mt-1 text-[13px] text-gray-700">“{d.review.trim()}”</p>}
                  {show.cost && typeof s.cost === "number" && <p className="font-num mt-1 text-xs text-stone">1인 {s.cost.toLocaleString()}원</p>}
                  {show.memo && s.note && <p className="mt-1 text-xs text-stone">📝 {s.note}</p>}
                </li>
              );
            })}
          </ol>
          {!showTaste && <p className="mt-3 text-center text-xs text-stone">취향 카드는 숨겨져요</p>}
        </div>
      </BottomSheet>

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

function Stars({ n }: { n: number }) {
  return (
    <span className="mt-1.5 flex items-center gap-0.5" role="img" aria-label={`별점 ${n}점`}>
      {[1, 2, 3, 4, 5].map((k) => (
        <Star key={k} size={14} className={k <= n ? "fill-primary text-primary" : "text-line-strong"} />
      ))}
    </span>
  );
}

function ToggleRow({ label, desc, checked, onChange }: { label: string; desc: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex min-h-14 items-center gap-3 border-b border-line/60 py-2 last:border-0">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{label}</p>
        <p className="truncate text-xs text-gray-500">{desc}</p>
      </div>
      <Switch checked={checked} onChange={onChange} label={label} />
    </div>
  );
}

function IconBtn({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className="flex h-8 min-w-8 items-center justify-center rounded-full bg-black/40 px-1 text-white disabled:opacity-30"
    >
      {children}
    </button>
  );
}

function CoverBadge({ small }: { small?: boolean }) {
  return (
    <span className={cn("pointer-events-none absolute top-1.5 left-1.5 rounded-full bg-primary font-bold text-white shadow", small ? "px-1.5 py-0.5 text-[10px]" : "px-2.5 py-1 text-xs")}>
      커버
    </span>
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
