/**
 * AI 취향 아바타 (Gemini 이미지 → OpenAI 이미지 순, 키가 있는 것만). 서버 전용.
 * 프롬프트는 고른 취향 id로만 만들어요 (직접 입력한 글은 넣지 않아요).
 */
export const AVATAR_PER_PROFILE = 2;
export const AVATAR_PER_DAY = Number(process.env.AVATAR_DAILY_LIMIT) || 6;

type ImageProvider = "gemini" | "openai";

/** 그림을 만들 AI 순서: 기본 Gemini → OpenAI (키가 있는 것만). AVATAR_PROVIDER=openai 로 앞 순서를 바꿀 수 있어요 */
export function avatarProviders(): ImageProvider[] {
  const order: ImageProvider[] = process.env.AVATAR_PROVIDER?.toLowerCase() === "openai" ? ["openai", "gemini"] : ["gemini", "openai"];
  return order.filter((p) => !!process.env[p === "gemini" ? "GEMINI_API_KEY" : "OPENAI_API_KEY"]);
}

export const avatarEnabled = () => avatarProviders().length > 0;

export class AvatarError extends Error {
  constructor(
    message: string,
    public status = 502,
  ) {
    super(message);
  }
}

type Img = { bytes: Uint8Array; contentType: string };

/** 그림 옵션: 비율(기본 1:1), 스타일 참고 그림(Gemini만), 오류 문구에 쓸 이름(기본 "AI 아바타") */
export interface ImageOpts {
  aspect?: "1:1" | "4:5";
  reference?: { bytes: Uint8Array; mimeType: string };
  label?: string;
}

/** 키가 있는 AI로 차례대로 시도 (앞의 AI가 실패하면 다음 AI) */
export async function generateAvatarImage(prompt: string, opts: ImageOpts = {}): Promise<Img> {
  const providers = avatarProviders();
  const fallback = `${opts.label ?? "AI 아바타"}를 만들지 못했어요`;
  const errors: AvatarError[] = [];
  for (const p of providers) {
    try {
      return p === "gemini" ? await geminiImage(prompt, opts) : await openaiImage(prompt, opts);
    } catch (e) {
      console.error(`[generate-avatar] ${p} 실패`, e instanceof Error ? e.message : e);
      errors.push(e instanceof AvatarError ? e : new AvatarError(fallback));
    }
  }
  const last = errors[errors.length - 1];
  if (!last) throw new AvatarError(fallback);
  // 마지막 AI 오류만 보이면 앞 AI가 왜 실패했는지 알 수 없어서, 서로 다르면 함께 보여 줘요
  const msgs = [...new Set(errors.map((e) => e.message))];
  throw msgs.length > 1 ? new AvatarError(msgs.join(" / "), last.status) : last;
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

async function geminiImage(prompt: string, opts: ImageOpts = {}): Promise<Img> {
  const label = opts.label ?? "AI 아바타";
  // 참고 그림이 있으면 글 앞에 함께 보내요 (스타일만 따라 그리도록 프롬프트에서 안내)
  const parts: Record<string, unknown>[] = [
    ...(opts.reference ? [{ inlineData: { mimeType: opts.reference.mimeType, data: Buffer.from(opts.reference.bytes).toString("base64") } }] : []),
    { text: prompt },
  ];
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
          contents: [{ role: "user", parts }],
          generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: opts.aspect ?? "1:1" } },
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
      if (!data) throw new AvatarError(`${opts.label ? "이 코스로는" : "이 취향 조합으로는"} 그림을 만들지 못했어요. 다시 시도해 주세요`, 502);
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
    throw new AvatarError(`${label}를 만들지 못했어요 (Gemini ${res.status}: ${msg})`);
  }
  throw new AvatarError("Gemini에서 그림을 만드는 모델을 찾지 못했어요. GEMINI_IMAGE_MODEL을 지정해 주세요", 500);
}

/* ------------------------------ OpenAI ------------------------------ */

/** 기본 그림 모델. gpt-image-1(2026-10-23)·gpt-image-1-mini(2026-12-01)은 OpenAI에서 종료됐어요 */
const OPENAI_IMAGE_DEFAULT = "gpt-image-2";
let openaiImageModel: string | null = null;

/** 기본 모델이 없어졌으면 내 키로 쓸 수 있는 모델 목록에서 가장 새 gpt-image 모델을 찾아요 */
async function findOpenaiImageModel(base: string, exclude: string[]): Promise<string | null> {
  try {
    const res = await fetch(`${base}/v1/models`, {
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: { id: string }[] };
    const ids = (json.data ?? []).map((m) => m.id).filter((id) => /^gpt-image-\d/.test(id) && !exclude.includes(id));
    const ver = (id: string) => Number(id.match(/^gpt-image-(\d+(?:\.\d+)?)/)?.[1] ?? 0);
    // 새 버전 먼저, 같은 버전이면 날짜 붙은 스냅숏보다 짧은 기본 이름 먼저
    ids.sort((a, b) => ver(b) - ver(a) || a.length - b.length);
    return ids[0] ?? null;
  } catch {
    return null;
  }
}

async function openaiImage(prompt: string, opts: ImageOpts = {}): Promise<Img> {
  const label = opts.label ?? "AI 아바타";
  const portrait = opts.aspect === "4:5";
  const base = process.env.OPENAI_BASE_URL || "https://api.openai.com";
  const queue = [...new Set([openaiImageModel, process.env.OPENAI_IMAGE_MODEL, OPENAI_IMAGE_DEFAULT].filter((m): m is string => !!m))];
  const tried: string[] = [];
  let searched = false;
  let lastErr: AvatarError | null = null;

  while (queue.length) {
    const model = queue.shift()!;
    tried.push(model);
    const isGpt = model.startsWith("gpt-image");
    const body = isGpt
      ? { model, prompt, n: 1, size: portrait ? "1024x1536" : "1024x1024", quality: process.env.OPENAI_IMAGE_QUALITY || "low", output_format: "webp", output_compression: 80 }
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
      openaiImageModel = model;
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
    if (res.status === 400 && /safety|moderation/i.test(msg)) throw new AvatarError(`${opts.label ? "이 코스로는" : "이 취향 조합으로는"} 그림을 만들지 못했어요. 다시 시도해 주세요`, 400);
    // 모델 이름 문제면 다음 모델로
    lastErr = new AvatarError(`${label}를 만들지 못했어요 (OpenAI ${res.status}: ${msg})`);
    if (!(res.status === 404 || /model/i.test(msg))) throw lastErr;
    if (model === openaiImageModel) openaiImageModel = null;
    // 정해 둔 모델이 모두 없으면 한 번만 모델 목록에서 찾아요
    if (!queue.length && !searched) {
      searched = true;
      const next = await findOpenaiImageModel(base, tried);
      if (next) queue.push(next);
    }
  }
  throw lastErr ?? new AvatarError(`${label}를 만들지 못했어요`);
}
