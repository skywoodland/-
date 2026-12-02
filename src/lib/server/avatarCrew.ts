/**
 * '동물 크루' 아바타 프롬프트 + 한 줄 칭호. 서버 전용.
 * 취향 조합으로 동물 풀을 고르고, 이미 만든 동물(excludeAnimals)은 빼서 다시 만들 때마다 다른 동물이 나와요.
 * 프롬프트는 고른 취향 id로만 만들어요 (직접 입력한 글은 넣지 않아요).
 */
import { groupSize, type FamilyMember, type TasteDetail } from "@/lib/taste";

interface Animal {
  ko: string;
  en: string;
}
const A = (ko: string, en: string): Animal => ({ ko, en });

type PoolKey = "quietSolo" | "slow" | "hip" | "active" | "foodie" | "basic";

const POOLS: Record<PoolKey, { animals: Animal[]; vibe: string[] }> = {
  slow: {
    animals: [A("카피바라", "capybara"), A("나무늘보", "sloth"), A("코알라", "koala"), A("판다", "panda"), A("해달", "sea otter")],
    vibe: ["세상 느긋한", "여유 만렙", "느릿느릿 산책하는", "힐링 전문"],
  },
  hip: {
    animals: [
      A("선글라스 고양이", "cool cat wearing sunglasses"),
      A("사막여우", "fennec fox"),
      A("라쿤", "raccoon"),
      A("페럿", "ferret"),
      A("아기 표범", "baby leopard"),
    ],
    vibe: ["핫플 정복하는", "힙스터", "오픈런 장인", "인스타 감성"],
  },
  active: {
    animals: [A("골든리트리버", "golden retriever"), A("레서판다", "red panda"), A("다람쥐", "squirrel"), A("캥거루", "kangaroo"), A("펭귄", "penguin")],
    vibe: ["체험 만렙", "에너지 폭발", "일단 해 보는", "도전 좋아하는"],
  },
  quietSolo: {
    animals: [
      A("안경 쓴 부엉이", "owl wearing round glasses"),
      A("고슴도치", "hedgehog"),
      A("알파카", "alpaca"),
      A("백조", "swan"),
      A("흑고양이", "black cat"),
    ],
    vibe: ["혼자서도 완벽한", "취향 확고한", "조용히 즐기는", "감성 충전 중인"],
  },
  foodie: {
    animals: [A("햄스터", "hamster"), A("곰돌이", "teddy bear cub"), A("너구리", "tanuki raccoon dog"), A("아기돼지", "piglet"), A("수달", "otter")],
    vibe: ["맛집 도장깨기", "디저트 털이범", "먹는 게 남는", "미식 탐험대"],
  },
  basic: {
    animals: [A("쿼카", "quokka"), A("시바견", "shiba inu"), A("토끼", "bunny"), A("웰시코기", "welsh corgi"), A("북극여우", "arctic fox")],
    vibe: ["오늘도 신난", "하루가 즐거운", "실패 없는", "기분 좋은"],
  },
};
const ALL_ANIMALS = Object.values(POOLS).flatMap((p) => p.animals);

const TINY_PETS: Animal[] = [A("강아지", "puppy"), A("고양이", "kitten"), A("토끼", "bunny"), A("앵무새", "parrot"), A("햄스터", "hamster")];

/** 취향 조합 → 동물 풀 (위에서부터 먼저 맞는 것) */
function poolOf(t: TasteDetail): PoolKey {
  const sw = t.swipes;
  const quiet = sw.mood === "B" || sw.cafe === "B" || t.hobbies.includes("exhibit");
  if (t.companionType === "solo" && quiet) return "quietSolo";
  if (sw.pace === "B" && sw.mood === "B") return "slow";
  if (sw.mood === "A" && sw.pace === "A") return "hip";
  if (sw.play === "B" || t.hobbies.some((h) => h === "sports" || h === "craft" || h === "game")) return "active";
  if (t.likeFoods.length || sw.meal === "A" || sw.cafe === "A") return "foodie";
  return "basic";
}

const shuffle = <T,>(xs: T[]) => [...xs].sort(() => Math.random() - 0.5);
const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];

/* ------------------------------ 소품 ------------------------------ */

const FOOD_PROP: Record<string, string> = {
  korean: "a tiny bowl of bibimbap",
  snack: "a cup of tteokbokki",
  chinese: "steamed dumplings",
  japanese: "a plate of sushi",
  western: "a forkful of pasta",
  asian: "a bowl of pho noodles",
  fusion: "a colorful fusion dish",
};
const HOBBY_PROP: Record<string, string> = {
  exhibit: "a tiny framed painting",
  shop: "a cute little shopping bag",
  bookstore: "a small stack of books",
  craft: "a handmade pottery cup",
  game: "board game dice",
  park: "a little potted tree and leaves",
  show: "movie tickets and popcorn",
  sports: "a mini bowling pin",
  spa: "a towel rolled on the head, spa style",
  lp: "a vinyl record",
};
const CAFE_PROP = { A: "a pretty strawberry cake and latte", B: "a warm mug of coffee" };
const MOVE_PROP: Record<string, string> = {
  walk: "comfy sneakers",
  transit: "a tiny transit card",
  bike: "a mini bicycle",
  car: "a toy car key",
};

function propsOf(t: TasteDetail): string[] {
  const list = [
    t.likeFoods[0] && FOOD_PROP[t.likeFoods[0]],
    t.swipes.cafe === "A" || t.swipes.cafe === "B" ? CAFE_PROP[t.swipes.cafe] : undefined,
    t.hobbies[0] && HOBBY_PROP[t.hobbies[0]],
    t.transport && MOVE_PROP[t.transport],
  ].filter((x): x is string => !!x);
  return list.slice(0, 3);
}

