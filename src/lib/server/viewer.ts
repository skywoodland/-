import { auth } from "@/auth";
import { missingAuthEnv } from "./session";

/** 로그인 없이 여는 API에서 보는 사람 id (없거나 설정이 없으면 null) */
export async function viewerIdOf(): Promise<string | null> {
  if (missingAuthEnv().length) return null;
  try {
    return (await auth())?.user?.id ?? null;
  } catch {
    return null;
  }
}
