/**
 * AI 취향 아바타 (OpenAI 이미지 생성 API). 서버 전용.
 * 프롬프트는 고른 취향 id로만 만들어요 (직접 입력한 글은 넣지 않아요).
 */
import type { TasteDetail } from "@/lib/taste";

export const AVATAR_PER_PROFILE = 2;
export const AVATAR_PER_DAY = Number(process.env.AVATAR_DAILY_LIMIT) || 6;

export const avatarEnabled = () => !!process.env.OPENAI_API_KEY;

const COMPANION: Record<string, string> = {
  solo: "enjoying a peaceful day alone, wearing cozy headphones",
  couple: "on a sweet date, with a small floating heart",
  friends: "hanging out happily with friends, cheerful and playful",
  parents: "on a warm, relaxed outing with family",
  pet: "hugging a cute small puppy",
  etc: "on a fun day out",
};
const MOOD = { A: "trendy, energetic city hotspot vibe", B: "calm, quiet and cozy vibe" };
const FOOD: Record<string, string> = {
  korean: "a bowl of bibimbap",
  snack: "a cup of tteokbokki",
  chinese: "dumplings",
  japanese: "sushi",
  western: "a plate of pasta",
  asian: "a bowl of pho noodles",
  fusion: "a colorful fusion dish",
};
const HOBBY: Record<string, string> = {
  exhibit: "a tiny framed painting",
  shop: "a cute little shopping bag",
  bookstore: "a small stack of books",
  craft: "a pottery cup they made",
  game: "board game dice",
  park: "leaves and a little tree",
  show: "movie tickets and popcorn",
  sports: "a bowling pin",
  spa: "a towel on the head, spa style",
  lp: "a vinyl record",
};
const CAFE = { A: "a pretty dessert and latte", B: "a warm cup of coffee" };
const FINISH = { A: "a glass of wine", B: "a crescent moon" };

export function avatarPrompt(t: TasteDetail): string {
  const props = [
    t.likeFoods[0] && FOOD[t.likeFoods[0]],
    ...t.hobbies.slice(0, 2).map((h) => HOBBY[h]),
    t.swipes.cafe === "A" || t.swipes.cafe === "B" ? CAFE[t.swipes.cafe] : undefined,
    t.swipes.finish === "A" || t.swipes.finish === "B" ? FINISH[t.swipes.finish] : undefined,
  ].filter(Boolean);
  const mood = t.swipes.mood === "A" || t.swipes.mood === "B" ? MOOD[t.swipes.mood] : "bright and friendly vibe";
  return [
    "A cute 3D illustrated avatar character, soft clay-like Pixar-style render, big friendly eyes, gentle smile, rounded shapes.",
    "Centered head-and-shoulders portrait that fits inside a circle, simple soft pastel background with subtle cobalt blue accents.",
    `The character is ${COMPANION[t.companion ?? "etc"] ?? COMPANION.etc}, with a ${mood}.`,
    props.length ? `Small props around the character: ${props.slice(0, 3).join(", ")}.` : "",
    t.pet === "required" && t.companion !== "pet" ? "A small puppy peeks in from the side." : "",
    "No text, no letters, no logos, no watermark. Wholesome and friendly.",
  ]
    .filter(Boolean)
    .join(" ");
}

export class AvatarError extends Error {
  constructor(
    message: string,
    public status = 502,
  ) {
    super(message);
  }
}

/** OpenAI 이미지 생성 → 이미지 바이트 */
export async function generateAvatarImage(prompt: string): Promise<{ bytes: Uint8Array; contentType: string }> {
  const base = process.env.OPENAI_BASE_URL || "https://api.openai.com";
  const preferred = process.env.OPENAI_IMAGE_MODEL || "gpt-image-1-mini";
  const models = [...new Set([preferred, "gpt-image-1"])];
  let lastErr: AvatarError | null = null;

  for (const model of models) {
    const isGpt = model.startsWith("gpt-image");
    const body = isGpt
      ? { model, prompt, n: 1, size: "1024x1024", quality: process.env.OPENAI_IMAGE_QUALITY || "low", output_format: "webp", output_compression: 80 }
      : { model, prompt, n: 1, size: "1024x1024", response_format: "b64_json" };
    let res: Response;
    try {
      res = await fetch(`${base}/v1/images/generations`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(55000),
      });
    } catch (e) {
      const timeout = e instanceof Error && e.name === "TimeoutError";
      throw new AvatarError(timeout ? "AI 그림이 너무 오래 걸려서 멈췄어요. 잠시 뒤 다시 시도해 주세요" : "OpenAI에 연결하지 못했어요", 504);
    }
    if (res.ok) {
      const json = (await res.json()) as { data?: { b64_json?: string; url?: string }[] };
      const d = json.data?.[0];
      if (d?.b64_json) return { bytes: Buffer.from(d.b64_json, "base64"), contentType: isGpt ? "image/webp" : "image/png" };
      if (d?.url) {
        const img = await fetch(d.url, { signal: AbortSignal.timeout(15000) });
        return { bytes: new Uint8Array(await img.arrayBuffer()), contentType: img.headers.get("content-type") || "image/png" };
      }
      throw new AvatarError("OpenAI가 그림을 돌려주지 않았어요");
    }
    const text = await res.text().catch(() => "");
    let msg = text.slice(0, 200);
    try {
      msg = JSON.parse(text)?.error?.message ?? msg;
    } catch {}
    console.error(`[generate-avatar] OpenAI ${res.status} (${model}): ${msg}`);
    if (res.status === 401) throw new AvatarError("OPENAI_API_KEY가 올바르지 않아요. 키를 다시 확인해 주세요", 500);
    if (res.status === 403 && /verif/i.test(msg)) {
      throw new AvatarError("OpenAI 이미지 모델은 조직 인증(Verify Organization)이 필요해요. OpenAI 설정 > Organization > General에서 인증해 주세요", 500);
    }
    if (res.status === 429) throw new AvatarError("OpenAI 사용량 한도(또는 잔액)가 부족해요. 결제·한도를 확인해 주세요", 429);
    if (res.status === 400 && /safety|moderation/i.test(msg)) throw new AvatarError("이 취향 조합으로는 그림을 만들지 못했어요. 다시 시도해 주세요", 400);
    // 모델 이름 문제면 다음 모델로
    lastErr = new AvatarError(`AI 아바타를 만들지 못했어요 (OpenAI ${res.status}: ${msg})`);
    if (!(res.status === 404 || /model/i.test(msg))) throw lastErr;
  }
  throw lastErr ?? new AvatarError("AI 아바타를 만들지 못했어요");
}
