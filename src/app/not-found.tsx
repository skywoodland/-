import Link from "next/link";

export const metadata = { title: "페이지를 찾을 수 없어요 — 맘대로" };

export default function NotFound() {
  return (
    <div className="flex min-h-[80dvh] flex-col items-center justify-center px-8 text-center">
      <p className="text-5xl">🧭</p>
      <p className="mt-5 font-num text-sm text-stone">404</p>
      <h1 className="mt-1 text-lg font-bold">길을 잃었어요</h1>
      <p className="mt-2 text-sm leading-relaxed text-stone">
        주소가 바뀌었거나 지워진 페이지예요.
        <br />
        다른 사람들의 코스부터 구경해 보세요.
      </p>
      <Link
        href="/community"
        className="mt-6 flex h-12 w-full items-center justify-center rounded-2xl bg-primary font-bold text-white active:bg-primary-strong"
      >
        커뮤니티로 가기
      </Link>
      <Link href="/my-courses" className="mt-2 flex h-12 w-full items-center justify-center rounded-2xl font-semibold text-stone">
        내 코스 보기
      </Link>
    </div>
  );
}
