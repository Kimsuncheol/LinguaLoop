import { t } from "./appLanguage";

export type VocabularyLanguage = "en" | "ja";
export type VocabularyCourseId =
  | "korean-sat"
  | "toeic"
  | "toefl"
  | "ielts"
  | "jlpt";

export interface VocabularyCourse {
  id: VocabularyCourseId;
  language: VocabularyLanguage;
  label: string;
}

export const vocabularyLanguages: readonly VocabularyLanguage[] = ["en", "ja"];

export const vocabularyCoursesByLanguage: Record<
  VocabularyLanguage,
  readonly VocabularyCourse[]
> = {
  en: [
    { id: "korean-sat", language: "en", label: "Korean SAT" },
    { id: "toeic", language: "en", label: "TOEIC" },
    { id: "toefl", language: "en", label: "TOEFL" },
    { id: "ielts", language: "en", label: "IELTS" },
  ],
  ja: [{ id: "jlpt", language: "ja", label: "JLPT" }],
};

export function isVocabularyLanguage(
  value: unknown,
): value is VocabularyLanguage {
  return value === "en" || value === "ja";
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

export function vocabularyCourseName(courseId: VocabularyCourseId): string {
  for (const language of vocabularyLanguages) {
    const found = vocabularyCoursesByLanguage[language].find(
      (item) => item.id === courseId,
    );
    if (found) return t(found.label);
  }
  return courseId;
}
