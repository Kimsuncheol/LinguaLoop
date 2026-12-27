import { test } from "node:test";
import assert from "node:assert/strict";
import { vocabularyItems } from "../src/services/vocabulary.ts";
import {
  WORDS_PER_DAY,
  buildVocabDays,
  courseForTrack,
  formatIpa,
  formatVocabLevel,
  isValidLevelForTrack,
} from "../src/services/vocabularyCourses.ts";
import { normalizeVocabDetail } from "../src/services/vocabCatalog.ts";

test("splits the scraper's slash-separated English/Korean glossary", () => {
  assert.deepEqual(
    vocabularyItems("lower back 허리/work 효과가 있다/skeptical 의구심 이드는"),
    ["lower back 허리", "work 효과가 있다", "skeptical 의구심 이드는"],
  );
});
test("normalizes line breaks and existing list markers without empty entries", () => {
  assert.deepEqual(
    vocabularyItems(
      "• first 첫째\r\n\n- second 둘째\n3. third 셋째 • fourth 넷째",
    ),
    ["first 첫째", "second 둘째", "third 셋째", "fourth 넷째"],
  );
});
test("preserves lexical slashes, URLs, commas and hyphenated terms", () => {
  assert.deepEqual(
    vocabularyItems(
      "and/or 그리고/또는\nn/a 해당 없음\n24/7 항상\nhttps://example.com/a/b\nwell-known 잘 알려진, 유명한",
    ),
    [
      "and/or 그리고/또는",
      "n/a 해당 없음",
      "24/7 항상",
      "https://example.com/a/b",
      "well-known 잘 알려진, 유명한",
    ],
  );
});
test("missing and whitespace-only glossaries are empty", () => {
  assert.deepEqual(vocabularyItems(null), []);
  assert.deepEqual(vocabularyItems(" \n\r\n "), []);
});

test("formats vocabulary levels, IPA slashes, and Korean SAT sub-track mapping", () => {
  assert.equal(formatVocabLevel("3"), "Lv. 3");
  assert.equal(formatVocabLevel("ch2"), "Ch. 2");
  assert.equal(formatVocabLevel("B2"), "B2");
  assert.equal(formatVocabLevel("N5"), "N5");
  assert.equal(formatIpa("nɑt"), "/nɑt/");
  assert.equal(formatIpa("/ˈmoʊtɪveɪt/"), "/ˈmoʊtɪveɪt/");
  assert.equal(formatIpa(""), null);
  assert.equal(courseForTrack("csat"), "korean-sat");
  assert.equal(courseForTrack("csat-idioms"), "korean-sat");
  assert.equal(courseForTrack("ielts"), "ielts");
  assert.equal(WORDS_PER_DAY, 30);
  assert.deepEqual(buildVocabDays(65, 30), [
    { day: 1, offset: 0, count: 30 },
    { day: 2, offset: 30, count: 30 },
    { day: 3, offset: 60, count: 5 },
  ]);
  assert.deepEqual(buildVocabDays(0, 30), []);
  assert.equal(isValidLevelForTrack("csat", "1"), true);
  assert.equal(isValidLevelForTrack("csat", "7"), false);
  assert.equal(isValidLevelForTrack("jlpt", "N5"), true);
});

test("normalizes IELTS, dasi-public, CSAT idioms, and JLPT detail schemas", () => {
  const ielts = normalizeVocabDetail({
    id: "motivate",
    track: "ielts",
    language: "en",
    level: "B2",
    headword: "motivate",
    reading: null,
    ipa: "/ˈmoʊtɪveɪt/",
    pos: "v.",
    meaningKo: "동기를 부여하다",
    meaningEn: "to make eager",
    detail: {
      ipa_us: "/ˈmoʊtɪveɪt/",
      ipa_uk: "/ˈməʊtɪveɪt/",
      topic: "education",
      senses: [{ pos: "v.", meaning_en: "to make someone eager", meaning_zh: "激励" }],
      examples_ko: [{ en: "Coaches motivate players.", ko: "코치는 선수에게 동기를 부여한다." }],
      collocations: ["motivate someone to do something｜激励某人做某事"],
      word_family: ["motivation (n.)"],
      synonyms: ["inspire"],
      antonyms: ["discourage"],
    },
  });
  assert.equal(ielts.pronunciation, "US /ˈmoʊtɪveɪt/ · UK /ˈməʊtɪveɪt/");
  assert.deepEqual(ielts.collocations, ["motivate someone to do something"]);
  assert.equal(ielts.examples[0]?.text, "Coaches motivate players.");
  assert.equal(ielts.examples[0]?.meaningKo, "코치는 선수에게 동기를 부여한다.");

  const jlptSameFurigana = normalizeVocabDetail({
    id: "jlpt-n5-0001",
    track: "jlpt",
    language: "ja",
    level: "N5",
    headword: "する",
    reading: "する",
    ipa: null,
    pos: null,
    meaningKo: "하다",
    meaningEn: "to do",
    detail: {
      example_ja: "バラはいいにおいがする。",
      example_ja_furigana: "バラはいいにおいがする。",
      example_ko: "장미는 좋은 냄새가 나죠.",
      example_en: "A rose smells sweet.",
    },
  });
  assert.equal(jlptSameFurigana.examples[0]?.reading, null);
  assert.equal(jlptSameFurigana.examples[0]?.meaningEn, "A rose smells sweet.");
});
