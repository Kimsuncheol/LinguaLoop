import { test, expect, type Page } from "@playwright/test";

function lesson(id: string, language = "en") {
  return {
    id,
    language,
    title: id,
    date: "2026-11-12",
    expression: id,
    meaning: `Meaning ${id}`,
    reading: null,
    explanation: "Explanation",
    dialogue: "Dialogue",
    translation: "Translation",
    words: "Words",
    sourceUrl: null,
    imageUrl: null,
    partial: false,
    vocabulary: [],
    notes: [],
    expressions: ["one", "two"].map((word) => ({
      text: `${id} ${word}`,
      reading: null,
      meaning: `Meaning ${word}`,
      explanation: null,
      examples: [],
    })),
  };
}
function vocabFixtureItem(track: string, index = 1) {
  const isJa = track === "jlpt";
  const isIdiom = track === "csat-idioms";
  const level =
    track === "jlpt"
      ? "N5"
      : track === "ielts"
        ? "B2"
        : isIdiom
          ? "ch1"
          : "1";
  const headword = isJa
    ? `単語${index}`
    : isIdiom
      ? `because of ${index}`
      : `motivate ${index}`;
  return {
    id: `${track}-${index}`,
    track,
    language: isJa ? "ja" : "en",
    level,
    headword,
    reading: isJa ? `たんご${index}` : null,
    ipa: isJa || isIdiom ? null : "ˈmoʊtɪveɪt",
    pos: isJa ? null : isIdiom ? "전치사" : "v.",
    meaningKo: `한국어 뜻 ${index}`,
    meaningEn: track === "ielts" || isJa ? `English meaning ${index}` : null,
    detail: isJa
      ? {
          example_ja: "バラはいいにおいがする。",
          example_ja_furigana: "バラはいい匂[にお]いがする。",
          example_ko: "장미는 좋은 냄새가 나죠.",
          example_en: "A rose smells sweet.",
        }
      : isIdiom
        ? {
            example_en: "The game stopped because of rain.",
            example_ko: "비 때문에 경기가 멈췄어요.",
          }
        : {
            senses: [
              {
                gloss: [`한국어 뜻 ${index}`],
                examples: [
                  {
                    target: "Good coaches motivate players.",
                    source: "좋은 코치는 선수들에게 동기를 부여한다.",
                  },
                ],
              },
            ],
          },
  };
}

async function fixture(page: Page, lessonIds = ["first", "second", "slow"]) {
  // Navigation checks dismiss release notices; snackbar behavior has its own suite.
  await page.addInitScript(() => localStorage.setItem("lingualoop-dismissed-release", "2099-01-01T00:00:00.000Z"));
  const control = { failed: false, release: () => {} };
  const savedVocab: ReturnType<typeof vocabFixtureItem>[] = [];
  await page.route("**/back-sentinel", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<h1>Outside the app</h1>",
    }),
  );
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { id: "fixture", name: "Learner" } }),
  );
  await page.route("**/api/review/vocab**", (route) =>
    route.fulfill({ json: { items: savedVocab } }),
  );
  await page.route("**/api/vocab/**", (route) => {
    const url = new URL(route.request().url());
    const parts = url.pathname.split("/").filter(Boolean); // ["api", "vocab", track, id?, action?]
    const track = parts[2] || "csat";
    if (track === "tracks") {
      return route.fulfill({
        json: {
          tracks: [
            {
              track: "csat",
              titleKo: "수능 영단어",
              language: "en",
              count: 305,
              levels: [
                { level: "1", count: 275 },
                { level: "2", count: 30 },
              ],
              updatedAt: null,
            },
            {
              track: "csat-idioms",
              titleKo: "고등·수능 필수 숙어",
              language: "en",
              count: 72,
              levels: [
                { level: "ch1", count: 42 },
                { level: "ch2", count: 30 },
              ],
              updatedAt: null,
            },
            {
              track: "jlpt",
              titleKo: "JLPT 일본어 단어",
              language: "ja",
              count: 70,
              levels: [
                { level: "N5", count: 40 },
                { level: "N4", count: 30 },
              ],
              updatedAt: null,
            },
          ],
        },
      });
    }
    if (parts.length === 3) {
      const lvl = url.searchParams.get("level");
      const offset = Number(url.searchParams.get("offset") || "0");
      const items = [1, 2].map((i) => {
        const base = vocabFixtureItem(track, offset + i);
        return lvl ? { ...base, level: lvl } : base;
      });
      return route.fulfill({ json: { items, nextOffset: null } });
    }
    const id = parts[3]!;
    const index = Number(id.split("-").pop()) || 1;
    const item = { ...vocabFixtureItem(track, index), id };
    if (parts[4] === "study-progress") {
      const already = savedVocab.some((s) => s.track === track && s.id === id);
      if (route.request().method() === "PUT" && !already) {
        savedVocab.unshift(item);
      }
      return route.fulfill({
        json: { studied: true, showStudied: route.request().method() === "PUT" && !already },
      });
    }
    return route.fulfill({ json: item });
  });
  await page.route("**/api/lessons**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/lessons")
      return route.fulfill({
        json: {
          items: lessonIds.map((id) =>
            lesson(id, url.searchParams.get("language") || "en"),
          ),
          nextOffset: null,
        },
      });
    const id = url.pathname.split("/").pop()!;
    if (id === "slow")
      await new Promise<void>((resolve) => {
        control.release = resolve;
      });
    try {
      await route.fulfill(
        control.failed
          ? { status: 503, json: { error: "lessons_unavailable" } }
          : { json: lesson(id, url.pathname.split("/")[3]) },
      );
    } catch {
      /* The browser can abort an in-flight request on Back. */
    }
  });
  return control;
}
const dashboard = (page: Page) =>
  expect(page.locator(".lesson-card").first()).toBeVisible();
