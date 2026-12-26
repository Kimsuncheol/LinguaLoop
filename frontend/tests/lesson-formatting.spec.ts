import { test, expect, type Page } from "@playwright/test";
import type { Lesson } from "../src/services/lessons";
async function fixture(
  page: Page,
  dialogue = "A Hello there.\nB Nice to see you.\nA Likewise.",
  translation = "A 안녕하세요.\nB 만나서 반가워요.\nA 저도요.",
  overrides: Partial<Lesson> = {},
) {
  const lesson = {
    id: "formatted",
    language: "en",
    title: "Lesson",
    date: "2026-11-13",
    expression: "Nice to see you",
    meaning: "만나서 반가워요",
    reading: null,
    explanation:
      "첫 문장이다.두 번째 문장 Nice to see you이다.\n\n참고로 다른 표현도 있다.",
    dialogue,
    translation,
    words: null,
    vocabulary: [],
    notes: [],
    expressions: [],
    partial: false,
    sourceUrl: null,
    imageUrl: null,
    ...overrides,
  };
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { id: "fixture", name: "Learner" } }),
  );
  await page.route("**/api/review", route => route.fulfill({ json: { items: [] } }));
  await page.route("**/api/lessons**", (route) =>
    route.fulfill({
      json:
        new URL(route.request().url()).pathname === "/api/lessons"
          ? { items: [lesson], nextOffset: null }
          : lesson,
    }),
  );
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Study categories" })
    .getByRole("button", { name: "Expression", exact: true })
    .click();
  await page
    .getByRole("navigation", { name: "Expression lists by language" })
    .getByRole("button", { name: ({ en: "English", ja: "Japanese", zh: "Chinese" } as const)[lesson.language as Lesson["language"]], exact: true })
    .click();
  await page.locator(".lesson-card").first().click();
  await expect(page.locator(".reader-content")).toBeVisible();
}
test("Share lesson sends every section as plain text even with its tabs hidden", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  const shares: ShareData[] = [];
  await page.exposeFunction("recordShare", (payload: ShareData) => { shares.push(payload); });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", {
      value: (window as unknown as { recordShare: (payload: ShareData) => Promise<void> }).recordShare,
    });
  });
  await fixture(page, undefined, undefined, {
    reading: "pronunciation",
    words: "greet 인사하다",
    notes: ["Lesson note"],
    expressions: [{
      text: "Example expression",
      reading: null,
      meaning: null,
      explanation: null,
      examples: [{ text: "Example sentence", reading: null, meaning: "예문" }],
    }],
    sourceUrl: "https://example.com/lesson",
    imageUrl: "https://example.com/lesson.png",
  });
  await expect(page.getByRole("tabpanel", { name: "Dialogue", includeHidden: true })).toBeHidden();
  await page.getByRole("button", { name: "Share lesson", exact: true }).click();
  await expect.poll(() => shares.length).toBe(1);
  expect(Object.keys(shares[0]!)).toEqual(["text"]);
  for (const part of [
    "Nice to see you\npronunciation\n만나서 반가워요",
    "Meaning\n첫 문장이다.",
    "Examples\nExample expression\nExample sentence\n예문",
    "Dialogue\nA: Hello there.\n안녕하세요.",
    "Vocabulary\ngreet 인사하다\n\nLesson note",
    "https://example.com/lesson.png",
    "https://example.com/lesson",
  ]) expect(shares[0]!.text).toContain(part);
});

test("Share lesson offers selectable text when sharing and clipboard are unavailable", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", { value: undefined });
    Object.defineProperty(navigator, "clipboard", { value: undefined });
  });
  await fixture(page);
  await page.getByRole("button", { name: "Share lesson", exact: true }).click();
  const field = page.getByRole("textbox", { name: "Copy this lesson text", exact: true });
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(/Meaning[\s\S]*Dialogue/);
});

