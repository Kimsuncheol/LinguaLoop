import { t } from "./appLanguage.ts";

export type VocabularyLanguage = "en" | "ja";
export type VocabularyCourseId =
  | "korean-sat"
  | "toeic"
  | "toefl"
  | "ielts"
  | "jlpt";
export type VocabularyTrackId =
  | "csat"
  | "csat-idioms"
  | "toeic"
  | "toefl"
  | "ielts"
  | "jlpt";

export interface VocabularyTrackOption {
  track: VocabularyTrackId;
  label: string;
  levels: readonly string[];
}

export interface VocabularyCourse {
  id: VocabularyCourseId;
  language: VocabularyLanguage;
  label: string;
  tracks: readonly VocabularyTrackOption[];
}

export const WORDS_PER_DAY = 30;
export const vocabularyLanguages: readonly VocabularyLanguage[] = ["en", "ja"];

const numericLevels = ["1", "2", "3", "4", "5", "6"] as const;
const chapterLevels = ["ch1", "ch2", "ch3", "ch4"] as const;
const cefrLevels = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;
const jlptLevels = ["N5", "N4", "N3", "N2", "N1"] as const;

export const vocabularyCoursesByLanguage: Record<
  VocabularyLanguage,
  readonly VocabularyCourse[]
> = {
  en: [
    {
      id: "korean-sat",
      language: "en",
      label: "Korean SAT",
      tracks: [
        { track: "csat", label: "Words", levels: numericLevels },
        { track: "csat-idioms", label: "Idioms", levels: chapterLevels },
      ],
    },
    {
      id: "toeic",
      language: "en",
      label: "TOEIC",
      tracks: [{ track: "toeic", label: "Words", levels: numericLevels }],
    },
    {
      id: "toefl",
      language: "en",
      label: "TOEFL",
      tracks: [{ track: "toefl", label: "Words", levels: numericLevels }],
    },
    {
      id: "ielts",
      language: "en",
      label: "IELTS",
      tracks: [{ track: "ielts", label: "Words", levels: cefrLevels }],
    },
  ],
  ja: [
    {
      id: "jlpt",
      language: "ja",
      label: "JLPT",
      tracks: [{ track: "jlpt", label: "Words", levels: jlptLevels }],
    },
  ],
};

export function isVocabularyLanguage(
  value: unknown,
): value is VocabularyLanguage {
  return value === "en" || value === "ja";
}

export function isVocabularyTrackId(
  value: unknown,
): value is VocabularyTrackId {
  return (
    value === "csat" ||
    value === "csat-idioms" ||
    value === "toeic" ||
    value === "toefl" ||
    value === "ielts" ||
    value === "jlpt"
  );
}

export function courseForTrack(track: VocabularyTrackId): VocabularyCourseId {
  if (track === "csat" || track === "csat-idioms") return "korean-sat";
  return track;
}

export function findVocabularyCourse(
  language: unknown,
  courseId: unknown,
): VocabularyCourse | null {
  if (!isVocabularyLanguage(language) || typeof courseId !== "string")
    return null;
  return (
    vocabularyCoursesByLanguage[language].find(
      (course) => course.id === courseId,
    ) ?? null
  );
}

export function isTrackForCourse(
  language: unknown,
  courseId: unknown,
  track: unknown,
): track is VocabularyTrackId {
  const course = findVocabularyCourse(language, courseId);
  if (!course || !isVocabularyTrackId(track)) return false;
  return course.tracks.some((option) => option.track === track);
}

export function isValidLevelForTrack(
  track: VocabularyTrackId,
  level: unknown,
): level is string {
  if (typeof level !== "string" || !level) return false;
  for (const language of vocabularyLanguages) {
    for (const course of vocabularyCoursesByLanguage[language]) {
      const found = course.tracks.find((option) => option.track === track);
      if (found) return found.levels.includes(level);
    }
  }
  return false;
}

export interface VocabDayBucket {
  day: number;
  offset: number;
  count: number;
}

export function buildVocabDays(
  totalCount: number,
  perDay = WORDS_PER_DAY,
): VocabDayBucket[] {
  if (!Number.isFinite(totalCount) || totalCount <= 0 || perDay <= 0) return [];
  const totalDays = Math.ceil(totalCount / perDay);
  const days: VocabDayBucket[] = [];
  for (let i = 0; i < totalDays; i++) {
    const offset = i * perDay;
    const count = Math.min(perDay, totalCount - offset);
    days.push({ day: i + 1, offset, count });
  }
  return days;
}

export function vocabularyCourseName(courseId: VocabularyCourseId): string {
  for (const language of vocabularyLanguages) {
    const found = vocabularyCoursesByLanguage[language].find(
      (item) => item.id === courseId,
    );
    if (found) return t(found.label);
  }
  return courseId;
}

export function formatVocabLevel(level: string): string {
  if (/^[0-9]+$/.test(level)) return `Lv. ${level}`;
  const chapter = /^ch([0-9]+)$/i.exec(level);
  if (chapter) return `Ch. ${chapter[1]}`;
  return level;
}

export function formatIpa(ipa: string | null | undefined): string | null {
  const trimmed = (ipa || "").trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/") && trimmed.endsWith("/")) return trimmed;
  return `/${trimmed.replace(/^\/+|\/+$/g, "")}/`;
}