const detail = (page: Page) =>
  expect(page.locator(".reader-content")).toBeVisible();
const studyNav = (page: Page) =>
  page.getByRole("navigation", { name: "Study categories" });
const expressionNav = (page: Page) =>
  page.getByRole("navigation", { name: "Expression lists by language" });
const vocabularyNav = (page: Page) =>
  page.getByRole("navigation", { name: "Vocabulary lists by language" });
const openExpressionLanguage = async (page: Page, name: string) => {
  if (await studyNav(page).count()) {
    await studyNav(page).getByRole("button", { name: "Expression", exact: true }).click();
  }
  await expressionNav(page).getByRole("button", { name, exact: true }).click();
};
// All data and authentication are fixture responses; tests never contact providers.
test("library and lesson cards follow the monochrome theme while reader sections use dashed dividers", async ({ page }) => {
  await fixture(page);
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  const expressionCard = studyNav(page).getByRole("button", { name: "Expression", exact: true });
  await expect(expressionCard).toHaveCSS("border-left-width", "1px");
  await expect(expressionCard).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expressionCard.click();
  const language = expressionNav(page).getByRole("button", { name: "English", exact: true });
  const footer = page.locator("footer");
  await expect(language).toHaveCSS("border-left-width", "1px");
  await expect(language).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(footer).toHaveCount(0);

  await page.emulateMedia({ colorScheme: "dark" });
  await expect(language).toHaveCSS("background-color", "rgb(20, 20, 20)");
  await language.click();
  const cards = page.locator(".lesson-card");
  await expect(cards.first()).toHaveCSS("border-left-width", "1px");
  await expect(cards.nth(1)).toHaveCSS("background-color", "rgb(20, 20, 20)");
  await expect(footer).toHaveCount(0);

  await cards.first().click();
  const meaning = page.getByRole("region", { name: "Meaning", exact: true });
  await expect(meaning).toHaveCSS("border-top-style", "dashed");
  await expect(meaning).toHaveCSS("border-left-width", "0px");
  await expect(meaning).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(page.getByRole("region", { name: "Dialogue", exact: true })).toHaveCSS("border-top-style", "dashed");
  await expect(page.getByRole("region", { name: "Vocabulary", exact: true })).toHaveCSS("border-top-style", "dashed");
  await expect(footer).toHaveCount(0);
});