test("the complete Korean translation sits at the bottom of each bubble even with a missing OCR speaker", async ({ page }) => {
  await fixture(page,
    "A The trip was incredible. No phone service, just nature.\nSo you could relax, right? It sounds like the perfect escape.\nA It really was. I feel recharged. I'd go again.",
    "A 여행은 최고였어.휴대폰도 안 터졌어.\nB 쉴 수 있었겠다,그치?완벽한 탈출같네.\nA 정말 그랬어.재충전된 기분이야.또 가고 싶다.",
  );
  await page.getByRole("link", { name: "Dialogue", exact: true }).click();
  const rows = page.locator(".dialogue-chat .scroll > div");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(1)).toHaveAttribute("data-speaker", "B");
  await expect(page.locator(".dialogue-chat > .translation")).toHaveCount(0);
  await expect(rows.nth(2).locator(".bubble-original")).toHaveText("It really was. I feel recharged. I'd go again.");
  await expect(rows.nth(2).locator(".bubble-translation")).toHaveText("정말 그랬어. 재충전된 기분이야. 또 가고 싶다.");
  for (const row of await rows.all()) {
    const english = row.locator(".bubble-original");
    const korean = row.locator(".bubble-translation");
    await expect(english).toHaveCount(1);
    await expect(korean).toHaveCount(1);
    await expect(row.locator(".msg > :last-child")).toHaveClass("bubble-translation");
    await expect(english).toHaveAttribute("lang", "en");
    await expect(korean).toHaveAttribute("lang", "ko");
    const a = (await english.boundingBox())!;
    const b = (await korean.boundingBox())!;
    expect(b.y).toBeGreaterThanOrEqual(a.y + a.height);
  }
});
test("meaning paragraphs and the real vue-bubble-chat renderer show A left and B right", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await fixture(page);
  await expect(
    page.locator("#lesson-section-Meaning .meaning-copy p"),
  ).toHaveCount(3);
  await expect(page.locator("#lesson-section-Meaning strong")).toHaveText(
    "Nice to see you",
  );
  const rows = page.locator(".dialogue-chat .scroll > div");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toHaveAttribute("data-speaker", "A");
  await expect(rows.nth(1)).toHaveAttribute("data-speaker", "B");
  await expect(rows.nth(2)).toHaveAttribute("data-speaker", "A");
  await page.getByRole("link", { name: "Dialogue", exact: true }).click();
  const aRow = (await rows.nth(0).boundingBox())!,
    bRow = (await rows.nth(1).boundingBox())!;
  const a = (await rows.nth(0).locator(":scope > div").boundingBox())!;
  const b = (await rows.nth(1).locator(":scope > div").boundingBox())!;
  const aBadge = rows.nth(0).locator(":scope > .character-badge"),
    bBadge = rows.nth(1).locator(":scope > .character-badge");
  await expect(aBadge).toHaveText("A");
  await expect(bBadge).toHaveText("B");
  await expect(aBadge).toHaveCSS("border-radius", "50%");
  await expect(bBadge).toHaveCSS("border-radius", "50%");
  const aCircle = (await aBadge.boundingBox())!,
    bCircle = (await bBadge.boundingBox())!;
  expect(aCircle.width).toBe(aCircle.height);
  expect(bCircle.width).toBe(bCircle.height);
  expect(aCircle.x).toBeCloseTo(aRow.x, 0);
  expect(aCircle.x + aCircle.width).toBeLessThan(a.x);
  expect(b.x + b.width).toBeLessThan(bCircle.x);
  expect(bCircle.x + bCircle.width).toBeCloseTo(bRow.x + bRow.width, 0);
  await expect(rows.locator(":scope > div .name")).toHaveCount(0);
  await expect(rows.nth(0).locator(":scope > div")).toHaveCSS("border-top-left-radius", "4px");
  await expect(rows.nth(0).locator(":scope > div")).toHaveCSS("border-bottom-left-radius", "16px");
  await expect(rows.nth(1).locator(":scope > div")).toHaveCSS("border-top-right-radius", "4px");
  await expect(rows.nth(1).locator(":scope > div")).toHaveCSS("border-bottom-right-radius", "16px");
  expect(b.x).toBeGreaterThan(a.x);
  await expect(rows.nth(0).locator(".bubble-translation")).toHaveText(
    "안녕하세요.",
  );
  await expect(page.locator(".dialogue-chat textarea")).not.toBeVisible();
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    const bubble = rows.nth(1).locator(":scope > div");
    const bubbleColor = colorScheme === "dark" ? "rgb(48, 48, 48)" : "rgb(18, 18, 18)";
    await expect(bubble).toHaveCSS("background-color", bubbleColor);
    await expect(bBadge).toHaveCSS("background-color", bubbleColor);
    await expect(bubble.locator(".bubble-translation")).toHaveCSS(
      "color",
      colorScheme === "dark" ? "rgb(245, 245, 245)" : "rgb(255, 255, 255)",
    );
    await expect(page.locator(".bubble_chat_wrapper")).toHaveCSS(
      "position",
      "static",
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
    ).toBe(false);
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole("tab", { name: "Dialogue", exact: true }).click();
  await expect(rows.nth(1)).toBeVisible();
  await page.goBack();
  await expect(page.locator(".lesson-card").first()).toBeVisible();
  await expect(page.locator(".dialogue-chat .bubble_chat_wrapper")).toHaveCount(
    0,
  );
  expect(errors).toEqual([]);
});
test("HTML-like message text is rendered literally and safely", async ({
  page,
}) => {
  await fixture(
    page,
    'A <img src=x onerror="window.injected=true">\nB Literal text.',
  );
  await expect(page.locator(".dialogue-chat .scroll > div")).toHaveCount(2);
  await expect(page.locator(".dialogue-chat .msg").first()).toContainText(
    "<img",
  );
  await expect(page.locator(".dialogue-chat img")).toHaveCount(0);
  expect(await page.evaluate(() => "injected" in window)).toBe(false);
});

