"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Camera, Eye, Loader2, MapPin, Plus, Search, Star, Trash2, X } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { BottomSheet, SubHeader } from "@/components/ui";
import { PlaceThumb, PostCard } from "@/components/office/cards";
import { WorkplaceSheet } from "@/components/office/sheets";
import { useWorkplace } from "@/components/office/hooks";
import { api } from "@/lib/api";
import { uploadOfficePhoto } from "@/lib/upload";
import {
  MAX_OFFICE_HASHTAGS,
  MAX_OFFICE_MENUS,
  MAX_OFFICE_TAGS,
  OFFICE_CHIPS,
  OFFICE_MENU_NAME_MAX,
  OFFICE_PHOTO_MAX,
  OFFICE_SITUATIONS,
  OFFICE_TIP_MAX,
  OFFICE_TITLE_MAX,
  authorLabel,
  autoOfficeTitle,
  cleanOfficeHashtag,
  cleanOfficeMeta,
  type OfficeCategory,
  type OfficeKind,
  type OfficeMeta,
  type OfficePostDto,
  type OfficeSituation,
} from "@/lib/office";
import type { PlaceSuggestion } from "@/lib/types";
import { cn } from "@/lib/utils";

interface Picked {
  id: string;
  name: string;
  kind: OfficeKind;
  category: OfficeCategory;
  sub: string;
  x: number;
  y: number;
}

export default function WritePage() {
  return (
    <Suspense fallback={null}>
      <Write />
    </Suspense>
  );
}