test("expression list bottom-right button returns to top and stays out of lesson views", async ({ page }) => {
  await fixture(page, Array.from({ length: 12 }, (_, i) => `lesson-${i}`));
  await page.goto("/");
  await openExpressionLanguage(page, "English");
  await dashboard(page);
  const button = page.getByRole("button", { name: "Back to top", exact: true });
  await expect(button).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(button).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  const bounds = (await button.boundingBox())!;
  expect(bounds.x + bounds.width).toBeGreaterThan(350);
  const nav = (await page.getByRole('navigation', { name: 'Main navigation' }).boundingBox())!;
  const navGap = nav.y - (bounds.y + bounds.height);
  expect(navGap).toBeGreaterThanOrEqual(0);
  expect(navGap).toBeLessThanOrEqual(24);
  await button.click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await expect(button).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(button).toBeVisible();
  await page.route("**/app-release.json", route => route.fulfill({ json: {
    id: "2100-01-01T00:00:00.000Z", message: "A new update is available",
  } }));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  const snackbar = page.getByRole("complementary", { name: "LinguaLoop update" });
  await expect(snackbar).toBeVisible();
  await expect.poll(async () => {
    const arrow = (await button.boundingBox())!;
    const notice = (await snackbar.boundingBox())!;
    return arrow.y + arrow.height <= notice.y;
  }).toBe(true);
  await page.getByRole("button", { name: "Dismiss update notification" }).click();
  await page.locator(".lesson-card").first().click();
  await detail(page);
  await expect(button).toHaveCount(0);
});

test("the first skeleton and loaded card start at the same position below the heading", async ({ page }) => {
  await fixture(page);
  let release = () => {};
  const pending = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/lessons?**", async (route) => {
    await pending;
    await route.fulfill({ json: { items: [lesson("first")], nextOffset: null } });
  });
  await page.goto("/");
  await openExpressionLanguage(page, "English");
  const skeleton = page.locator(".skeleton-card").first();
  await expect(skeleton).toBeVisible();
  const placeholder = await skeleton.boundingBox();
  release();
  const card = page.locator(".lesson-card").first();
  await expect(card).toBeVisible();
  expect((await card.boundingBox())?.y).toBe(placeholder?.y);
});

test("expression list scroll loads both languages and pauses on pagination errors", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await fixture(page);
  const requests: string[] = [];
  let fail = true;
  let release = () => {};
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/lessons?**", async (route) => {
    const url = new URL(route.request().url());
    const language = url.searchParams.get("language")!;
    const offset = Number(url.searchParams.get("offset"));
    requests.push(`${language}:${offset}`);
    if (offset && fail) {
      await pending;
      return route.fulfill({ status: 503, json: { error: "lessons_unavailable" } });
    }
    return route.fulfill({ json: {
      items: Array.from({ length: 6 }, (_, i) => lesson(`${language}-${offset + i}`, language)),
      nextOffset: offset ? null : 6,
    } });
  });
  await page.goto("/");
  await openExpressionLanguage(page, "English");
  await expect(page.locator(".lesson-card")).toHaveCount(6);
  expect(requests).toEqual(["en:0"]);
  await page.locator(".load-more").scrollIntoViewIfNeeded();
  await expect(page.getByRole("status", { name: "Loading more lessons", exact: true })).toBeVisible();
  await expect(page.locator(".load-more")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Loading…", exact: true })).toHaveCount(0);
  release();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.locator(".lesson-card")).toHaveCount(6);
  expect(requests).toEqual(["en:0", "en:6"]);
  fail = false;
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(page.locator(".lesson-card")).toHaveCount(12);
  await expect(page.locator(".load-more")).toHaveCount(0);
  await page.goBack();
  await openExpressionLanguage(page, "Japanese");
  await expect(page.locator(".lesson-card")).toHaveCount(6);
  await page.locator(".load-more").scrollIntoViewIfNeeded();
  await expect(page.locator(".lesson-card")).toHaveCount(12);
  await expect(page.locator(".load-more")).toHaveCount(0);
  expect(requests).toEqual(["en:0", "en:6", "en:6", "ja:0", "ja:6"]);
});

test("focused navigation headings have no frame in light and dark themes", async ({ page }) => {
  await fixture(page);
  await page.goto("/");
  await openExpressionLanguage(page, "English");
  await dashboard(page);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.locator(".lesson-card").first().click();
    await detail(page);
    await expect(page.locator(".lesson-title-row > h1")).toBeFocused();
    await expect(page.locator(".lesson-title-row > h1")).toHaveCSS("outline-style", "none");
    await page.goBack();
    await dashboard(page);
    await expect(page.locator(".view h1")).toBeFocused();
    await expect(page.locator(".view h1")).toHaveCSS("outline-style", "none");
    await page.keyboard.press("Tab");
    await expect(page.locator(":focus")).toHaveCSS("outline-style", "solid");
  }
});

