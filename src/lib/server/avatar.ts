/**
 * AI 취향 아바타 (Gemini 이미지 → OpenAI 이미지 순, 키가 있는 것만). 서버 전용.
 * 프롬프트는 고른 취향 id로만 만들어요 (직접 입력한 글은 넣지 않아요).
 */
import type { TasteDetail } from "@/lib/taste";

export const AVATAR_PER_PROFILE = 2;
export const AVATAR_PER_DAY = Number(process.env.AVATAR_DAILY_LIMIT) || 6;

type ImageProvider = "gemini" | "openai";

/** 그림을 만들 AI 순서: 기본 Gemini → OpenAI (키가 있는 것만). AVATAR_PROVIDER=openai 로 앞 순서를 바꿀 수 있어요 */
export function avatarProviders(): ImageProvider[] {
  const order: ImageProvider[] = process.env.AVATAR_PROVIDER?.toLowerCase() === "openai" ? ["openai", "gemini"] : ["gemini", "openai"];
  return order.filter((p) => !!process.env[p === "gemini" ? "GEMINI_API_KEY" : "OPENAI_API_KEY"]);
}

export const avatarEnabled = () => avatarProviders().length > 0;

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

type Img = { bytes: Uint8Array; contentType: string };

/** 키가 있는 AI로 차례대로 시도 (앞의 AI가 실패하면 다음 AI) */
export async function generateAvatarImage(prompt: string): Promise<Img> {
  const providers = avatarProviders();
  let last: unknown = null;
  for (const p of providers) {
    try {
      return p === "gemini" ? await geminiImage(prompt) : await openaiImage(prompt);
    } catch (e) {
      console.error(`[generate-avatar] ${p} 실패`, e instanceof Error ? e.message : e);
      last = e;
    }
  }
  throw last instanceof AvatarError ? last : new AvatarError("AI 아바타를 만들지 못했어요");
}

/* ------------------------------ Gemini ------------------------------ */

const GEMINI_IMAGE_DEFAULT = "gemini-2.5-flash-image";
let geminiImageModel: string | null = null;

/** 기본 모델이 없어졌으면 모델 목록에서 그림을 만드는 flash 모델을 찾아요 */
async function findGeminiImageModel(base: string, exclude: string[]): Promise<string | null> {
  try {
    const res = await fetch(`${base}/v1beta/models?pageSize=200`, {
      headers: { "x-goog-api-key": process.env.GEMINI_API_KEY! },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { models?: { name: string; supportedGenerationMethods?: string[] }[] };
    const names = (json.models ?? [])
      .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
      .map((m) => m.name.replace(/^models\//, ""))
      .filter((n) => /^gemini-[\d.]+-flash.*image/.test(n) && !exclude.includes(n));
    const ver = (n: string) => Number(n.match(/gemini-([\d.]+)/)?.[1].split(".").slice(0, 2).join(".") ?? 0);
    names.sort((a, b) => ver(b) - ver(a) || Number(a.includes("preview")) - Number(b.includes("preview")));
    return names[0] ?? null;
  } catch {
    return null;
  }
}

async function geminiImage(prompt: string): Promise<Img> {
  const base = process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com";
  let model = geminiImageModel || process.env.GEMINI_IMAGE_MODEL || GEMINI_IMAGE_DEFAULT;
  const tried: string[] = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    tried.push(model);
    let res: Response;
    try {
      res = await fetch(`${base}/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY! },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "1:1" } },
        }),
        signal: AbortSignal.timeout(55000),
      });
    } catch (e) {
      const timeout = e instanceof Error && e.name === "TimeoutError";
      throw new AvatarError(timeout ? "AI 그림이 너무 오래 걸려서 멈췄어요. 잠시 뒤 다시 시도해 주세요" : "Gemini에 연결하지 못했어요", 504);
    }
    if (res.ok) {
      type Part = { inlineData?: { mimeType?: string; data?: string }; inline_data?: { mime_type?: string; data?: string } };
      const json = (await res.json()) as { candidates?: { content?: { parts?: Part[] } }[] };
      const part = json.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data || p.inline_data?.data);
      const data = part?.inlineData?.data ?? part?.inline_data?.data;
      if (!data) throw new AvatarError("이 취향 조합으로는 그림을 만들지 못했어요. 다시 시도해 주세요", 502);
      geminiImageModel = model;
      return { bytes: Buffer.from(data, "base64"), contentType: part?.inlineData?.mimeType ?? part?.inline_data?.mime_type ?? "image/png" };
    }
    const text = await res.text().catch(() => "");
    let msg = text.slice(0, 200);
    try {
      msg = JSON.parse(text)?.error?.message ?? msg;
    } catch {}
    console.error(`[generate-avatar] Gemini ${res.status} (${model}): ${msg}`);
    if (res.status === 404) {
      const next = await findGeminiImageModel(base, tried);
      if (next) {
        model = next;
        continue;
      }
    }
    if (res.status === 400 && /api key/i.test(msg)) throw new AvatarError("GEMINI_API_KEY가 올바르지 않아요", 500);
    if (res.status === 429) {
      throw new AvatarError(
        /limit: 0|free/i.test(msg)
          ? "Gemini 그림 모델은 무료 사용량이 없어요. GEMINI_API_KEY를 만든 Google 프로젝트에 결제 계정을 연결해 주세요"
          : "Gemini 그림 사용량이 잠시 꽉 찼어요. 잠시 뒤 다시 시도해 주세요",
        429,
      );
    }
    throw new AvatarError(`AI 아바타를 만들지 못했어요 (Gemini ${res.status}: ${msg})`);
  }
  throw new AvatarError("Gemini에서 그림을 만드는 모델을 찾지 못했어요. GEMINI_IMAGE_MODEL을 지정해 주세요", 500);
}

/* ------------------------------ OpenAI ------------------------------ */

async function openaiImage(prompt: string): Promise<Img> {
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
