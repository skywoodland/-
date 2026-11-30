/** 닉네임 규칙 (화면과 서버가 같이 씀): 한글·영어·숫자·-·_ 만, 2~12자 */
export const NICKNAME_RULE = /^[가-힣a-zA-Z0-9_-]+$/;
export const NICKNAME_MIN = 2;
export const NICKNAME_MAX = 12;
const RESERVED = ["관리자", "운영자", "맘대로", "admin", "administrator", "mamdaero", "root"];

/** 규칙 위반 사유 (문제 없으면 null). 중복 여부는 서버에서 따로 확인해요 */
export function nicknameRuleError(v: string): string | null {
  if (!v) return "닉네임을 입력해 주세요";
  if (v.length < NICKNAME_MIN || v.length > NICKNAME_MAX) return `${NICKNAME_MIN}~${NICKNAME_MAX}자로 입력해 주세요`;
  if (!NICKNAME_RULE.test(v)) return "한글, 영어, 숫자, -, _ 만 쓸 수 있어요";
  if (RESERVED.includes(v.toLowerCase())) return "쓸 수 없는 닉네임이에요";
  return null;
}
