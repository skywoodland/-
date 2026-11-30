import { redirect } from "next/navigation";

// 앱 첫 진입은 [커뮤니티] 탭
export default function Home() {
  redirect("/community");
}
