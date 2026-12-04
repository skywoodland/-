"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Copy, ExternalLink, Eye, Heart, Lock, MessageCircle, PencilLine, Send, Share2, Star, Trash2, Users } from "lucide-react";
import { VoteRow } from "@/components/CollabParts";
import { chipOf } from "@/lib/taste";
import { ProfileAvatar } from "@/components/ProfileAvatar";
import { api } from "@/lib/api";
import { BOOKING_PROVIDERS } from "@/lib/booking";
import { AUDIENCES, type CollabVotes, type CommunityComment, type CourseDetail } from "@/lib/types";
import { useApp } from "@/components/AppProvider";
import { BottomSheet, MockPhoto, OfficialMark, SubHeader, VerifiedMark } from "@/components/ui";
import { CourseMap } from "@/components/CourseMap";
import { RouteArtSection } from "@/components/RouteArtSection";
import { TagPin } from "@/components/PhotoTags";
import { categoryLabel, cn, formatCount, formatMin } from "@/lib/utils";
import { timeSlotText } from "@/lib/timeRange";
import { recordView } from "@/lib/recentViews";

function ago(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "방금";
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}일 전`;
  const d = new Date(iso);
  return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`;
}

export default function CourseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const app = useApp();
  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openTag, setOpenTag] = useState<string | null>(null);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  /** 카카오톡 공유 링크의 서명 (?s=) — 게시 전 코스를 담거나 함께 보기·투표할 때 서버에 같이 보내요 */
  const [token, setToken] = useState<string | null>(null);
  /** [내 코스에 담기] 고르기 창: 함께 보기(원본) / 복사해서 담기 */
  const [saveOpen, setSaveOpen] = useState(false);
  const [voteBusy, setVoteBusy] = useState<string | null>(null);

  useEffect(() => {
    // 카카오톡 공유 링크로 들어왔으면 서명(?s=)을 함께 보내서 로그인 없이 볼 수 있게
    const s = new URLSearchParams(window.location.search).get("s");
    setToken(s);
    api<{ course: CourseDetail }>(`/api/community/${id}${s ? `?s=${encodeURIComponent(s)}` : ""}`)
      .then((d) => {
        setCourse(d.course);
        // [내 계정] > 최근 본 글 (이 기기에만)
        const c = d.course;
        recordView({
          key: `c:${c.id}`,
          kind: "course",
          href: `/community/${c.id}${s ? `?s=${encodeURIComponent(s)}` : ""}`,
          title: c.title,
          sub: `${c.region} · 장소 ${c.points.length}곳`,
          cover: c.coverPhotoUrl,
          kakao: c.official || undefined,
          emoji: c.points[0]?.emoji || "🗺️",
        });
      })
      .catch((e) => setError(e.message));
    // 로그인 상태가 바뀌면 좋아요 여부 등을 다시 받아요
  }, [id, app.loggedIn]);

  if (!course) {
    return (
      <div>
        <SubHeader title="코스" />
        <p className="py-24 text-center text-gray-400">{error ?? "불러오는 중이에요…"}</p>
      </div>
    );
  }

  // 시간표: 서버가 계산한 실제 도착 시각 (게시자가 숨기면 표시 안 함)
  const times: number[] | undefined = course.times;
  const verifiedCount = course.photos.length;
  const comments = course.commentList;
  const setComments = (list: CommunityComment[]) => setCourse({ ...course, commentList: list, comments: list.length });

  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      app.toast("공유 링크를 복사했어요");
    } catch {
      app.toast("링크 복사에 실패했어요");
    }
  };

  const toggleLike = () =>
    app.requireLogin(async () => {
      const prev = course;
      setCourse({ ...course, likedByMe: !course.likedByMe, likes: course.likes + (course.likedByMe ? -1 : 1) });
      try {
        const r = await api<{ liked: boolean; likes: number }>(`/api/community/${course.id}/like`, "POST");
        setCourse((c) => (c ? { ...c, likedByMe: r.liked, likes: r.likes } : c));
      } catch (e) {
        setCourse(prev);
        app.toast(e instanceof Error ? e.message : "좋아요를 반영하지 못했어요");
      }
    });

  const collab = course.collab;
  const myRole = collab?.myRole ?? null;
  /** 공유 링크로 열어서 함께 보기를 고를 수 있어요 */
  const canJoin = myRole === "link" && !!collab?.ready;
  const showVotes = !!collab?.ready && collab.allowVotes && !!myRole;

  const join = () =>
    app.requireLogin(async () => {
      if (busy) return;
      setBusy(true);
      try {
        const mine = await app.joinCourse(course.id, token);
        setSaveOpen(false);
        setCourse((c) => (c && c.collab ? { ...c, collab: { ...c.collab, myRole: c.collab.linkRole, members: c.collab.members + 1 } } : c));
        if (mine.shared?.role === "edit") {
          app.toast("함께 편집하는 코스로 담았어요. 고치면 모두에게 바로 보여요");
          router.push(`/my-courses/${mine.id}`);
        } else app.toast("내 코스 > 함께 보는 코스에 담았어요. 장소마다 동의·반대를 남겨 보세요");
      } catch (e) {
        app.toast(e instanceof Error ? e.message : "함께 보기에 들어가지 못했어요");
      } finally {
        setBusy(false);
      }
    });

  const vote = (stopKey: string, value: 1 | -1 | 0) =>
    app.requireLogin(async () => {
      if (voteBusy) return;
      setVoteBusy(stopKey);
      try {
        const r = await api<{ votes: CollabVotes; joined: boolean }>(`/api/community/${course.id}/vote`, "POST", { stopKey, value, s: token ?? undefined });
        setCourse((c) => (c && c.collab ? { ...c, collab: { ...c.collab, votes: r.votes, ...(r.joined ? { myRole: c.collab.linkRole, members: c.collab.members + 1 } : {}) } } : c));
        if (r.joined) {
          app.toast("투표했어요. 이 코스는 내 코스 > 함께 보는 코스에서 다시 볼 수 있어요");
          app.refreshMe();
        }
      } catch (e) {
        app.toast(e instanceof Error ? e.message : "투표하지 못했어요");
      } finally {
        setVoteBusy(null);
      }
    });

  const saveToMine = () =>
    app.requireLogin(async () => {
      if (busy) return;
      setBusy(true);
      try {
        const mine = await app.remixCourse(course.id, token);
        setSaveOpen(false);
        setCourse((c) => (c ? { ...c, saves: c.saves + (c.isMine || !c.published ? 0 : 1) } : c));
        app.toast("내 코스에 담았어요. 장소와 시간을 마음대로 고쳐 보세요", {
          label: "편집하기",
          onClick: () => router.push(`/my-courses/${mine.id}`),
        });
      } catch (e) {
        app.toast(e instanceof Error ? e.message : "내 코스에 담지 못했어요");
      } finally {
        setBusy(false);
      }
    });

  const submitComment = () =>
    app.requireLogin(async () => {
      const text = draft.trim();
      if (!text || busy) return;
      setBusy(true);
      try {
        const { comment } = await api<{ comment: CommunityComment }>(`/api/community/${course.id}/comments`, "POST", { text });
        setComments([...comments, comment]);
        setDraft("");
      } catch (e) {
        app.toast(e instanceof Error ? e.message : "댓글을 남기지 못했어요");
      } finally {
        setBusy(false);
      }
    });

  const deleteComment = async (cid: string) => {
    try {
      await api(`/api/community/${course.id}/comments?commentId=${cid}`, "DELETE");
      setComments(comments.filter((c) => c.id !== cid));
    } catch (e) {
      app.toast(e instanceof Error ? e.message : "댓글을 지우지 못했어요");
    }
  };

  const author = course.author;
  return (
    <div className="pb-24" onClick={() => setOpenTag(null)}>
      <SubHeader
        title={course.region}
        right={
          <button aria-label="공유" onClick={share} className="flex h-10 w-10 items-center justify-center rounded-full active:bg-gray-100">
            <Share2 size={20} />
          </button>
        }
      />

      <CourseMap points={course.stops.map(({ place: p }) => ({ emoji: p.emoji, name: p.name, x: p.x, y: p.y }))} />

      <section className="px-4 pt-5">
        {course.isMine && (
          <div className="mb-3 flex items-center gap-2 rounded-xl bg-gray-50 px-3 py-2 text-xs text-gray-600">
            {course.published ? "내가 게시한 코스예요" : "아직 게시하지 않은 내 코스예요 (나만 볼 수 있어요)"}
            <Link href={`/my-courses/${course.id}/publish`} className="ml-auto font-semibold text-primary">
              인증·게시 관리
            </Link>
          </div>
        )}
        {(myRole === "link" || myRole === "view" || myRole === "edit") && (
          <div className="mb-3 flex items-center gap-2.5 rounded-2xl border border-line bg-surface px-3.5 py-3">
            <Users size={18} className="shrink-0 text-primary" />
            <p className="min-w-0 flex-1 text-[13px] leading-snug">
              <b className="font-semibold">{myRole === "link" ? `${course.author.nickname}님이 공유한 코스예요` : "함께 보는 코스예요"}</b>
              <span className="block text-[11.5px] text-stone">
                {collab?.linkRole === "edit" ? "함께 편집할 수 있어요" : "보기와 투표만 할 수 있어요"}
                {showVotes ? " · 장소마다 👍 동의 👎 반대를 남겨 주세요" : ""}
                {collab && collab.members > 0 ? ` · ${collab.members + 1}명이 보고 있어요` : ""}
              </span>
            </p>
            {myRole === "edit" && (
              <Link href={`/my-courses/${course.id}`} className="shrink-0 rounded-full bg-primary px-3 py-1.5 text-xs font-bold text-white">
                편집하기
              </Link>
            )}
          </div>
        )}
        <div className="flex items-start gap-1.5">
          <h1 className="flex-1 text-[21px] leading-snug font-extrabold">{course.title}</h1>
          {course.official ? <OfficialMark size="md" className="mt-1" /> : course.verified && <VerifiedMark className="text-2xl" />}
        </div>
        {course.summary && <p className="mt-2 text-[15px] text-gray-600">{course.summary}</p>}
        {/* 게시자가 쓴 소개글·추천 대상·해시태그 */}
        {course.intro && <p className="mt-3 rounded-2xl bg-sand/60 px-4 py-3 text-[14px] leading-relaxed whitespace-pre-line text-gray-700">{course.intro}</p>}
        {((course.audience?.length ?? 0) > 0 || (course.hashtags?.length ?? 0) > 0) && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {course.audience?.map((a) => (
              <span key={a} className="rounded-full bg-primary-soft px-2.5 py-1 text-xs font-semibold text-primary">
                {AUDIENCES.find((x) => x.id === a)?.label} 추천
              </span>
            ))}
            {course.hashtags?.map((t) => (
              <span key={t} className="rounded-full bg-sand px-2.5 py-1 text-xs font-semibold text-gray-700">
                #{t}
              </span>
            ))}
          </div>
        )}
        <p className="mt-1 text-xs text-gray-400">
          {course.day}요일 · {timeSlotText(course.timeSlot)} · {ago(course.publishedAt)} 게시
        </p>
        {course.official ? (
          <p className="mt-2 inline-flex rounded-full bg-sand px-2.5 py-1 text-xs font-semibold text-stone">
            맘대로 운영팀이 지역마다 직접 고른 코스예요 · 사진은 카카오맵 대표 사진
          </p>
        ) : course.verified ? (
          <p className="mt-2 inline-flex rounded-full bg-primary-soft px-2.5 py-1 text-xs font-semibold text-primary">
            🏅 작성자가 모든 장소를 실제로 방문해 사진으로 인증했어요
          </p>
        ) : verifiedCount > 0 ? (
          <p className="mt-2 inline-flex rounded-full bg-sage px-2.5 py-1 text-xs font-semibold text-sage-ink">
            📸 {course.stops.length}곳 중 {verifiedCount}곳을 사진으로 인증했어요
          </p>
        ) : null}

        {/* 인증 코스 그림 지도 (주인은 만들기, 다른 사람은 보기) */}
        <RouteArtSection courseId={course.id} className="mt-4" />

        {/* 게시자 취향 카드 (운영팀 코스는 운영팀 소개) */}
        {course.official ? (
          <div className="mt-5 flex items-center gap-3 rounded-2xl bg-gray-50 p-4">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ink" aria-hidden>
              <span className="h-2.5 w-2.5 rounded-full bg-primary" />
            </span>
            <div>
              <p className="text-sm font-bold">{author.nickname}</p>
              <p className="text-xs text-gray-500">맘대로 운영팀이 동네를 골라 직접 짠 추천 코스예요. 내 코스로 담아 마음대로 바꿔 보세요.</p>
            </div>
          </div>
        ) : (
        <div className="mt-5 rounded-2xl bg-gray-50 p-4">
          <div className="flex items-center gap-2">
            <ProfileAvatar emoji={author.profile ? author.profile.emoji : "🙂"} url={author.profile?.avatarUrl} className="h-10 w-10 bg-white text-xl shadow-sm" />
            <div>
              <p className="text-sm font-bold">{author.nickname}</p>
              <p className="text-xs text-gray-500">{author.profile ? `'${author.profile.name}' 프로필로 만든 코스` : "게시자"}</p>
            </div>
          </div>
          {author.profile ? (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {author.profile.tasteCardIds.map((tid) => {
                const t = chipOf(tid);
                return t ? (
                  <span key={tid} className="rounded-full bg-white px-2.5 py-1 text-xs font-medium shadow-sm">
                    {t.emoji} {t.label}
                  </span>
                ) : null;
              })}
            </div>
          ) : (
            <p className="mt-3 flex items-center gap-1 text-xs text-gray-400">
              <Lock size={12} /> 게시자가 취향 카드를 비공개로 설정했어요
            </p>
          )}
        </div>
        )}
      </section>

      {/* 타임라인 */}
      <section className="mt-6 px-4">
        <h2 className="mb-1 text-[17px] font-bold">코스 타임라인</h2>
        <p className="mb-4 text-xs text-gray-400">사진 위 + 는 메뉴, # 는 스팟 정보예요. 눌러서 확인해 보세요.</p>
        <ol className="relative flex flex-col gap-7 border-l-2 border-dashed border-gray-200 pl-5">
          {course.stops.map((st, i) => {
            const p = st.place;
            const photo = course.photos.find((x) => x.stopIndex === i);
            const booking = photo?.bookingUrl ? BOOKING_PROVIDERS.find((b) => b.id === photo.bookingProvider) : null;
            return (
              <li key={`${p.id}-${i}`} className="relative">
                <span className="absolute top-0 -left-[31px] flex h-6 w-6 items-center justify-center rounded-full bg-primary text-xs font-bold text-white ring-4 ring-white">
                  {i + 1}
                </span>
                <p className="flex items-center gap-1.5 text-xs font-semibold text-primary">
                  {times ? formatMin(times[i]) : `${i + 1}번째`}
                  {photo && <span className="rounded-full bg-sage px-1.5 py-0.5 text-[10.5px] text-sage-ink">📸 인증</span>}
                </p>
                <p className="mt-0.5 text-base font-bold">
                  {p.name} <span className="text-xs font-normal text-gray-400">{categoryLabel(p.category)}</span>
                </p>
                {photo ? (
                  <div className="relative mt-2 aspect-square overflow-hidden rounded-2xl bg-gray-100">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={photo.photoUrl} alt={`${p.name} 인증 사진`} loading="lazy" className="h-full w-full object-cover" />
                    {photo.tags.map((t, ti) => (
                      <TagPin
                        key={ti}
                        tag={t}
                        open={openTag === `${i}-${ti}`}
                        onToggle={() => setOpenTag(openTag === `${i}-${ti}` ? null : `${i}-${ti}`)}
                      />
                    ))}
                  </div>
                ) : (
                  <MockPhoto place={p} className="mt-2 aspect-[16/9] rounded-2xl" emojiSize="text-6xl" credit={course.official}>
                    {!course.official && (
                      <span className="absolute right-2 bottom-2 rounded-md bg-white/80 px-1.5 py-0.5 text-[10px] text-gray-500">인증 사진 없음</span>
                    )}
                  </MockPhoto>
                )}
                {booking && photo?.bookingUrl && (
                  <a
                    href={photo.bookingUrl}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    onClick={(e) => e.stopPropagation()}
                    className="mt-2 flex h-10 items-center justify-center gap-1.5 rounded-xl border border-gray-200 text-sm font-semibold text-gray-700"
                  >
                    {booking.label}에서 예약하기 <ExternalLink size={14} />
                  </a>
                )}
                {/* 게시자가 더 올린 사진 */}
                {st.extraPhotos && st.extraPhotos.length > 0 && (
                  <div className="no-scrollbar mt-2 flex gap-1.5 overflow-x-auto">
                    {st.extraPhotos.map((u, k) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img key={u} src={u} alt={`${p.name} 사진 ${k + 2}`} loading="lazy" className="h-28 w-28 shrink-0 rounded-xl object-cover" />
                    ))}
                  </div>
                )}
                {/* 별점·한줄평 */}
                {(st.rating || st.review) && (
                  <div className="mt-2 rounded-xl bg-sand/60 px-3 py-2">
                    {st.rating && (
                      <span className="flex items-center gap-0.5" role="img" aria-label={`별점 ${st.rating}점`}>
                        {[1, 2, 3, 4, 5].map((k) => (
                          <Star key={k} size={14} className={k <= st.rating! ? "fill-primary text-primary" : "text-line-strong"} />
                        ))}
                      </span>
                    )}
                    {st.review && <p className="mt-0.5 text-[13.5px] text-gray-700">“{st.review}”</p>}
                  </div>
                )}
                {(typeof st.cost === "number" || st.note) && (
                  <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-stone">
                    {typeof st.cost === "number" && <span className="font-num">1인 약 {st.cost.toLocaleString()}원</span>}
                    {st.note && <span>📝 {st.note}</span>}
                  </p>
                )}
                {p.summary?.[0] && <p className="mt-2 text-sm text-gray-600">{p.summary[0]}</p>}
                {course.official && p.reason && <p className="mt-0.5 text-sm text-stone">{p.reason}</p>}
                {showVotes && collab && (
                  <VoteRow className="mt-2.5" vote={collab.votes[st.key]} busy={voteBusy === st.key} onVote={(v) => vote(st.key, v)} />
                )}
              </li>
            );
          })}
        </ol>
      </section>

      {/* 하단 고정 바 */}
      <div className="fixed bottom-0 left-1/2 z-30 flex w-full max-w-[430px] -translate-x-1/2 items-center gap-2 border-t border-line bg-background/92 backdrop-blur px-4 pt-2.5 pb-[max(10px,env(safe-area-inset-bottom))]">
        <button
          onClick={(e) => {
            e.stopPropagation();
            toggleLike();
          }}
          disabled={!course.published}
          className={cn("flex w-14 flex-col items-center text-[11px] font-medium disabled:opacity-40", course.likedByMe ? "text-primary" : "text-gray-500")}
          aria-pressed={course.likedByMe}
          aria-label="좋아요"
        >
          <Heart size={24} fill={course.likedByMe ? "currentColor" : "none"} />
          {formatCount(course.likes)}
        </button>
        <button
          onClick={(e) => {
            e.stopPropagation();
            setCommentsOpen(true);
          }}
          className="flex w-14 flex-col items-center text-[11px] font-medium text-gray-500"
          aria-label="댓글"
        >
          <MessageCircle size={24} />
          {comments.length}
        </button>
        {myRole === "owner" || myRole === "edit" ? (
          <Link
            href={`/my-courses/${course.id}`}
            onClick={(e) => e.stopPropagation()}
            className="flex h-12 flex-1 items-center justify-center gap-1.5 rounded-2xl bg-primary text-[15px] font-bold text-white active:bg-primary-strong"
          >
            <PencilLine size={17} /> {myRole === "owner" ? "편집하기" : "함께 편집하기"}
          </Link>
        ) : (
          <button
            onClick={(e) => {
              e.stopPropagation();
              // 공유 링크로 열었으면 함께 보기(원본)와 복사 중에서 골라요
              if (canJoin) app.requireLogin(() => setSaveOpen(true));
              else saveToMine();
            }}
            disabled={busy || (!course.published && !myRole)}
            className="h-12 flex-1 rounded-2xl bg-primary text-[15px] font-bold text-white active:bg-primary-strong disabled:opacity-50"
          >
            {myRole === "view" ? "복사해서 내 것으로 고치기" : "내 코스로 담기"}
          </button>
        )}
      </div>

      <BottomSheet open={saveOpen} onClose={() => setSaveOpen(false)} title="어떻게 담을까요?">
        <div className="flex flex-col gap-2.5 px-5 pb-6">
          <button
            onClick={join}
            disabled={busy}
            className="rounded-2xl border border-primary bg-primary-soft/50 p-4 text-left active:bg-primary-soft disabled:opacity-60"
          >
            <span className="flex items-center gap-1.5 text-[15px] font-bold text-primary">
              {collab?.linkRole === "edit" ? <PencilLine size={17} /> : <Eye size={17} />}
              {collab?.linkRole === "edit" ? "함께 편집하기" : "함께 보기"}
              <span className="ml-auto rounded-full bg-primary px-2 py-0.5 text-[10.5px] text-white">추천</span>
            </span>
            <span className="mt-1 block text-[12.5px] leading-relaxed text-gray-700">
              {collab?.linkRole === "edit"
                ? "원본 코스를 같이 고쳐요. 누가 바꾸면 모두에게 바로 보이고 알림이 가요."
                : "원본 코스를 내 코스 목록에 두고 바뀌는 걸 같이 봐요. 장소마다 동의·반대를 남길 수 있어요."}
            </span>
          </button>
          <button
            onClick={saveToMine}
            disabled={busy}
            className="rounded-2xl border border-line bg-surface p-4 text-left active:bg-sand disabled:opacity-60"
          >
            <span className="flex items-center gap-1.5 text-[15px] font-bold">
              <Copy size={16} /> 복사해서 담기
            </span>
            <span className="mt-1 block text-[12.5px] leading-relaxed text-stone">내 것으로 따로 복사해서 마음대로 고쳐요. 원본과는 연결되지 않아요.</span>
          </button>
        </div>
      </BottomSheet>

      <BottomSheet open={commentsOpen} onClose={() => setCommentsOpen(false)} title={`댓글 ${comments.length}`}>
        <ul className="flex flex-col gap-4 px-5 pb-4">
          {comments.map((c) => (
            <li key={c.id}>
              <p className="flex items-center text-sm">
                <b className="mr-1.5">{c.nickname}</b>
                <span className="text-xs text-gray-400">{ago(c.createdAt)}</span>
                {c.mine && (
                  <button aria-label="댓글 삭제" onClick={() => deleteComment(c.id)} className="ml-auto p-1 text-gray-300">
                    <Trash2 size={14} />
                  </button>
                )}
              </p>
              <p className="mt-0.5 text-sm break-words whitespace-pre-line text-gray-700">{c.text}</p>
            </li>
          ))}
          {comments.length === 0 && <li className="py-6 text-center text-sm text-gray-400">첫 댓글을 남겨 보세요.</li>}
        </ul>
        {course.published && (
          <form
            className="sticky bottom-0 flex gap-2 border-t border-line bg-background/92 backdrop-blur px-4 py-3"
            onSubmit={(e) => {
              e.preventDefault();
              submitComment();
            }}
          >
            <input
              value={draft}
              maxLength={300}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="코스에 대한 생각을 남겨 주세요"
              className="h-11 flex-1 rounded-full bg-gray-100 px-4 text-sm outline-none focus:ring-2 focus:ring-primary"
            />
            <button aria-label="댓글 등록" disabled={busy} className="flex h-11 w-11 items-center justify-center rounded-full bg-primary text-white">
              <Send size={18} />
            </button>
          </form>
        )}
      </BottomSheet>
    </div>
  );
}