test("Back and Forward restore the dashboard, expression list, and lesson", async ({ page }) => {
  await fixture(page);
  await page.goto("/");
  await openExpressionLanguage(page, "English");
  await dashboard(page);
  await expect(page.getByRole("button", { name: /practice/i })).toHaveCount(0);
  await page.locator(".lesson-card").first().click();
  await detail(page);
  await expect(page.getByRole("button", { name: /practice/i })).toHaveCount(0);
  await page.goBack();
  await dashboard(page);
  await page.goBack();
  await expect(expressionNav(page).locator(".language-card")).toHaveCount(3);
  await page.goBack();
  await expect(studyNav(page).locator(".language-card")).toHaveCount(2);
  await page.goForward();
  await expect(expressionNav(page).locator(".language-card")).toHaveCount(3);
  await page.goForward();
  await dashboard(page);
  await page.goForward();
  await detail(page);
  await expect(page.locator(".lesson-title-row > h1")).toHaveText("first");
});

test("reloading restores a lesson and redirects legacy practice entries to expressions", async ({ page }) => {
  await fixture(page);
  await page.goto("/");
  await openExpressionLanguage(page, "English");
  await dashboard(page);
  await page.locator(".lesson-card").first().click();
  await detail(page);
  const length = await page.evaluate(() => history.length);
  await page.reload();
  await detail(page);
  expect(await page.evaluate(() => history.length)).toBe(length);
  const saved = await page.evaluate(() => JSON.stringify(history.state));
  expect(saved).not.toContain("Meaning");
  expect(saved).not.toContain("Dialogue");
  await page.evaluate(() => {
    const entry = history.state.lingualoop;
    history.replaceState({ lingualoop: { ...entry, view: { ...entry.view, kind: "practice" } } }, "");
  });
  await page.reload();
  await dashboard(page);
  expect(await page.evaluate(() => history.state.lingualoop.view.kind)).toBe("expressions");
  await page.getByRole("link", { name: "LinguaLoop home", exact: true }).click();
  await expect(studyNav(page).locator(".language-card")).toHaveCount(2);
});

test("Back cancels loading and retries do not create extra entries", async ({
  page,
}) => {
  const control = await fixture(page);
  await page.goto("/");
  await openExpressionLanguage(page, "English");
  await dashboard(page);
  control.failed = true;
  await page.locator(".lesson-card").nth(1).click();
  await expect(page.getByRole("alert")).toBeVisible();
  const length = await page.evaluate(() => history.length);
  control.failed = false;
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await detail(page);
  expect(await page.evaluate(() => history.length)).toBe(length);
  await page.goBack();
  await dashboard(page);
  await page.locator(".lesson-card").nth(2).click();
  await expect(
    page.getByRole("status", { name: "Loading lesson detail", exact: true }),
  ).toBeVisible();
  await page.goBack();
  await dashboard(page);
  control.release();
  await expect(page.locator(".reader-content")).toHaveCount(0);
});

