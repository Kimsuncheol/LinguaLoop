import {
  courseForTrack,
  formatIpa,
  formatVocabLevel,
  vocabularyCourseName,
  type VocabularyLanguage,
  type VocabularyTrackId,
} from "./vocabularyCourses.ts";

export interface VocabEntry {
  id: string;
  track: VocabularyTrackId;
  language: VocabularyLanguage;
  level: string;
  headword: string;
  reading: string | null;
  ipa: string | null;
  pos: string | null;
  meaningKo: string | null;
  meaningEn: string | null;
  detail: Record<string, unknown>;
}

export interface VocabPage {
  items: VocabEntry[];
  nextOffset: number | null;
}

export interface VocabTrackLevelSummary {
  level: string;
  count: number;
}

export interface VocabTrackSummary {
  track: VocabularyTrackId;
  titleKo: string;
  language: VocabularyLanguage;
  count: number;
  levels: VocabTrackLevelSummary[];
  updatedAt: string | null;
}

export interface SavedVocabItem {
  id: string;
  track: VocabularyTrackId;
  language: VocabularyLanguage;
  level: string;
  headword: string;
  reading: string | null;
  ipa: string | null;
  pos: string | null;
  meaningKo: string | null;
  meaningEn: string | null;
}

export interface NormalizedVocabExample {
  text: string;
  reading: string | null;
  meaningKo: string | null;
  meaningEn: string | null;
}

export interface NormalizedVocabSense {
  pos: string | null;
  glossKo: string[];
  meaningEn: string | null;
}

export interface NormalizedVocabDetail {
  pronunciation: string | null;
  topic: string | null;
  senses: NormalizedVocabSense[];
  examples: NormalizedVocabExample[];
  collocations: string[];
  wordFamily: string[];
  synonyms: string[];
  antonyms: string[];
}

async function readJson<T>(
  path: string,
  notFoundMessage: string,
  unavailableMessage: string,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(path, {
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(25000)])
      : AbortSignal.timeout(25000),
  }).catch(() => {
    throw new Error(unavailableMessage);
  });
  if (!response.ok) {
    throw new Error(
      response.status === 401
        ? "Your session has expired. Please sign in again."
        : response.status === 404
          ? notFoundMessage
          : unavailableMessage,
    );
  }
  return response.json();
}

export async function fetchVocabTracks(
  signal?: AbortSignal,
): Promise<VocabTrackSummary[]> {
  const data = await readJson<{ tracks: VocabTrackSummary[] }>(
    "/api/vocab/tracks",
    "Vocabulary is unavailable right now. Please try again.",
    "Vocabulary is unavailable right now. Please try again.",
    signal,
  );
  return Array.isArray(data.tracks) ? data.tracks : [];
}

export function fetchVocabPage(options: {
  track: VocabularyTrackId;
  level?: string | null;
  query?: string;
  offset?: number;
  limit?: number;
  signal?: AbortSignal;
}): Promise<VocabPage> {
  const params = new URLSearchParams();
  params.set("offset", String(options.offset ?? 0));
  params.set("limit", String(options.limit ?? 24));
  if (options.level) params.set("level", options.level);
  if (options.query?.trim()) params.set("q", options.query.trim());
  return readJson<VocabPage>(
    `/api/vocab/${encodeURIComponent(options.track)}?${params.toString()}`,
    "This vocabulary entry is no longer available.",
    "Vocabulary is unavailable right now. Please try again.",
    options.signal,
  );
}

export function fetchVocabEntry(
  track: VocabularyTrackId,
  id: string,
  signal?: AbortSignal,
): Promise<VocabEntry> {
  return readJson<VocabEntry>(
    `/api/vocab/${encodeURIComponent(track)}/${encodeURIComponent(id)}`,
    "This vocabulary entry is no longer available.",
    "Vocabulary is unavailable right now. Please try again.",
    signal,
  );
}

export async function loadVocabReview(): Promise<SavedVocabItem[]> {
  const data = await readJson<{ items: SavedVocabItem[] }>(
    "/api/review/vocab",
    "Unable to load your review list.",
    "Unable to load your review list.",
  );
  return data.items;
}

export const vocabReviewKey = (item: Pick<SavedVocabItem, "track" | "id">) =>
  `${item.track}:${item.id}`;

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean);
}