/* ------------------------------ 구도 ------------------------------ */

const FAMILY_LOOK: Record<FamilyMember, string> = {
  엄마: "a mom wearing a soft muffler",
  아빠: "a dad in a neat collared shirt",
  할머니: "a grandma wearing round glasses and a knit cardigan",
  할아버지: "a grandpa wearing round glasses and a knit cardigan",
  "형제·자매": "a sibling of similar size",
  아이: "a small baby (clearly smaller than the others)",
  기타: "another relative",
};

export interface CrewPlan {
  prompt: string;
  /** 주인공 동물 (다시 만들 때 빼는 기준) */
  animal: string;
  title: string;
}

export function planCrew(t: TasteDetail, excludeAnimals: string[]): CrewPlan {
  const poolKey = poolOf(t);
  const pool = POOLS[poolKey];
  const excluded = new Set(excludeAnimals);
  // 같은 풀에서 안 쓴 동물 → 없으면 다른 풀에서라도 안 쓴 동물 (무조건 다른 동물)
  const fresh = pool.animals.filter((a) => !excluded.has(a.ko));
  const main = pick(fresh.length ? fresh : ALL_ANIMALS.filter((a) => !excluded.has(a.ko)).length ? ALL_ANIMALS.filter((a) => !excluded.has(a.ko)) : ALL_ANIMALS);
  const others = shuffle(ALL_ANIMALS.filter((a) => a.ko !== main.ko));
  const size = groupSize(t);
  const props = propsOf(t);
  const propText = props.length ? props.join(", ") : "a small coffee cup and a city map";
  let scene: string;
  let crewWord = "";

  switch (t.companionType) {
    case "couple":
      scene = `Two cute animals, a ${main.en} and a ${(pool.animals.find((a) => a.ko !== main.ko) ?? others[0]).en}, sitting side by side cheek to cheek like a sweet couple, sharing ${propText}. A warm, affectionate two-shot.`;
      crewWord = "커플";
      break;
    case "friends": {
      const n = t.companionDetails?.count ?? 2;
      const friends = [main, ...others.slice(0, Math.max(1, (n >= 4 ? 4 : n) - 1))];
      if (n >= 4) {
        scene = `A hilariously crowded group photo of at least 4 different cute animals (${friends.map((f) => f.en).join(", ")}, and more if they fit) tightly packed into the circular frame, cheek-to-cheek, squished together, peeking from behind each other, bursting out of the frame. They hold ${propText}.`;
        crewWord = "4인방 크루";
      } else {
        scene = `Exactly ${n} different cute animal friends (${friends.map((f) => f.en).join(" and ")}) with their heads pressed together like a Korean photo-booth (life four-cut) picture, playful faces, holding ${propText}.`;
        crewWord = `${n}인방`;
      }
      break;
    }
    case "family": {
      const members = t.companionDetails?.members ?? [];
      const looks = members.map((m) => FAMILY_LOOK[m]);
      const count = 1 + members.length;
      scene = `A cozy family portrait of exactly ${count} characters who are all ${main.en}s (the same species, one family): the main character (me) plus ${looks.join(", ")}. ${
        count >= 4 ? "They are tightly packed into the circular frame, cheek-to-cheek, peeking from behind each other, adorably crowded." : "They lean in close together, smiling warmly."
      } Small props around them: ${propText}.`;
      crewWord = count >= 4 ? "대가족" : "가족";
      break;
    }
    case "pet": {
      const pet = pick(TINY_PETS.filter((p) => p.ko !== main.ko));
      const where = pick(["sitting on its head", "peeking out of a little pet carrier bag", "snuggled right beside it"]);
      if (t.companionDetails?.petMode === "group_pet") {
        const friends = [main, ...others.slice(0, 2)];
        scene = `A group of 3 cute animals (${friends.map((f) => f.en).join(", ")}) huddled together, with a very tiny pet ${pet.en} ${where}. Warm and heartwarming. Small props: ${propText}.`;
        crewWord = `& 꼬마 ${pet.ko} 크루`;
      } else {
        scene = `One cute ${main.en} with a very tiny pet ${pet.en} ${where}. Warm and heartwarming. The ${main.en} holds ${propText}.`;
        crewWord = `& 꼬마 ${pet.ko}`;
      }
      break;
    }
    default:
      scene = `One cute ${main.en} as the hero, in a confident proud pose, holding ${propText} in both hands.`;
  }
  if (t.pet === "required" && t.companionType !== "pet") scene += " A very tiny pet peeks in from the side.";

  const prompt = [
    "A cute 3D clay figurine / sticker illustration style character portrait, soft clay texture, rounded shapes, big sparkly eyes, gentle smiles.",
    "Composed to fit perfectly inside a circular profile picture, centered, with a soft pastel background (light cobalt blue accents).",
    scene,
    size >= 4 ? "Do not reduce the number of characters." : "",
    "Absolutely no text, letters, numbers, logos, or watermarks anywhere in the image. Wholesome and friendly.",
  ]
    .filter(Boolean)
    .join(" ");

  const vibe = pick(pool.vibe);
  const title = `${vibe} ${main.ko}${crewWord ? ` ${crewWord}` : ""}`.replace(/\s+/g, " ").trim();
  return { prompt, animal: main.ko, title };
}

/** 프로필 AI 아바타의 동물 이름(한국어) → 그림 프롬프트용 영어 이름 (그림 지도의 동물 친구로 써요) */
export const animalEnglish = (ko?: string) => (ko ? ALL_ANIMALS.find((a) => a.ko === ko)?.en : undefined);
