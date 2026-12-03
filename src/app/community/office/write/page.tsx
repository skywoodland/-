"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Camera, Loader2, MapPin, Search, Trash2, X } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { SubHeader } from "@/components/ui";
import { PlaceThumb } from "@/components/office/cards";
import { WorkplaceSheet } from "@/components/office/sheets";
import { useWorkplace } from "@/components/office/hooks";
import { api } from "@/lib/api";
import { uploadOfficePhoto } from "@/lib/upload";
import {
  MAX_OFFICE_TAGS,
  OFFICE_CHIPS,
  OFFICE_PHOTO_MAX,
  OFFICE_TIP_MAX,
  type OfficeCategory,
  type OfficeKind,
  type OfficePostDto,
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

  const submit = async () => {
    if (!place || !tags.length || busy || uploading) return;
    setBusy(true);
    try {
      if (editId) {
        await api(`/api/office/posts/${editId}`, "PATCH", { tags, tip, photos });
        app.toast("추천을 고쳤어요");
      } else {
        const r = await api<{ updated: boolean }>("/api/office/posts", "POST", { place: { id: place.id, name: place.name, x: place.x, y: place.y }, tags, tip, photos });
        app.toast(r.updated ? "이 가게에 남긴 추천을 새로 고쳤어요" : "추천을 남겼어요. 고마워요!");
      }
      router.replace("/community/office");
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

          {/* 3. 한줄 꿀팁 */}
          <section className="px-5 pt-7">
            <h2 className="text-[17px] font-bold">
              한줄 꿀팁 <span className="text-[13px] font-medium text-stone">(선택)</span>
            </h2>
            <div className="relative mt-2">
              <textarea
                value={tip}
                onChange={(e) => setTip(e.target.value.slice(0, OFFICE_TIP_MAX))}
                rows={3}
                placeholder={place.kind === "cafe" ? "예: 2층 창가 자리가 조용해서 점심 후 일하기 좋아요" : "예: 12시 10분 전에 가면 바로 앉아요. 제육 정식 추천!"}
                className="w-full resize-none rounded-2xl border border-line bg-surface px-4 py-3 text-[15px] leading-relaxed outline-none focus:ring-2 focus:ring-primary"
              />
              <span className="font-num absolute right-3 bottom-2.5 text-[11px] text-stone">
                {tip.length}/{OFFICE_TIP_MAX}
              </span>
            </div>
          </section>

          {/* 4. 사진 */}
          <section className="px-5 pt-6">
            <h2 className="text-[17px] font-bold">
              사진 <span className="text-[13px] font-medium text-stone">(선택 · {OFFICE_PHOTO_MAX}장까지)</span>
            </h2>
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
              {photos.map((u) => (
                <span key={u} className="relative h-20 w-20 shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={u} alt="" className="h-full w-full rounded-xl object-cover" />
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
      <div className="fixed bottom-0 left-1/2 z-30 w-full max-w-[430px] -translate-x-1/2 border-t border-line bg-background/95 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur">
        <button
          onClick={submit}
          disabled={!canSubmit}
          className="h-13 w-full rounded-2xl bg-primary text-[16px] font-bold text-white active:bg-primary-strong disabled:bg-gray-200 disabled:text-gray-400"
        >
          {busy ? "저장하는 중…" : uploading ? "사진 올리는 중…" : !place ? "가게를 골라 주세요" : !tags.length ? "칩을 1개 이상 골라 주세요" : editId ? "고친 내용 저장" : "추천 남기기"}
        </button>
      </div>
      <WorkplaceSheet open={workplaceOpen} onClose={() => setWorkplaceOpen(false)} workplace={wp.workplace} onSave={wp.save} onRemove={wp.remove} />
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