export function normalizeVocabDetail(entry: VocabEntry): NormalizedVocabDetail {
  const d = entry.detail || {};
  const ipaUs = formatIpa(typeof d.ipa_us === "string" ? d.ipa_us : null);
  const ipaUk = formatIpa(typeof d.ipa_uk === "string" ? d.ipa_uk : null);
  let pronunciation = entry.reading?.trim() || formatIpa(entry.ipa);
  if (ipaUs && ipaUk && ipaUs !== ipaUk) {
    pronunciation = `US ${ipaUs} · UK ${ipaUk}`;
  } else if (ipaUs || ipaUk) {
    pronunciation = ipaUs || ipaUk;
  }

  const topic = typeof d.topic === "string" && d.topic.trim() ? d.topic.trim() : null;
  const senses: NormalizedVocabSense[] = [];
  const examples: NormalizedVocabExample[] = [];
  const seenExampleTexts = new Set<string>();

  if (entry.track === "jlpt") {
    const exampleJa = typeof d.example_ja === "string" ? d.example_ja.trim() : "";
    const furigana =
      typeof d.example_ja_furigana === "string" ? d.example_ja_furigana.trim() : "";
    const exampleKo = typeof d.example_ko === "string" ? d.example_ko.trim() : "";
    const exampleEn = typeof d.example_en === "string" ? d.example_en.trim() : "";
    if (exampleJa) {
      examples.push({
        text: exampleJa,
        reading: furigana && furigana !== exampleJa ? furigana : null,
        meaningKo: exampleKo || null,
        meaningEn: exampleEn || null,
      });
    }
  } else if (entry.track === "csat-idioms") {
    const exampleEn = typeof d.example_en === "string" ? d.example_en.trim() : "";
    const exampleKo = typeof d.example_ko === "string" ? d.example_ko.trim() : "";
    if (exampleEn) {
      examples.push({
        text: exampleEn,
        reading: null,
        meaningKo: exampleKo || null,
        meaningEn: null,
      });
    }
  } else if (entry.track === "ielts") {
    const rawSenses = Array.isArray(d.senses) ? d.senses : [];
    for (const raw of rawSenses) {
      if (!raw || typeof raw !== "object") continue;
      const record = raw as Record<string, unknown>;
      const pos = typeof record.pos === "string" && record.pos.trim() ? record.pos.trim() : null;
      const meaningEn =
        typeof record.meaning_en === "string" && record.meaning_en.trim()
          ? record.meaning_en.trim()
          : null;
      if (meaningEn) {
        senses.push({ pos, glossKo: [], meaningEn });
      }
    }
    const koExamples = Array.isArray(d.examples_ko) ? d.examples_ko : [];
    const fallbackExamples = Array.isArray(d.examples) ? d.examples : [];
    const sourceExamples = koExamples.length ? koExamples : fallbackExamples;
    for (const raw of sourceExamples) {
      if (!raw || typeof raw !== "object") continue;
      const record = raw as Record<string, unknown>;
      const en = typeof record.en === "string" ? record.en.trim() : "";
      const ko = typeof record.ko === "string" ? record.ko.trim() : "";
      if (en && !seenExampleTexts.has(en)) {
        seenExampleTexts.add(en);
        examples.push({
          text: en,
          reading: null,
          meaningKo: ko || null,
          meaningEn: null,
        });
      }
    }
  } else {
    // csat, toeic, toefl (dasi-public)
    const rawSenses = Array.isArray(d.senses) ? d.senses : [];
    for (const raw of rawSenses) {
      if (!raw || typeof raw !== "object") continue;
      const record = raw as Record<string, unknown>;
      const glossKo = stringList(record.gloss);
      if (glossKo.length) {
        senses.push({ pos: entry.pos, glossKo, meaningEn: null });
      }
      const rawExamples = Array.isArray(record.examples) ? record.examples : [];
      for (const ex of rawExamples) {
        if (!ex || typeof ex !== "object") continue;
        const exRecord = ex as Record<string, unknown>;
        const target = typeof exRecord.target === "string" ? exRecord.target.trim() : "";
        const source = typeof exRecord.source === "string" ? exRecord.source.trim() : "";
        if (target && !seenExampleTexts.has(target)) {
          seenExampleTexts.add(target);
          examples.push({
            text: target,
            reading: null,
            meaningKo: source || null,
            meaningEn: null,
          });
        }
      }
    }
  }

  const collocations = stringList(d.collocations)
    .map((item) => item.split(/[｜|]/)[0]?.trim() || "")
    .filter(Boolean);

  return {
    pronunciation: pronunciation || null,
    topic,
    senses,
    examples,
    collocations,
    wordFamily: stringList(d.word_family),
    synonyms: stringList(d.synonyms),
    antonyms: stringList(d.antonyms),
  };
}

export function vocabShareText(entry: VocabEntry): string {
  const detail = normalizeVocabDetail(entry);
  const lines: string[] = [];
  const course = vocabularyCourseName(courseForTrack(entry.track));
  lines.push(`${entry.headword} (${course} · ${formatVocabLevel(entry.level)})`);
  const meta = [detail.pronunciation, entry.pos].filter(Boolean).join(" · ");
  if (meta) lines.push(meta);
  if (entry.meaningKo) lines.push(entry.meaningKo);
  if (entry.meaningEn) lines.push(entry.meaningEn);
  if (detail.examples.length) {
    lines.push("");
    for (const ex of detail.examples) {
      lines.push(ex.text);
      if (ex.meaningKo) lines.push(ex.meaningKo);
      else if (ex.meaningEn) lines.push(ex.meaningEn);
    }
  }
  return lines.join("\n");
}