test("dialogue without A/B labels remains available as original text", async ({
  page,
}) => {
  await fixture(page, "No character labels are supplied here.");
  await expect(page.locator(".dialogue-chat > .lesson-copy")).toHaveText(
    "No character labels are supplied here.",
  );
  await expect(page.locator(".bubble_chat_wrapper")).toHaveCount(0);
});

for (const [language, expression, text] of [
  ["en", "Nice to see you", "Hello there."],
  ["ja", "なるほど", "なるほど、そうですか。"],
  ["zh", "你好", "你最近好吗？"],
] as const) {
  test(`${language} expression, speaker icon and bubble select the intended audio clips`, async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    const playback: string[] = [];
    await page.exposeFunction("recordAudio", (url: string) => playback.push(new URL(url).pathname));
    await page.addInitScript(() => {
      window.Audio = function (src: string) {
        const audio = document.createElement("audio");
        Object.defineProperty(audio, "src", { value: new URL(src, location.href).href });
        return audio;
      } as unknown as typeof Audio;
      Object.defineProperty(HTMLMediaElement.prototype, "play", {
        value(this: HTMLMediaElement) {
          return (window as unknown as { recordAudio: (url: string) => Promise<void> }).recordAudio(this.src);
        },
      });
    });
    await fixture(page, undefined, undefined, {
      language,
      expression,
      glossaryEntries: language === "en" ? [{ text: expression, suffix: " 한국어 뜻" }] : [],
      vocabulary: language === "en" ? [] : [{ text: expression, reading: null, meaning: "한국어 뜻", explanation: null, examples: [] }],
      exampleContent: {
        intro: "",
        messages: ["A", "B"].map(speaker => ({ speaker, text, translation: "한국어 뜻" })),
        separateTranslation: null,
      },
    });
    await page.getByRole("heading", { level: 1 }).getByRole("button", { name: expression }).click();
    await page.getByRole("tab", { name: language === "ja" ? "Examples" : "Dialogue" }).click();
    await page.getByRole("button", { name: "Listen to all examples" }).click();
    const rows = page.locator(".dialogue-chat .scroll > div");
    await expect(rows.nth(0)).toHaveAttribute("data-speaker", "A");
    await expect(rows.nth(1)).toHaveAttribute("data-speaker", "B");
    await expect(rows.nth(1)).toHaveClass(/mine/);
    const bubble = page.locator(".playable-bubble").first();
    await expect(bubble).toContainText(text);
    await expect(bubble).toContainText("한국어 뜻");
    await bubble.press("Enter");
    await page.getByRole("tab", { name: "Vocabulary" }).click();
    const word = page.locator(".vocabulary-list").getByRole("button", { name: expression });
    await word.click();
    await expect(word).toHaveCSS("-webkit-tap-highlight-color", "rgba(0, 0, 0, 0)");
    await expect(page.locator(".lesson-audio-status")).toBeEmpty();
    expect(playback).toEqual(["expression", "example", "turn-0", language === "en" ? "glossary-0" : "vocabulary-0"].map(clip =>
      `/api/lessons/${language}/formatted/audio/${clip}`
    ));
  });
}