test("language cards open separate lists and Home returns to the guarded dashboard", async ({ page }) => {
  await fixture(page);
  await page.goto("/back-sentinel");
  await page.goto("/");
  const rootCards = studyNav(page).locator(".language-card");
  await expect(rootCards).toHaveCount(2);
  await expect(rootCards).toHaveText(["Vocabulary", "Expression"]);
  await studyNav(page).getByRole("button", { name: "Expression", exact: true }).click();
  const cards = expressionNav(page).locator(".language-card");
  await expect(cards).toHaveCount(3);
  await expect(cards).toHaveText(["AaEnglish", "あJapanese", "文Chinese"]);
  await expect(page.locator(".language-switch, .lesson-card")).toHaveCount(0);
  const cardBoxes = () => cards.evaluateAll(nodes => nodes.map(node => {
    const { x, y, width, height } = node.getBoundingClientRect();
    return { x, y, width, height };
  }));
  const boxes = await cardBoxes();
  expect(boxes[0]!.x).toBe(boxes[2]!.x);
  expect(boxes[1]!.y).toBe(boxes[0]!.y);
  expect(boxes[1]!.x).toBeGreaterThan(boxes[0]!.x);
  expect(boxes[2]!.y).toBeGreaterThan(boxes[1]!.y);
  for (const box of boxes) {
    expect(Math.abs(box.width - box.height)).toBeLessThan(1);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  await page.setViewportSize({ width: 1180, height: 844 });
  const wide = await cardBoxes();
  expect(wide[0]!.x).toBe((await expressionNav(page).boundingBox())!.x);
  expect(wide[2]!.y).toBe(wide[0]!.y);
  expect(wide[2]!.x).toBeGreaterThan(wide[1]!.x);
  for (const name of ["Japanese", "Chinese", "English"]) {
    await openExpressionLanguage(page, name);
    await dashboard(page);
    await expect(page.getByRole("heading", { name: `${name} expressions`, exact: true })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Expression lists by language" })).toHaveCount(0);
    await page.reload();
    await dashboard(page);
    await page.goBack();
    await expect(cards).toHaveCount(3);
  }
  await openExpressionLanguage(page, "English");
  await page.locator(".lesson-card").first().click();
  await detail(page);
  await page.getByRole("link", { name: "LinguaLoop home", exact: true }).click();
  await expect(rootCards).toHaveCount(2);
  expect(await page.evaluate(() => history.state.lingualoop.depth)).toBe(0);
  await page.goBack();
  const confirmation = page.getByRole("dialog", { name: "Leave LinguaLoop?" });
  await expect(confirmation).toBeVisible();
  await expect(page.getByRole("button", { name: "Stay", exact: true })).toBeFocused();
  const length = await page.evaluate(() => history.length);
  await page.getByRole("button", { name: "Stay", exact: true }).click();
  for (let i = 0; i < 2; i++) {
    await page.goBack();
    await expect(confirmation).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(confirmation).not.toBeVisible();
  }
  expect(await page.evaluate(() => history.length)).toBe(length);
  await page.goBack();
  await expect(confirmation).toBeVisible();
  await page.getByRole("button", { name: "Leave", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Outside the app" })).toBeVisible();
});

test("Back after signing out never restores authenticated lesson content", async ({
  page,
}) => {
  await fixture(page);
  await page.route("**/api/auth/logout", (route) =>
    route.fulfill({ status: 204 }),
  );
  await page.goto("/");
  await openExpressionLanguage(page, "English");
  await dashboard(page);
  await page.locator(".lesson-card").first().click();
  await detail(page);
  await page.getByLabel("Open settings and account").click();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "Continue with KakaoTalk →", exact: true }),
  ).toBeVisible();
  await page.goBack();
  await page.goBack();
  await page.goForward();
  await expect(
    page.locator(".reader-content, .lesson-card"),
  ).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Continue with KakaoTalk →", exact: true }),
  ).toBeVisible();
});

test("fresh dashboard asks before leaving and disarms for native Back if closing is unavailable", async ({
  page,
}) => {
  await fixture(page);
  // Model an installed launch with no prior document; a test tab may otherwise
  // include about:blank as a real previous page.
  await page.addInitScript(() => {
    if (!history.state?.lingualoop)
      history.replaceState(
        {
          lingualoop: {
            version: 1,
            key: "installed-root",
            depth: 0,
            parent: null,
            view: { kind: "dashboard", language: "en" },
            scroll: 0,
            exitGuard: { id: "installed-exit", previous: false },
            exitBoundary: true,
          },
        },
        "",
      );
  });
  await page.goto("/");
  await expect(studyNav(page).locator(".language-card")).toHaveCount(2);
  const length = await page.evaluate(() => history.length);
  await page.reload();
  await expect(studyNav(page).locator(".language-card")).toHaveCount(2);
  expect(await page.evaluate(() => history.length)).toBe(length);
  await page.goBack();
  const confirmation = page.getByRole("dialog", { name: "Leave LinguaLoop?" });
  await expect(confirmation).toBeVisible();
  await page.getByRole("button", { name: "Leave", exact: true }).click();
  await expect(confirmation).not.toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: "Press Back once more" }),
  ).toContainText("Press Back once more to leave");
  expect(await page.evaluate(() => history.state.lingualoop.exitBoundary)).toBe(
    true,
  );
  await openExpressionLanguage(page, "English");
  await page.locator(".lesson-card").first().click();
  await detail(page);
  await page.goBack();
  await dashboard(page);
  await page.goBack();
  await expect(expressionNav(page).locator(".language-card")).toHaveCount(3);
  await page.goBack();
  await expect(studyNav(page).locator(".language-card")).toHaveCount(2);
  await page.goBack();
  await expect(confirmation).toBeVisible();
});