function Write() {
  const app = useApp();
  const router = useRouter();
  const search = useSearchParams();
  const editId = search.get("edit");
  const wp = useWorkplace();
  const [place, setPlace] = useState<Picked | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [tip, setTip] = useState("");
  const [photos, setPhotos] = useState<string[]>([]);
  // 꾸미기 (코스 게시 꾸미기처럼)
  const [title, setTitle] = useState("");
  const [rating, setRating] = useState(0);
  const [menus, setMenus] = useState<{ name: string; price: string }[]>([]);
  const [situations, setSituations] = useState<OfficeSituation[]>([]);
  const [hashtags, setHashtags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [uploading, setUploading] = useState(0);
  const [busy, setBusy] = useState(false);
  const [loadingEdit, setLoadingEdit] = useState(!!editId);
  const [shakeKey, setShakeKey] = useState<string | null>(null);
  const [workplaceOpen, setWorkplaceOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // 가게 상세의 [이 가게 추천하기]로 들어오면 가게가 정해져 있어요
  useEffect(() => {
    const id = search.get("place");
    const name = search.get("name");
    const x = Number(search.get("x"));
    const y = Number(search.get("y"));
    const kind = search.get("kind") === "cafe" ? "cafe" : "restaurant";
    const category = (search.get("category") as OfficeCategory) || (kind === "cafe" ? "카페" : "기타");
    if (id && name && x && y) setPlace({ id, name, kind, category, sub: search.get("sub") ?? category, x, y });
  }, [search]);

  // 고치기: 내 글 불러오기
  useEffect(() => {
    if (!editId) return;
    api<{ post: OfficePostDto }>(`/api/office/posts/${editId}`)
      .then(({ post }) => {
        if (!post.mine) throw new Error("내 글만 고칠 수 있어요");
        const p = post.place;
        setPlace({ id: p.id, name: p.name, kind: p.kind, category: p.category, sub: `${p.category} · ${p.address}`, x: p.x, y: p.y });
        setTags(post.tags);
        setTip(post.tip ?? "");
        setPhotos(post.photos);
        const m = post.meta;
        setTitle(m.title ?? "");
        setRating(m.rating ?? 0);
        setMenus((m.menus ?? []).map((x) => ({ name: x.name, price: x.price ? String(x.price) : "" })));
        setSituations(m.situations ?? []);
        setHashtags(m.hashtags ?? []);
      })
      .catch((e: Error) => {
        app.toast(e.message);
        router.replace("/community/office");
      })
      .finally(() => setLoadingEdit(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editId]);

  const toggleTag = (key: string) => {
    if (tags.includes(key)) {
      setTags(tags.filter((t) => t !== key));
      return;
    }
    if (tags.length >= MAX_OFFICE_TAGS) {
      setShakeKey(key + Date.now());
      app.toast(`칩은 ${MAX_OFFICE_TAGS}개까지 고를 수 있어요`);
      return;
    }
    setTags([...tags, key]);
  };

  const addPhotos = async (files: FileList | null) => {
    if (!files?.length) return;
    const room = OFFICE_PHOTO_MAX - photos.length;
    const list = [...files].slice(0, room);
    if (files.length > room) app.toast(`사진은 ${OFFICE_PHOTO_MAX}장까지 올릴 수 있어요`);
    setUploading((n) => n + list.length);
    for (const f of list) {
      try {
        const url = await uploadOfficePhoto(f);
        setPhotos((p) => (p.length < OFFICE_PHOTO_MAX ? [...p, url] : p));
      } catch (e) {
        app.toast(e instanceof Error ? e.message : "사진을 올리지 못했어요");
      } finally {
        setUploading((n) => n - 1);
      }
    }
  };

  const addHashtag = (raw: string) => {
    const parts = raw.split(/[,\s]+/).map(cleanOfficeHashtag).filter(Boolean);
    setTagInput("");
    if (!parts.length) return;
    setHashtags((cur) => [...new Set([...cur, ...parts])].slice(0, MAX_OFFICE_HASHTAGS));
  };

  const meta: OfficeMeta = cleanOfficeMeta({
    title,
    rating,
    menus: menus.map((m) => ({ name: m.name, price: Number(m.price.replace(/[^0-9]/g, "")) || undefined })),
    hashtags,
    situations,
  });

  const submit = async () => {
    if (!place || !tags.length || busy || uploading) return;
    setBusy(true);
    try {
      let r: { post: OfficePostDto; updated?: boolean; metaSaved: boolean };
      if (editId) {
        r = await api(`/api/office/posts/${editId}`, "PATCH", { tags, tip, photos, meta });
        app.toast("추천을 고쳤어요");
      } else {
        r = await api("/api/office/posts", "POST", { place: { id: place.id, name: place.name, x: place.x, y: place.y }, tags, tip, photos, meta });
        app.toast(r.updated ? "이 가게에 남긴 추천을 새로 고쳤어요" : "추천을 남겼어요. 고마워요!");
      }
      if (!r.metaSaved && Object.keys(meta).length) app.toast("제목·별점·메뉴 같은 꾸미기 내용은 아직 저장되지 않았어요 (준비 중)");
      router.replace(`/community/office/post/${r.post.id}`);
    } catch (e) {
      const err = e as Error & { code?: string };
      if (err.code === "NO_WORKPLACE") setWorkplaceOpen(true);
      app.toast(err.message || "저장하지 못했어요");
    } finally {
      setBusy(false);
    }
  };

  const del = async () => {
    if (!editId) return;
    setBusy(true);
    try {
      await api(`/api/office/posts/${editId}`, "DELETE");
      app.toast("추천을 지웠어요");
      router.replace("/community/office");
    } catch (e) {
      app.toast(e instanceof Error ? e.message : "지우지 못했어요");
      setBusy(false);
    }
  };

  /* ---- 로그인·직장 확인 ---- */
  if (app.session.status === "loading" || wp.loading || loadingEdit)
    return (
      <div>
        <SubHeader title={editId ? "추천 고치기" : "점심 추천하기"} />
        <div className="flex justify-center py-24">
          <Loader2 className="animate-spin text-gray-300" />
        </div>
      </div>
    );
  if (!app.loggedIn)
    return (
      <div>
        <SubHeader title="점심 추천하기" />
        <Gate emoji="👣" title="로그인하고 점심 맛집을 추천해 주세요" button="로그인 / 회원가입" onClick={() => app.requireLogin(() => {})} />
      </div>
    );
  if (!wp.workplace && !editId)
    return (
      <div>
        <SubHeader title="점심 추천하기" />
        <Gate emoji="🏢" title="내 직장을 먼저 등록해 주세요" body="회사 근처 직장인들에게 추천이 보여요. 회사 이름은 공개할지 직접 고를 수 있어요." button="내 직장 등록하기" onClick={() => setWorkplaceOpen(true)} />
        <WorkplaceSheet open={workplaceOpen} onClose={() => setWorkplaceOpen(false)} workplace={wp.workplace} onSave={wp.save} onRemove={wp.remove} />
      </div>
    );

  const groups = place ? OFFICE_CHIPS[place.kind] : [];
  const canSubmit = !!place && tags.length > 0 && !busy && !uploading;

  return (
    <div className="pb-32">
      <SubHeader
        title={editId ? "추천 고치기" : "점심 추천하기"}
        right={
          editId ? (
            <button aria-label="지우기" onClick={del} disabled={busy} className="flex h-10 w-10 items-center justify-center rounded-full text-stone active:bg-sand">
              <Trash2 size={19} />
            </button>
          ) : undefined
        }
      />

      {/* 1. 가게 */}
      <section className="px-5 pt-5">
        <h2 className="text-[17px] font-bold">어디를 추천할까요?</h2>
        <p className="mt-0.5 text-[13px] text-stone">식당과 카페만 추천할 수 있어요</p>
        <div className="mt-3">
          {place ? (
            <div className="card flex items-center gap-3 p-3">
              <PlaceThumb id={place.id} category={place.category} className="h-12 w-12" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-bold">{place.name}</span>
                <span className="block truncate text-xs text-stone">{place.sub}</span>
              </span>
              {!editId && (
                <button
                  onClick={() => {
                    setPlace(null);
                    setTags([]);
                  }}
                  className="h-9 shrink-0 rounded-full border border-line px-3 text-xs font-semibold text-stone"
                >
                  바꾸기
                </button>
              )}
            </div>
          ) : (
            <OfficePlaceSearch center={wp.workplace} onPick={setPlace} />
          )}
        </div>
      </section>

      {place && (
        <>
          {/* 2. 칩 */}
          <section className="px-5 pt-7">
            <div className="flex items-baseline justify-between">
              <h2 className="text-[17px] font-bold">어떤 점이 좋았나요?</h2>
              <span className={cn("font-num text-[13px] font-semibold", tags.length >= MAX_OFFICE_TAGS ? "text-primary" : "text-stone")}>
                {tags.length}/{MAX_OFFICE_TAGS}
              </span>
            </div>
            <p className="mt-0.5 text-[13px] text-stone">이 {place.kind === "cafe" ? "카페" : "식당"}에 어울리는 걸 1~{MAX_OFFICE_TAGS}개 골라 주세요</p>
            <div className="mt-4 flex flex-col gap-4">
              {groups.map((g) => (
                <div key={g.title}>
                  <p className="mb-2 text-[12px] font-semibold text-stone">{g.title}</p>
                  <div className="flex flex-wrap gap-2">
                    {g.chips.map((c) => {
                      const on = tags.includes(c.key);
                      const full = !on && tags.length >= MAX_OFFICE_TAGS;
                      return (
                        <button
                          key={`${c.key}-${shakeKey?.startsWith(c.key) ? shakeKey : ""}`}
                          onClick={() => toggleTag(c.key)}
                          aria-pressed={on}
                          className={cn(
                            "flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-[14px] font-medium transition-colors",
                            on ? "border-primary bg-primary-soft font-semibold text-primary" : "border-line bg-surface text-foreground/85",
                            full && "opacity-45",
                            shakeKey?.startsWith(c.key) && "animate-shake",
                          )}
                        >
                          <span aria-hidden>{c.emoji}</span>
                          {c.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* 3. 제목·소개 */}
          <section className="px-5 pt-7">
            <h2 className="text-[17px] font-bold">
              제목과 소개 <span className="text-[13px] font-medium text-stone">(선택)</span>
            </h2>
            <div className="relative mt-2">
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value.slice(0, OFFICE_TITLE_MAX))}
                placeholder={autoOfficeTitle(place.kind, tags, place.name)}
                aria-label="제목"
                className="h-12 w-full rounded-2xl border border-line bg-surface pr-14 pl-4 text-[15px] font-semibold outline-none focus:ring-2 focus:ring-primary"
              />
              <span className="font-num absolute top-1/2 right-3.5 -translate-y-1/2 text-[11px] text-stone">
                {title.length}/{OFFICE_TITLE_MAX}
              </span>
            </div>
            <p className="mt-1 px-1 text-[12px] text-stone">비워 두면 고른 칩으로 제목을 만들어요</p>
            <div className="relative mt-3">
              <textarea
                value={tip}
                onChange={(e) => setTip(e.target.value.slice(0, OFFICE_TIP_MAX))}
                rows={4}
                aria-label="소개글"
                placeholder={place.kind === "cafe" ? "예: 2층 창가 자리가 조용해서 점심 후 일하기 좋아요. 테이크아웃하면 500원 빼 줘요" : "예: 12시 10분 전에 가면 바로 앉아요. 제육 정식이 제일 잘 나가고, 반찬은 셀프로 더 먹을 수 있어요"}
                className="w-full resize-none rounded-2xl border border-line bg-surface px-4 py-3 text-[15px] leading-relaxed outline-none focus:ring-2 focus:ring-primary"
              />
              <span className="font-num absolute right-3 bottom-2.5 text-[11px] text-stone">
                {tip.length}/{OFFICE_TIP_MAX}
              </span>
            </div>
          </section>

          {/* 4. 별점 */}
          <section className="px-5 pt-7">
            <h2 className="text-[17px] font-bold">
              별점 <span className="text-[13px] font-medium text-stone">(선택)</span>
            </h2>
            <div className="mt-2 flex items-center gap-1">
              {[1, 2, 3, 4, 5].map((k) => (
                <button
                  key={k}
                  onClick={() => setRating(rating === k ? 0 : k)}
                  aria-label={`별점 ${k}점`}
                  aria-pressed={rating === k}
                  className="flex h-11 w-11 items-center justify-center rounded-full active:bg-sand"
                >
                  <Star size={28} className={k <= rating ? "fill-primary text-primary" : "text-line-strong"} />
                </button>
              ))}
              {rating > 0 && <span className="font-num ml-1 text-[14px] font-semibold text-primary">{rating}점</span>}
            </div>
          </section>

          {/* 5. 추천 메뉴 */}
          <section className="px-5 pt-7">
            <div className="flex items-baseline justify-between">
              <h2 className="text-[17px] font-bold">
                추천 메뉴 <span className="text-[13px] font-medium text-stone">(선택 · {MAX_OFFICE_MENUS}개까지)</span>
              </h2>
            </div>
            <ul className="mt-2 flex flex-col gap-2">
              {menus.map((m, i) => (
                <li key={i} className="flex items-center gap-2">
                  <input
                    value={m.name}
                    onChange={(e) => setMenus(menus.map((x, k) => (k === i ? { ...x, name: e.target.value.slice(0, OFFICE_MENU_NAME_MAX) } : x)))}
                    placeholder={place.kind === "cafe" ? "아이스 라떼" : "제육 정식"}
                    aria-label={`메뉴 ${i + 1} 이름`}
                    className="h-11 min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 text-[14px] outline-none focus:ring-2 focus:ring-primary"
                  />
                  <div className="relative w-28 shrink-0">
                    <input
                      value={m.price}
                      inputMode="numeric"
                      onChange={(e) => {
                        const n = e.target.value.replace(/[^0-9]/g, "").slice(0, 7);
                        setMenus(menus.map((x, k) => (k === i ? { ...x, price: n ? Number(n).toLocaleString("ko-KR") : "" } : x)));
                      }}
                      placeholder="9,000"
                      aria-label={`메뉴 ${i + 1} 가격`}
                      className="font-num h-11 w-full rounded-xl border border-line bg-surface pr-7 pl-3 text-right text-[14px] outline-none focus:ring-2 focus:ring-primary"
                    />
                    <span className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[13px] text-stone">원</span>
                  </div>
                  <button
                    aria-label={`메뉴 ${i + 1} 빼기`}
                    onClick={() => setMenus(menus.filter((_, k) => k !== i))}
                    className="flex h-11 w-9 shrink-0 items-center justify-center rounded-full text-stone active:bg-sand"
                  >
                    <X size={16} />
                  </button>
                </li>
              ))}
            </ul>
            {menus.length < MAX_OFFICE_MENUS && (
              <button
                onClick={() => setMenus([...menus, { name: "", price: "" }])}
                className="mt-2 flex h-10 items-center gap-1 rounded-full border border-dashed border-line-strong px-3.5 text-[13px] font-semibold text-stone"
              >
                <Plus size={15} /> 메뉴 추가
              </button>
            )}
          </section>

          {/* 6. 이럴 때 추천 · 해시태그 */}
          <section className="px-5 pt-7">
            <h2 className="text-[17px] font-bold">
              이럴 때 추천해요 <span className="text-[13px] font-medium text-stone">(선택)</span>
            </h2>
            <div className="mt-2 flex flex-wrap gap-2">
              {OFFICE_SITUATIONS.map((st) => {
                const on = situations.includes(st.id);
                return (
                  <button
                    key={st.id}
                    onClick={() => setSituations(on ? situations.filter((x) => x !== st.id) : [...situations, st.id])}
                    aria-pressed={on}
                    className={cn(
                      "flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-[14px] font-medium",
                      on ? "border-primary bg-primary-soft font-semibold text-primary" : "border-line bg-surface text-foreground/85",
                    )}
                  >
                    <span aria-hidden>{st.emoji}</span>
                    {st.label}
                  </button>
                );
              })}
            </div>
            <p className="mt-4 mb-1.5 text-[12px] font-semibold text-stone">해시태그 · 최대 {MAX_OFFICE_HASHTAGS}개</p>
            <div className="flex flex-wrap gap-1.5">
              {hashtags.map((t) => (
                <button
                  key={t}
                  onClick={() => setHashtags(hashtags.filter((x) => x !== t))}
                  aria-label={`#${t} 빼기`}
                  className="flex h-9 items-center gap-1 rounded-full bg-sand px-3 text-[13px] font-semibold text-foreground/80"
                >
                  #{t} <X size={12} />
                </button>
              ))}
              {hashtags.length < MAX_OFFICE_HASHTAGS && (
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
                  placeholder="#판교점심 #가성비"
                  aria-label="해시태그 입력"
                  className="h-9 min-w-32 flex-1 rounded-full border border-line px-3 text-[13px] outline-none focus:ring-2 focus:ring-primary"
                />
              )}
            </div>
          </section>

          {/* 7. 사진 */}
          <section className="px-5 pt-6">
            <h2 className="text-[17px] font-bold">
              사진 <span className="text-[13px] font-medium text-stone">(선택 · {OFFICE_PHOTO_MAX}장까지)</span>
            </h2>
            <p className="mt-0.5 text-[12px] text-stone">첫 사진이 피드 커버가 돼요. 없으면 카카오맵 대표 사진을 보여 줘요</p>
            <div className="no-scrollbar -mx-5 mt-2 flex gap-2 overflow-x-auto px-5">
              {photos.length + uploading < OFFICE_PHOTO_MAX && (
                <button
                  onClick={() => fileRef.current?.click()}
                  className="flex h-20 w-20 shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-line-strong text-stone"
                >
                  <Camera size={20} />
                  <span className="font-num text-[11px]">
                    {photos.length}/{OFFICE_PHOTO_MAX}
                  </span>
                </button>
              )}
              {photos.map((u, i) => (
                <span key={u} className="relative h-20 w-20 shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={u} alt="" className="h-full w-full rounded-xl object-cover" />
                  {i === 0 ? (
                    <span className="absolute inset-x-0 bottom-0 rounded-b-xl bg-black/50 py-0.5 text-center text-[10px] font-semibold text-white">대표</span>
                  ) : (
                    <button
                      onClick={() => setPhotos([u, ...photos.filter((x) => x !== u)])}
                      className="absolute inset-x-0 bottom-0 rounded-b-xl bg-black/35 py-0.5 text-center text-[10px] font-medium text-white"
                    >
                      대표로
                    </button>
                  )}
                  <button
                    aria-label="사진 빼기"
                    onClick={() => setPhotos(photos.filter((x) => x !== u))}
                    className="absolute -top-1.5 -right-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-gray-900 text-white"
                  >
                    <X size={13} />
                  </button>
                </span>
              ))}
              {Array.from({ length: uploading }).map((_, i) => (
                <span key={`up-${i}`} className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl bg-sand">
                  <Loader2 size={18} className="animate-spin text-stone" />
                </span>
              ))}
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => {
                addPhotos(e.target.files);
                e.target.value = "";
              }}
            />
          </section>
        </>
      )}

      {/* 남기기 */}
      <div className="fixed bottom-0 left-1/2 z-30 flex w-full max-w-[430px] -translate-x-1/2 gap-2 border-t border-line bg-background/95 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur">
        {place && tags.length > 0 && (
          <button
            onClick={() => setPreviewOpen(true)}
            className="flex h-13 shrink-0 items-center gap-1 rounded-2xl border border-line bg-surface px-4 text-[14px] font-semibold text-foreground"
          >
            <Eye size={17} /> 미리보기
          </button>
        )}
        <button
          onClick={submit}
          disabled={!canSubmit}
          className="h-13 min-w-0 flex-1 rounded-2xl bg-primary text-[16px] font-bold text-white active:bg-primary-strong disabled:bg-gray-200 disabled:text-gray-400"
        >
          {busy ? "저장하는 중…" : uploading ? "사진 올리는 중…" : !place ? "가게를 골라 주세요" : !tags.length ? "칩을 1개 이상 골라 주세요" : editId ? "고친 내용 저장" : "추천 남기기"}
        </button>
      </div>
      <WorkplaceSheet open={workplaceOpen} onClose={() => setWorkplaceOpen(false)} workplace={wp.workplace} onSave={wp.save} onRemove={wp.remove} />
      {/* 미리보기: 피드에 이렇게 보여요 */}
      <BottomSheet open={previewOpen} onClose={() => setPreviewOpen(false)} title="👀 피드에 이렇게 보여요">
        {place && (
          <div className="pointer-events-none px-4 pb-6" aria-hidden>
            <PostCard
              post={{
                id: "preview",
                title: meta.title || autoOfficeTitle(place.kind, tags, place.name),
                meta,
                place: { id: place.id, name: place.name, kind: place.kind, category: place.category, address: "", x: place.x, y: place.y },
                tags,
                tip: tip.trim() || null,
                photos,
                likes: 0,
                likedByMe: false,
                comments: 0,
                saves: 0,
                savedByMe: false,
                mine: false,
                author: { nickname: app.nickname || "나", label: authorLabel(wp.workplace) },
                createdAt: new Date().toISOString(),
              }}
            />
          </div>
        )}
      </BottomSheet>
    </div>
  );
}

function Gate({ emoji, title, body, button, onClick }: { emoji: string; title: string; body?: string; button: string; onClick: () => void }) {
  return (
    <div className="flex min-h-[60dvh] flex-col items-center justify-center px-8 text-center">
      <p className="text-5xl">{emoji}</p>
      <h2 className="mt-4 text-lg font-bold">{title}</h2>
      {body && <p className="mt-1 text-sm leading-relaxed text-stone">{body}</p>}
      <button onClick={onClick} className="mt-6 h-12 w-full rounded-2xl bg-primary font-bold text-white active:bg-primary-strong">
        {button}
      </button>
    </div>
  );
}

/** 식당·카페만 찾는 검색 (내 직장 근처 5km 정확도 순 → 없으면 전국) */
function OfficePlaceSearch({ center, onPick }: { center: { x: number; y: number } | null; onPick: (p: Picked) => void }) {
  const [q, setQ] = useState("");
  const [list, setList] = useState<(PlaceSuggestion & { kind: OfficeKind; officeCategory: OfficeCategory })[]>([]);
  const [nearby, setNearby] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const text = q.trim();
    if (!text) {
      setList([]);
      setError(null);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const p = new URLSearchParams({ q: text });
        if (center) {
          p.set("x", String(center.x));
          p.set("y", String(center.y));
        }
        const res = await fetch(`/api/office/place-search?${p}`, { signal: ctrl.signal });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || "가게를 찾지 못했어요");
        setList(d.places ?? []);
        setNearby(!!d.nearby);
        setError(null);
      } catch (e) {
        if ((e as Error).name !== "AbortError") setError((e as Error).message);
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }, 250);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q, center]);

  return (
    <div>
      <div className="relative">
        <Search size={18} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-gray-400" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          autoFocus
          maxLength={40}
          enterKeyHint="search"
          placeholder="가게 이름 검색 (예: 판교 국밥)"
          className="h-12 w-full rounded-2xl border border-line bg-surface pr-10 pl-10 text-[15px] outline-none focus:ring-2 focus:ring-primary"
        />
        {loading && <Loader2 size={16} className="absolute top-1/2 right-3.5 -translate-y-1/2 animate-spin text-gray-400" />}
      </div>
      {q.trim() && (
        <div className="mt-2 overflow-hidden rounded-2xl border border-line bg-surface">
          {error ? (
            <p className="px-4 py-3 text-sm text-stone">{error}</p>
          ) : list.length === 0 ? (
            <p className="px-4 py-3 text-sm text-stone">{loading ? "찾는 중…" : "식당·카페 검색 결과가 없어요"}</p>
          ) : (
            <>
              <p className="border-b border-line/60 px-4 pt-2.5 pb-2 text-[11px] font-medium text-gray-400">{nearby ? "내 직장 근처 · 정확도 순" : "전국 · 정확도 순"}</p>
              <ul className="max-h-80 overflow-y-auto">
                {list.map((p) => (
                  <li key={p.id}>
                    <button
                      onClick={() =>
                        onPick({
                          id: p.id,
                          name: p.name,
                          kind: p.kind,
                          category: p.officeCategory,
                          sub: `${p.category} · ${p.address}`,
                          x: p.x!,
                          y: p.y!,
                        })
                      }
                      className="flex w-full items-start gap-3 px-4 py-2.5 text-left active:bg-sand"
                    >
                      <MapPin size={16} className="mt-0.5 shrink-0 text-gray-400" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-semibold">{p.name}</span>
                        <span className="block truncate text-xs text-stone">
                          {p.kind === "cafe" ? "카페" : "식당"} · {p.category} · {p.address}
                        </span>
                      </span>
                      {p.distance !== undefined && nearby && (
                        <span className="shrink-0 pt-0.5 text-xs font-medium text-primary">{p.distance < 1000 ? `${p.distance}m` : `${(p.distance / 1000).toFixed(1)}km`}</span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}