for (const width of [390, 1200]) {
  test(`audio feedback leaves lesson layout stable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.addInitScript(() => {
      window.Audio = function () {
        return document.createElement("audio");
      } as unknown as typeof Audio;
      Object.defineProperty(HTMLMediaElement.prototype, "play", {
        value(this: HTMLMediaElement) {
          document.addEventListener("test-audio-event", (event) => {
            this.dispatchEvent(new Event((event as CustomEvent<string>).detail));
          }, { once: true });
          return Promise.resolve();
        },
      });
    });
    await fixture(page);
    const snapshot = () => page.evaluate(() => [
      window.scrollY,
      ...Array.from(document.querySelectorAll(".lesson-title-row, .tabs, .lesson-section, .playable-bubble"))
        .flatMap(element => {
          const { x, y, width, height } = element.getBoundingClientRect();
          return [x, y, width, height];
        }),
    ]);
    const expression = page.locator(".lesson-title-row .expression-play");
    const speaker = page.getByRole("button", { name: "Listen to all examples" });
    const bubble = page.locator(".playable-bubble").first();
    if (width > 800) await page.getByRole("tab", { name: "Dialogue" }).click();
    await expect(bubble).toBeVisible();

    for (const [control, event] of [[expression, "playing"], [speaker, "playing"], [bubble, "error"]] as const) {
      await control.scrollIntoViewIfNeeded();
      await expect(control).toHaveCSS("-webkit-tap-highlight-color", "rgba(0, 0, 0, 0)");
      const before = await snapshot();
      await control.click();
      await expect(page.locator(".lesson-audio-status")).toBeEmpty();
      if (control === expression) {
        await expect(expression).toHaveAttribute("aria-pressed", "true");
        await expect(expression).toHaveCSS("text-decoration-line", "none");
      }
      expect(await snapshot()).toEqual(before);
      await page.evaluate(event => {
        document.dispatchEvent(new CustomEvent("test-audio-event", { detail: event }));
      }, event);
      if (event === "error") {
        await expect(page.getByRole("status").filter({ hasText: "Lesson audio is unavailable" })).toBeVisible();
      } else {
        await expect(page.locator(".lesson-audio-status")).toBeEmpty();
      }
      expect(await snapshot()).toEqual(before);
    }
  });
}

test("reaching the end shows Studied again after removal from Review", async ({ page }) => {
  let savedForReview = false;
  let writes = 0;
  await fixture(page, undefined, undefined, {
    explanation: Array.from({ length: 35 }, (_, i) => `This is a long explanation for the reader, paragraph ${i}.`).join("\n\n"),
  });
  // Register after the general lesson fixture, then reload the current detail.
  await page.route("**/api/lessons/en/formatted/study-progress", route => {
    expect(route.request().method()).toBe("PUT");
    expect(route.request().headers()["x-requested-with"]).toBe("LinguaLoop");
    writes += 1;
    const showStudied = !savedForReview;
    savedForReview = true;
    return route.fulfill({ json: { studied: true, showStudied } });
  });
  await page.reload();
  const status = page.locator(".study-announcement");
  await page.clock.install();
  await expect(status).toBeEmpty();
  expect(writes).toBe(0);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(status).toHaveText("Studied");
  await expect(status.locator(".study-snackbar")).toHaveCSS("position", "fixed");
  expect(writes).toBe(1);
  await page.clock.fastForward(3000);
  await expect(status).toBeEmpty();
  await page.reload();
  await expect(page.locator(".study-end")).toBeAttached();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => writes).toBe(2);
  await expect(status).toBeEmpty();

  savedForReview = false;
  await page.reload();
  await expect(page.locator(".study-end")).toBeAttached();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(status).toHaveText("Studied");
  expect(writes).toBe(3);
});

for (const width of [390, 1200]) {
  test(`dialogue TTS button stays sticky within the dialogue section at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 600 });
    const longTurns = Array.from({ length: 12 }, (_, i) =>
      `${i % 2 === 0 ? "A" : "B"} Turn number ${i + 1} with enough dialogue copy to make the section taller than the viewport.`
    ).join("\n");
    const longTranslation = Array.from({ length: 12 }, (_, i) =>
      `${i % 2 === 0 ? "A" : "B"} 화면보다 훨씬 긴 대화 영역을 만들기 위한 ${i + 1}번째 번역 문장입니다.`
    ).join("\n");
    await fixture(page, longTurns, longTranslation, {
      words: Array.from({ length: 20 }, (_, i) => `word${i} 단어 설명 ${i}`).join(" / "),
    });

    if (width > 800) {
      await page.getByRole("tab", { name: "Dialogue", exact: true }).click();
    }
    const section = page.locator("#lesson-section-Dialogue");
    const button = section.getByRole("button", { name: "Listen to all examples" });
    await expect(button).toHaveCSS("position", "sticky");

    const sectionTopDoc = await section.evaluate(el => el.getBoundingClientRect().top + window.scrollY);
    await page.evaluate(y => window.scrollTo(0, y + 220), sectionTopDoc);
    const midBox = (await button.boundingBox())!;
    const expectedTop = width <= 800 ? 76 : 16;
    expect(midBox.y).toBeCloseTo(expectedTop, 0);

    if (width <= 800) {
      const chipsBox = (await page.locator(".section-chips").boundingBox())!;
      expect(midBox.y).toBeGreaterThanOrEqual(chipsBox.y + chipsBox.height);

      const vocabTopDoc = await page.locator("#lesson-section-Vocabulary").evaluate(
        el => el.getBoundingClientRect().top + window.scrollY
      );
      await page.evaluate(y => window.scrollTo(0, y + 100), vocabTopDoc);
      const afterBox = (await button.boundingBox())!;
      expect(afterBox.y).toBeLessThan(0);
    }
  });
}
