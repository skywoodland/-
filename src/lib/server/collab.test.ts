import { describe, expect, it } from "vitest";
import { describeEdit } from "./collab";
import type { EditorStop } from "@/lib/types";

const stop = (key: string, name: string): EditorStop =>
  ({ key, options: [{ id: `p-${name}`, name }], selected: 0, duration: 60 }) as unknown as EditorStop;

describe("describeEdit (함께 보는 코스 알림 문구)", () => {
  it("장소를 바꾸면 새 장소 이름", () => {
    expect(describeEdit([stop("a", "카페A"), stop("b", "식당B")], [stop("a", "카페C"), stop("b", "식당B")], {})).toBe("'카페C'(으)로 바꿨어요");
  });
  it("넣기·빼기·순서", () => {
    expect(describeEdit([stop("a", "A")], [stop("a", "A"), stop("b", "B")], {})).toBe("'B'을(를) 넣었어요");
    expect(describeEdit([stop("a", "A"), stop("b", "B")], [stop("a", "A")], {})).toBe("'B'을(를) 뺐어요");
    expect(describeEdit([stop("a", "A"), stop("b", "B")], [stop("b", "B"), stop("a", "A")], {})).toBe("장소 순서를 바꿨어요");
    expect(describeEdit([stop("a", "A")], [stop("a", "A")], {})).toBe("시간·메모를 고쳤어요");
  });
  it("장소 말고 제목·요일", () => {
    expect(describeEdit(null, null, { title: "성수 데이트" })).toBe("제목을 '성수 데이트'(으)로 바꿨어요");
    expect(describeEdit(null, null, { day: "토" })).toBe("요일을 토요일로 바꿨어요");
  });
});