test("vocabulary card navigates through English and Japanese exam tracks, filters, detail, and Review saving", async ({ page }) => {
  await fixture(page);
  await page.goto("/");
  await expect(studyNav(page).getByRole("button")).toHaveText(["Vocabulary", "Expression"]);

  await studyNav(page).getByRole("button", { name: "Vocabulary", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Vocabulary", exact: true })).toBeVisible();
  await expect(vocabularyNav(page).locator(".language-card")).toHaveText(["AaEnglish", "あJapanese"]);

  await vocabularyNav(page).getByRole("button", { name: "English", exact: true }).click();
  await expect(page.getByRole("heading", { name: "English vocabulary", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /back/i })).toHaveCount(0);
  const englishExams = page.getByRole("navigation", { name: "English vocabulary categories" }).getByRole("button");
  await expect(englishExams).toHaveText(["Korean SAT", "TOEIC", "TOEFL", "IELTS"]);

  await englishExams.filter({ hasText: "Korean SAT" }).click();
  await expect(page.getByRole("heading", { name: "Korean SAT", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /back/i })).toHaveCount(0);

  // Korean SAT includes Words (Lv. 1–6) and Idioms (Ch. 1–4) with Day selection and no searchbar
  await expect(page.getByRole("searchbox")).toHaveCount(0);
  const satCategory = page.getByRole("group", { name: "Korean SAT category" });
  await expect(satCategory.getByRole("button")).toHaveText(["Words", "Idioms"]);
  await expect(page.getByRole("group", { name: "Filter by level" }).getByRole("button")).toHaveText([
    "Lv. 1", "Lv. 2", "Lv. 3", "Lv. 4", "Lv. 5", "Lv. 6",
  ]);
  const csatDays = page.getByRole("navigation", { name: "Korean SAT Lv. 1 days" }).getByRole("button");
  await expect(csatDays).toHaveCount(10);
  await expect(csatDays.nth(0)).toContainText("Day 1");
  await expect(csatDays.nth(0)).toContainText("30 words");
  await expect(csatDays.nth(9)).toContainText("Day 10");
  await expect(csatDays.nth(9)).toContainText("5 words");

  // Minimum 4 columns on narrow/mobile viewports, expanding to >4 columns on wide screens
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const rowCols = await csatDays.evaluateAll((nodes) => {
      const firstY = Math.round(nodes[0]!.getBoundingClientRect().y);
      return nodes.filter((n) => Math.round(n.getBoundingClientRect().y) === firstY).length;
    });
    expect(rowCols).toBe(4);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  await page.setViewportSize({ width: 1180, height: 844 });
  const wideRowCols = await csatDays.evaluateAll((nodes) => {
    const firstY = Math.round(nodes[0]!.getBoundingClientRect().y);
    return nodes.filter((n) => Math.round(n.getBoundingClientRect().y) === firstY).length;
  });
  expect(wideRowCols).toBeGreaterThan(4);
  await page.setViewportSize({ width: 390, height: 844 });

  // Switch to Idioms sub-track under Korean SAT
  await satCategory.getByRole("button", { name: "Idioms", exact: true }).click();
  await expect(page.getByRole("group", { name: "Filter by level" }).getByRole("button")).toHaveText([
    "Ch. 1", "Ch. 2", "Ch. 3", "Ch. 4",
  ]);
  const idiomDays = page.getByRole("navigation", { name: "Korean SAT Ch. 1 days" }).getByRole("button");
  await expect(idiomDays).toHaveCount(2);
  await expect(idiomDays.nth(1)).toContainText("12 words");

  // Open Day 1 -> shows that Day's word cards without a searchbar
  await idiomDays.first().click();
  await expect(page.getByRole("heading", { name: "Day 1", exact: true })).toBeVisible();
  await expect(page.getByRole("searchbox")).toHaveCount(0);
  await expect(page.locator(".vocab-card").first()).toContainText("because of 1");

  // Reloading on Day 1 restores Day 1 cleanly
  await page.reload();
  await expect(page.getByRole("heading", { name: "Day 1", exact: true })).toBeVisible();
  await expect(page.locator(".vocab-card").first()).toContainText("because of 1");

  // Open word detail -> auto-saves to Review → Vocabulary when scrolled to end
  await page.locator(".vocab-card").first().click();
  await expect(page.getByRole("heading", { name: "because of 1", level: 1 })).toBeVisible();
  await expect(page.getByText("The game stopped because of rain.")).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(page.locator(".study-announcement")).toHaveText("Studied");

  // Reloading preserves the vocabulary entry detail view
  await page.reload();
  await expect(page.getByRole("heading", { name: "because of 1", level: 1 })).toBeVisible();

  // Check Review → Vocabulary displays the newly studied entry and opens it
  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name: "Review" }).click();
  await page.getByRole("navigation", { name: "Review categories" }).getByRole("button", { name: "Vocabulary", exact: true }).click();
  await expect(page.locator(".review-open")).toHaveCount(1);
  await expect(page.locator(".review-open").first()).toContainText("because of 1");
  await page.locator(".review-open").first().click();
  await expect(page.getByRole("heading", { name: "because of 1", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "Play audio", exact: true })).toBeVisible();

  // Navigate to Japanese → JLPT → Day 2
  await page.getByRole("link", { name: "LinguaLoop home", exact: true }).click();
  await studyNav(page).getByRole("button", { name: "Vocabulary", exact: true }).click();
  await vocabularyNav(page).getByRole("button", { name: "Japanese", exact: true }).click();
  const japaneseExams = page.getByRole("navigation", { name: "Japanese vocabulary categories" }).getByRole("button");
  await expect(japaneseExams).toHaveText(["JLPT"]);
  await japaneseExams.click();
  await expect(page.getByRole("heading", { name: "JLPT", exact: true })).toBeVisible();
  await expect(page.getByRole("group", { name: "Filter by level" }).getByRole("button")).toHaveText([
    "N5", "N4", "N3", "N2", "N1",
  ]);
  const jlptDays = page.getByRole("navigation", { name: "JLPT N5 days" }).getByRole("button");
  await expect(jlptDays).toHaveCount(2);
  await jlptDays.nth(1).click();
  await expect(page.getByRole("heading", { name: "Day 2", exact: true })).toBeVisible();
  await expect(page.locator(".vocab-card").first()).toContainText("単語31");

  await page.getByRole("link", { name: "LinguaLoop home", exact: true }).click();
  await expect(studyNav(page).locator(".language-card")).toHaveCount(2);
  expect(await page.evaluate(() => history.state.lingualoop.depth)).toBe(0);
});

