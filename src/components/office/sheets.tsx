"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Building2, Check, Flag, Globe, Loader2, LocateFixed, MapPin, Pencil, Search, Trash2 } from "lucide-react";
import { BottomSheet } from "@/components/ui";
import { PlaceSearch } from "@/components/PlaceSearch";
import { useApp } from "@/components/AppProvider";
import { api } from "@/lib/api";
import { findMySpot } from "@/lib/geo";
import {
  OFFICE_CHIPS,
  OFFICE_RADII,
  OFFICE_REPORT_REASONS,
  radiusLabel,
  type OfficeCenter,
  type OfficeChipGroup,
  type OfficeKind,
  type OfficePostDto,
  type OfficeRadius,
  type WorkplaceDto,
} from "@/lib/office";
import type { PlaceSuggestion } from "@/lib/types";
import { cn } from "@/lib/utils";

type Area = { name: string; address: string; x: number; y: number };

/* ---------------- 어디 근처를 볼까요? ---------------- */

export function CenterSheet({
  open,
  onClose,
  center,
  radius,
  all,
  workplace,
  onPick,
  onRadius,
  onSetupWorkplace,
}: {
  open: boolean;
  onClose: () => void;
  center: OfficeCenter | null;
  /** [전체 보기]를 고른 상태 */
  all: boolean;
  radius: OfficeRadius;
  workplace: WorkplaceDto | null;
  /** null이면 전체 보기 */
  onPick: (c: OfficeCenter | null) => void;
  onRadius: (r: OfficeRadius) => void;
  onSetupWorkplace: () => void;
}) {
  const app = useApp();
  const [q, setQ] = useState("");
  const [areas, setAreas] = useState<Area[]>([]);
  const [searching, setSearching] = useState(false);
  const [locating, setLocating] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setQ("");
      setAreas([]);
      setErr(null);
    }
  }, [open]);

  // 입력이 멈추고 0.3초 뒤 검색
  useEffect(() => {
    const text = q.trim();
    if (!text) {
      setAreas([]);
      return;
    }
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const d = await api<{ areas: Area[] }>(`/api/office/areas?q=${encodeURIComponent(text)}`);
        setAreas(d.areas);
      } catch {
        setAreas([]);
      } finally {
        setSearching(false);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const pick = (c: OfficeCenter | null) => {
    onPick(c);
    onClose();
  };

  const pickHere = () =>
    app.requireLogin(async () => {
      setErr(null);
      setLocating(true);
      try {
        const s = await findMySpot();
        pick({ source: "here", name: s.name, x: s.x, y: s.y });
      } catch (e) {
        setErr(e instanceof Error ? e.message : "지금 위치를 찾지 못했어요");
      } finally {
        setLocating(false);
      }
    });

  const isOn = (src: OfficeCenter["source"]) => center?.source === src;

  return (
    <BottomSheet open={open} onClose={onClose} title="어디 근처를 볼까요?">
      <div className="px-5 pb-6">
        <div className="grid grid-cols-3 gap-2">
          {workplace ? (
            <button
              onClick={() => pick({ source: "workplace", name: workplace.areaName, x: workplace.x, y: workplace.y })}
              className={cn(
                "flex h-14 min-w-0 flex-col items-start justify-center rounded-2xl border px-3 text-left",
                isOn("workplace") ? "border-primary bg-primary-soft" : "border-line bg-sand",
              )}
            >
              <span className="flex items-center gap-1 text-[13px] font-bold">
                <Building2 size={15} className="text-primary" /> 내 직장
              </span>
              <span className="w-full truncate text-[11px] text-stone">{workplace.areaName} 근처</span>
            </button>
          ) : (
            <button
              onClick={() => app.requireLogin(onSetupWorkplace)}
              className="flex h-14 min-w-0 flex-col items-start justify-center rounded-2xl border border-dashed border-line-strong px-3 text-left"
            >
              <span className="flex items-center gap-1 text-[13px] font-bold whitespace-nowrap">
                <Building2 size={15} className="shrink-0 text-primary" /> 내 직장
              </span>
              <span className="w-full truncate text-[11px] text-stone">{app.loggedIn ? "등록하기" : "로그인 후 사용"}</span>
            </button>
          )}
          <button
            onClick={pickHere}
            disabled={locating}
            className={cn(
              "flex h-14 min-w-0 flex-col items-start justify-center rounded-2xl border px-3 text-left",
              isOn("here") ? "border-primary bg-primary-soft" : "border-line bg-sand",
            )}
          >
            <span className="flex items-center gap-1 text-[13px] font-bold">
              {locating ? <Loader2 size={15} className="animate-spin" /> : <LocateFixed size={15} className="text-primary" />} 내 위치
            </span>
            <span className="w-full truncate text-[11px] text-stone">
              {locating ? "위치 찾는 중…" : isOn("here") ? `${center!.name} 근처` : app.loggedIn ? "지금 있는 곳 근처" : "로그인 후 사용"}
            </span>
          </button>
          <button
            onClick={() => pick(null)}
            aria-pressed={all}
            className={cn(
              "flex h-14 min-w-0 flex-col items-start justify-center rounded-2xl border px-3 text-left",
              all ? "border-primary bg-primary-soft" : "border-line bg-sand",
            )}
          >
            <span className="flex items-center gap-1 text-[13px] font-bold">
              <Globe size={15} className="text-primary" /> 전체 보기
            </span>
            <span className="w-full truncate text-[11px] text-stone">거리 상관없이</span>
          </button>
        </div>
        {err && <p className="mt-2 text-xs text-primary-strong">{err}</p>}

        <div className="relative mt-4">
          <Search size={17} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-gray-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            maxLength={30}
            enterKeyHint="search"
            placeholder="역·동네 이름으로 찾기 (예: 판교역)"
            className="h-12 w-full rounded-2xl border border-line bg-surface pr-10 pl-10 text-[15px] outline-none focus:ring-2 focus:ring-primary"
          />
          {searching && <Loader2 size={16} className="absolute top-1/2 right-3.5 -translate-y-1/2 animate-spin text-gray-400" />}
        </div>
        {q.trim() ? (
          <ul className="mt-2 max-h-64 overflow-y-auto rounded-2xl border border-line bg-surface">
            {areas.length === 0 && <li className="px-4 py-3 text-sm text-stone">{searching ? "찾는 중…" : "검색 결과가 없어요"}</li>}
            {areas.map((a) => (
              <li key={`${a.name}-${a.x}`}>
                <button onClick={() => pick({ source: "area", name: a.name, x: a.x, y: a.y })} className="flex w-full items-start gap-3 px-4 py-2.5 text-left active:bg-sand">
                  <MapPin size={16} className="mt-0.5 shrink-0 text-gray-400" />
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] font-semibold">{a.name}</span>
                    <span className="block truncate text-xs text-stone">{a.address}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}

        <p className="mt-5 mb-2 text-[11px] font-medium text-gray-400">{all ? "얼마나 가까운 곳까지 볼까요? (위치를 고르면 적용돼요)" : "얼마나 가까운 곳까지 볼까요?"}</p>
        <div className="grid grid-cols-3 gap-1 rounded-full bg-sand p-1">
          {OFFICE_RADII.map((r) => (
            <button
              key={r}
              onClick={() => onRadius(r)}
              aria-pressed={radius === r}
              className={cn("h-9 rounded-full text-[13px] font-semibold", radius === r ? "bg-surface text-foreground shadow-sm" : "text-stone")}
            >
              {radiusLabel(r)}
              <span className="ml-1 text-[11px] font-normal text-stone">{r === 500 ? "· 5분" : r === 1000 ? "· 15분" : "· 30분"}</span>
            </button>
          ))}
        </div>
      </div>
    </BottomSheet>
  );
}

/* ---------------- 내 직장 등록 ---------------- */

export function WorkplaceSheet({
  open,
  onClose,
  workplace,
  onSave,
  onRemove,
}: {
  open: boolean;
  onClose: () => void;
  workplace: WorkplaceDto | null;
  onSave: (w: { placeName: string; companyName: string; showCompany: boolean; x: number; y: number }) => Promise<WorkplaceDto>;
  onRemove: () => Promise<void>;
}) {
  const app = useApp();
  const [query, setQuery] = useState("");
  const [place, setPlace] = useState<{ name: string; address: string; x: number; y: number } | null>(null);
  const [showCompany, setShowCompany] = useState(false);
  const [companyName, setCompanyName] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    if (workplace) {
      setPlace({ name: workplace.placeName, address: `${workplace.areaName} 근처`, x: workplace.x, y: workplace.y });
      setShowCompany(workplace.showCompany);
      setCompanyName(workplace.companyName);
    } else {
      setPlace(null);
      setShowCompany(false);
      setCompanyName("");
    }
  }, [open, workplace]);

  const onPick = (name: string, p?: PlaceSuggestion) => {
    if (!p?.x || !p?.y) {
      app.toast("목록에서 회사나 건물을 골라 주세요");
      return;
    }
    setPlace({ name: p.name, address: p.address, x: p.x, y: p.y });
    setCompanyName(cleanCompany(p.name));
  };

  const save = async () => {
    if (!place) return;
    setBusy(true);
    try {
      const w = await onSave({ placeName: place.name, companyName: companyName.trim() || cleanCompany(place.name), showCompany, x: place.x, y: place.y });
      app.toast(workplace ? "내 직장을 바꿨어요" : `내 직장을 등록했어요 · ${w.areaName} 근처`);
      onClose();
    } catch (e) {
      app.toast(e instanceof Error ? e.message : "저장하지 못했어요");
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet open={open} onClose={onClose} title={workplace ? "내 직장" : "내 직장 등록"}>
      <div className="px-5 pb-6">
        {!place ? (
          <>
            <p className="mb-3 text-sm leading-relaxed text-stone">회사나 건물을 찾아 주세요. 그 근처 직장인들의 점심 추천을 먼저 보여 드려요.</p>
            <PlaceSearch
              query={query}
              onQueryChange={setQuery}
              region=""
              placeholder="회사·건물 이름 (예: 판교 테크원타워)"
              listLabel="카카오맵 검색 결과 · 정확도 순"
              autoFocus
              onPick={onPick}
            />
          </>
        ) : (
          <>
            <div className="flex items-center gap-3 rounded-2xl border border-line bg-surface px-3 py-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sand">
                <Building2 size={19} className="text-primary" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-bold">{place.name}</span>
                <span className="block truncate text-xs text-stone">{place.address}</span>
              </span>
              <button onClick={() => setPlace(null)} className="h-9 shrink-0 rounded-full border border-line px-3 text-xs font-semibold text-stone">
                바꾸기
              </button>
            </div>

            <p className="mt-5 mb-2 text-sm font-bold">다른 사람에게 어떻게 보일까요?</p>
            <div className="flex flex-col gap-2">
              <ChoiceCard
                on={!showCompany}
                onClick={() => setShowCompany(false)}
                icon={<MapPin size={17} />}
                title="동네만 표시"
                desc="회사 이름 없이 근처 동네로만 보여요"
                preview="예: 판교역 근처 직장인"
                badge="추천"
              />
              <ChoiceCard
                on={showCompany}
                onClick={() => setShowCompany(true)}
                icon={<Building2 size={17} />}
                title="회사 이름 공개"
                desc="같은 회사 사람들이 알아보기 쉬워요"
                preview={`예: ${companyName.trim() || "회사 이름"} · 판교역 근처`}
              />
            </div>
            {showCompany && (
              <label className="mt-3 block">
                <span className="mb-1 block text-xs font-medium text-stone">보여 줄 회사 이름</span>
                <input
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  maxLength={30}
                  placeholder="예: 맘대로컴퍼니"
                  className="h-12 w-full rounded-2xl border border-line bg-surface px-4 text-[15px] outline-none focus:ring-2 focus:ring-primary"
                />
              </label>
            )}
            <p className="mt-3 text-[11px] leading-relaxed text-stone">회사 위치는 100m 단위로만 저장하고, 정확한 위치는 다른 사람에게 보여 주지 않아요. 언제든 바꾸거나 지울 수 있어요.</p>

            <button
              onClick={save}
              disabled={busy || (showCompany && !companyName.trim())}
              className="mt-5 h-12 w-full rounded-2xl bg-primary font-bold text-white active:bg-primary-strong disabled:bg-gray-200 disabled:text-gray-400"
            >
              {busy ? "저장하는 중…" : workplace ? "저장하기" : "등록하기"}
            </button>
            {workplace && (
              <button
                onClick={async () => {
                  setBusy(true);
                  try {
                    await onRemove();
                    app.toast("내 직장을 지웠어요");
                    onClose();
                  } catch (e) {
                    app.toast(e instanceof Error ? e.message : "지우지 못했어요");
                  } finally {
                    setBusy(false);
                  }
                }}
                className="mt-2 h-10 w-full text-[13px] font-medium text-stone underline underline-offset-2"
              >
                내 직장 지우기
              </button>
            )}
          </>
        )}
      </div>
    </BottomSheet>
  );
}

/** '카카오 판교아지트' → '카카오' 처럼 건물·지점 이름을 떼서 회사 이름 기본값으로 */
function cleanCompany(name: string) {
  const first = name.trim().split(/\s+/)[0] ?? "";
  // '삼성전자 서초사옥' → '삼성전자', 띄어쓰기가 없으면 끝의 건물 표현만 떼요
  const base = name.includes(" ") ? first : name.replace(/(본사|사옥|빌딩|캠퍼스|오피스)$/, "");
  return (base.trim() || name).slice(0, 30);
}

function ChoiceCard({
  on,
  onClick,
  icon,
  title,
  desc,
  preview,
  badge,
}: {
  on: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  title: string;
  desc: string;
  preview: string;
  badge?: string;
}) {
  return (
    <button
      onClick={onClick}
      role="radio"
      aria-checked={on}
      className={cn("flex items-start gap-3 rounded-2xl border px-3.5 py-3 text-left transition-colors", on ? "border-primary bg-primary-soft" : "border-line bg-surface")}
    >
      <span className={cn("mt-0.5", on ? "text-primary" : "text-stone")}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 text-[14px] font-bold">
          {title}
          {badge && <span className="rounded-full bg-sage px-1.5 py-px text-[10px] font-semibold text-sage-ink">{badge}</span>}
        </span>
        <span className="block text-[12px] text-stone">{desc}</span>
        <span className="mt-1 block truncate text-[12px] font-medium text-foreground/80">{preview}</span>
      </span>
      <span className={cn("mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border", on ? "border-primary bg-primary text-white" : "border-line-strong")}>
        {on && <Check size={13} strokeWidth={3} />}
      </span>
    </button>
  );
}

/* ---------------- 글 [⋯] ---------------- */

export function PostMenuSheet({
  post,
  onClose,
  onDeleted,
  onHidden,
}: {
  post: OfficePostDto | null;
  onClose: () => void;
  onDeleted: (id: string) => void;
  onHidden: (id: string) => void;
}) {
  const app = useApp();
  const router = useRouter();
  const [reporting, setReporting] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => setReporting(false), [post]);

  const del = async () => {
    if (!post) return;
    setBusy(true);
    try {
      await api(`/api/office/posts/${post.id}`, "DELETE");
      onDeleted(post.id);
      app.toast("추천을 지웠어요");
      onClose();
    } catch (e) {
      app.toast(e instanceof Error ? e.message : "지우지 못했어요");
    } finally {
      setBusy(false);
    }
  };
  const report = async (reason: string) => {
    if (!post) return;
    setBusy(true);
    try {
      const r = await api<{ hidden?: boolean; already?: boolean }>(`/api/office/posts/${post.id}/report`, "POST", { reason });
      app.toast(r.already ? "이미 신고한 글이에요" : "신고했어요. 확인 후 조치할게요");
      onHidden(post.id);
      onClose();
    } catch (e) {
      app.toast(e instanceof Error ? e.message : "신고하지 못했어요");
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet open={!!post} onClose={onClose} title={reporting ? "어떤 문제가 있나요?" : undefined}>
      <div className="px-3 pb-5">
        {post?.mine ? (
          <>
            <MenuRow icon={<Pencil size={18} />} label="고치기" onClick={() => router.push(`/community/office/write?edit=${post.id}`)} />
            <MenuRow icon={<Trash2 size={18} />} label={busy ? "지우는 중…" : "지우기"} danger onClick={del} />
          </>
        ) : reporting ? (
          OFFICE_REPORT_REASONS.map((r) => <MenuRow key={r} label={r} onClick={() => report(r)} />)
        ) : (
          <MenuRow icon={<Flag size={18} />} label="신고하기" danger onClick={() => app.requireLogin(() => setReporting(true))} />
        )}
      </div>
    </BottomSheet>
  );
}

function MenuRow({ icon, label, onClick, danger }: { icon?: React.ReactNode; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button onClick={onClick} className={cn("flex h-13 w-full items-center gap-3 rounded-xl px-3 text-left text-[15px] font-medium active:bg-sand", danger && "text-primary-strong")}>
      {icon}
      {label}
    </button>
  );
}

/* ---------------- 칩으로 거르기 ---------------- */

/** 피드 [필터]: 종류에 맞는 칩을 여러 개 골라 [적용하기]하면 그 칩을 모두 가진 글만 보여 줘요 ('전체'면 식당·카페 칩을 모두) */
export function ChipFilterSheet({
  open,
  onClose,
  kind,
  value,
  onApply,
}: {
  open: boolean;
  onClose: () => void;
  kind: "all" | OfficeKind;
  value: string[];
  onApply: (tags: string[]) => void;
}) {
  const [draft, setDraft] = useState<string[]>(value);
  useEffect(() => {
    if (open) setDraft(value);
  }, [open, value]);

  const sections: { title?: string; groups: OfficeChipGroup[] }[] =
    kind === "all"
      ? [
          { title: "🍚 식당", groups: OFFICE_CHIPS.restaurant },
          { title: "☕ 카페", groups: OFFICE_CHIPS.cafe },
        ]
      : [{ groups: OFFICE_CHIPS[kind] }];
  const toggle = (k: string) => setDraft((d) => (d.includes(k) ? d.filter((x) => x !== k) : [...d, k]));

  return (
    <BottomSheet open={open} onClose={onClose} title="칩으로 거르기">
      <div className="px-5 pb-2">
        <p className="text-[12px] text-stone">고른 칩을 모두 받은 추천만 보여 줘요</p>
        {sections.map((sec) => (
          <div key={sec.title ?? "one"} className="mt-4">
            {sec.title && <p className="mb-1 text-[14px] font-bold">{sec.title}</p>}
            {sec.groups.map((g) => (
              <div key={g.title} className="mt-2">
                <p className="mb-1.5 text-[12px] font-semibold text-stone">{g.title}</p>
                <div className="flex flex-wrap gap-1.5">
                  {g.chips.map((c) => {
                    const on = draft.includes(c.key);
                    return (
                      <button
                        key={c.key}
                        onClick={() => toggle(c.key)}
                        aria-pressed={on}
                        className={cn(
                          "h-9 rounded-full border px-3 text-[13px] font-medium transition",
                          on ? "border-primary bg-primary-soft text-primary" : "border-line bg-surface text-foreground/80",
                        )}
                      >
                        {c.emoji} {c.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="sticky bottom-0 flex gap-2 border-t border-line bg-surface px-5 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        <button onClick={() => setDraft([])} disabled={!draft.length} className="h-12 rounded-2xl border border-line px-4 text-sm font-semibold text-stone disabled:opacity-40">
          초기화
        </button>
        <button
          onClick={() => {
            onApply(draft);
            onClose();
          }}
          className="h-12 flex-1 rounded-2xl bg-primary text-sm font-bold text-white active:bg-primary-strong"
        >
          {draft.length ? `칩 ${draft.length}개로 보기` : "전체 보기"}
        </button>
      </div>
    </BottomSheet>
  );
}
