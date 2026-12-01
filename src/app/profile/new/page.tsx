import { ProfileWizard } from "@/components/profile/ProfileWizard";

/** 새 취향 프로필 만들기 (?from=onboarding 이면 회원가입 마지막 단계) */
export default async function NewProfilePage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const { from } = await searchParams;
  return <ProfileWizard onboarding={from === "onboarding"} />;
}
