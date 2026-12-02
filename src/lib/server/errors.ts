/** 코스 생성 중 사용자에게 그대로 보여 줄 수 있는 에러 */
export class CourseGenError extends Error {
  constructor(
    public code:
      | "MISSING_KEYS"
      | "KAKAO_AUTH"
      | "KAKAO_API"
      | "KAKAO_TOO_FEW"
      | "REGIONS_TOO_FAR"
      | "AI_API"
      | "AI_BUSY"
      | "AI_FORMAT"
      | "AI_EMPTY_SELECTION",
    message: string,
    public status = 502,
    public detail?: string,
  ) {
    super(message);
  }
}
