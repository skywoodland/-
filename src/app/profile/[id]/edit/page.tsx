import { ProfileWizard } from "@/components/profile/ProfileWizard";

/** 취향 프로필 편집 (만들기와 같은 4단계 화면을 재사용) */
export default async function EditProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ProfileWizard profileId={id} />;
}