test("Review opens with Vocabulary and Expression cards and supports Back navigation", async ({ page }) => {
  await fixture(page);
  await page.route("**/api/review", (route) => route.fulfill({ json: { items: [] } }));
  await page.goto("/");
  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name: "Review" }).click();
  const reviewCards = page.getByRole("navigation", { name: "Review categories" }).locator(".language-card");
  await expect(reviewCards).toHaveCount(2);
  await expect(reviewCards).toHaveText(["Vocabulary", "Expression"]);

  await reviewCards.filter({ hasText: "Vocabulary" }).click();
  await expect(page.getByRole("heading", { name: "Vocabulary", exact: true })).toBeVisible();
  await expect(page.getByRole("group", { name: "Filter by language" }).getByRole("button")).toHaveText(["English", "Japanese"]);
  await expect(page.getByRole("heading", { name: "No saved vocabulary yet" })).toBeVisible();
  await page.getByRole("group", { name: "Filter by language" }).getByRole("button", { name: "English", exact: true }).click();
  await expect(page.getByRole("heading", { name: "No English vocabulary yet" })).toBeVisible();
  await page.getByRole("button", { name: "Browse English vocabulary" }).click();
  await expect(page.getByRole("heading", { name: "English vocabulary", exact: true })).toBeVisible();

  await page.goBack();
  await page.goBack();
  await expect(reviewCards).toHaveCount(2);
  await reviewCards.filter({ hasText: "Expression" }).click();
  await expect(page.getByRole("heading", { name: "Expression", exact: true })).toBeVisible();
  await expect(page.getByRole("group", { name: "Filter by language" }).getByRole("button")).toHaveText(["English", "Japanese", "Chinese"]);
  await expect(page.getByRole("heading", { name: "Nothing saved yet" })).toBeVisible();
});
