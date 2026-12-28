import { test, expect, type Page } from '@playwright/test';
async function fixture(page: Page, signedIn = false) {
  await page.addInitScript(() => localStorage.setItem('lingualoop-dismissed-release', '2099-01-01T00:00:00.000Z'));
  await page.route('**/api/auth/me', route => route.fulfill(signedIn ? { json: { id: 'fixture', name: 'Learner' } } : { status: 401, json: { error: 'unauthenticated' } }));
  if (signedIn) {
    await page.route('**/api/review/vocab**', route => route.fulfill({ json: { items: [] } }));
    await page.route('**/api/review', route => route.fulfill({ json: { items: [] } }));
    await page.route('**/api/vocab/**', route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/vocab/tracks') {
        return route.fulfill({
          json: {
            tracks: [{
              track: 'csat',
              titleKo: '수능 영단어',
              language: 'en',
              count: 45,
              levels: [{ level: '1', count: 45 }],
              updatedAt: null,
            }],
          },
        });
      }
      return route.fulfill({
        json: {
          items: [{
            id: 'csat-1',
            track: 'csat',
            language: 'en',
            level: '1',
            headword: 'motivate',
            reading: null,
            ipa: 'ˈmoʊtɪveɪt',
            pos: 'v.',
            meaningKo: '동기를 부여하다',
            meaningEn: null,
            detail: {},
          }],
          nextOffset: null,
        },
      });
    });
  }
  await page.route('**/api/lessons**', route => {
    const url = new URL(route.request().url());
    const language = url.searchParams.get('language') || url.pathname.split('/')[3];
    const item = { id: 'fixture', language, expression: '歯磨き粉を絞り出す', meaning: '치약을 짜내다', reading: 'はみがきこを しぼりだす', date: '2026-11-16', vocabulary: [], notes: [], expressions: [{ text: '歯磨き粉を絞り出す', meaning: '치약을 짜내다', reading: 'はみがきこを しぼりだす', examples: [] }] };
    return route.fulfill({ json: url.pathname === '/api/lessons' ? { items: [item], nextOffset: null } : item });
  });
}
async function settings(page: Page) {
  await page.locator('.bento-toggle').click();
  await page.locator('.bento-panel button', { hasText: /^(App language|앱 언어)$/ }).click();
  await expect(page.locator('.app-language-view h1')).toBeVisible();
}
test('Google sign-in appears alongside Kakao when enabled', async ({ page }) => {
  await fixture(page);
  await page.goto('/');
  const google = page.getByRole('link', { name: 'Continue with Google' });
  const kakao = page.getByRole('link', { name: /Continue with KakaoTalk/ });
  await expect(kakao).toBeVisible();
  await expect(google).toHaveCount(0);
  await page.route('**/api/auth/me', route => route.fulfill({
    status: 401,
    headers: { 'X-LinguaLoop-Google-Sign-In': 'available' },
    json: { error: 'unauthenticated' },
  }));
  await page.route('**/api/auth/google/login', route => route.fulfill({ body: 'Google login entry' }));
  await page.reload();
  await expect(kakao).toBeVisible();
  await expect(google).toHaveAttribute('href', '/api/auth/google/login');
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Review' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in required', exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Review categories' })).toHaveCount(0);
  await expect(kakao).toHaveAttribute('href', '/api/auth/kakao/login');
  await expect(google).toHaveAttribute('href', '/api/auth/google/login');
  await google.click();
  await expect(page).toHaveURL(/\/api\/auth\/google\/login$/);
});

test('system bar color follows explicit and system appearance modes', async ({ page }) => {
  await fixture(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  const theme = page.locator('meta[name="theme-color"]');
  const root = page.locator('html');
  await expect(page.locator('meta[name="viewport"]')).toHaveAttribute('content', /viewport-fit=cover/);
  await expect(theme).toHaveAttribute('content', '#0a0a0a');
  await expect(root).toHaveCSS('background-color', 'rgb(10, 10, 10)');

  await page.getByLabel('Open settings and account').click();
  await page.getByRole('button', { name: 'Appearance: System. Switch to Light' }).click();
  await expect(theme).toHaveAttribute('content', '#f8f9fa');
  await expect(root).toHaveCSS('background-color', 'rgb(248, 249, 250)');
  await page.getByRole('button', { name: 'Appearance: Light. Switch to Dark' }).click();
  await expect(theme).toHaveAttribute('content', '#0a0a0a');

  await page.emulateMedia({ colorScheme: 'light' });
  await page.reload();
  await expect(theme).toHaveAttribute('content', '#0a0a0a');
  await page.getByLabel('Open settings and account').click();
  await page.getByRole('button', { name: 'Appearance: Dark. Switch to System' }).click();
  await expect(theme).toHaveAttribute('content', '#f8f9fa');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(theme).toHaveAttribute('content', '#0a0a0a');
});

test('the bento shares the homepage from a signed-in expression list', async ({ page }) => {
  await fixture(page, true);
  const shares: ShareData[] = [];
  await page.exposeFunction('recordShare', (data: ShareData) => { shares.push(data); });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', {
      value: (window as unknown as { recordShare: (data: ShareData) => Promise<void> }).recordShare,
    });
  });
  await page.goto('/?preview=fixture');
  await page.getByRole('navigation', { name: 'Study categories' }).getByRole('button', { name: 'Expression', exact: true }).click();
  await page.getByRole('navigation', { name: 'Expression lists by language' }).getByRole('button', { name: 'Japanese', exact: true }).click();
  await expect(page.locator('.lesson-card')).toBeVisible();
  await page.getByLabel('Open settings and account').click();
  await page.getByRole('button', { name: 'Share website', exact: true }).click();
  await expect.poll(() => shares).toEqual([{ title: 'LinguaLoop', url: new URL('/', page.url()).href }]);
});

test('signed-out users can copy the website link from the bento', async ({ page }) => {
  await fixture(page);
  const links: string[] = [];
  await page.exposeFunction('recordCopy', (url: string) => { links.push(url); });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined });
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: (window as unknown as { recordCopy: (url: string) => Promise<void> }).recordCopy },
    });
  });
  await page.goto('/');
  await expect(page.locator('.welcome')).toBeVisible();
  const menu = page.getByLabel('Open settings and account');
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const logo = (await page.locator('.brand-icon').boundingBox())!;
    const dots = (await page.locator('.bento-dots').boundingBox())!;
    const button = (await menu.boundingBox())!;
    expect(width - dots.x - dots.width).toBeCloseTo(logo.x);
    expect(button.width).toBeGreaterThanOrEqual(44);
    expect(button.height).toBeGreaterThanOrEqual(44);
  }
  await menu.click();
  await page.getByRole('button', { name: 'Share website', exact: true }).click();
  await expect(page.getByText('Website link copied', { exact: true })).toBeVisible();
  expect(links).toEqual([new URL('/', page.url()).href]);
});

test('System follows Korean, explicit English persists, and signed-out settings supports Back', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ locale: 'ko-KR', baseURL });
  const page = await context.newPage(); await fixture(page); await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ko');
  await expect(page.getByRole('link', { name: '카카오톡으로 시작하기 →' })).toBeVisible();
  await settings(page); await expect(page.locator('input[value=system]')).toBeChecked();
  await page.locator('input[value=en]').check();
  await expect(page.getByRole('heading', { name: 'App language', exact: true })).toBeVisible();
  await page.reload(); await expect(page.locator('input[value=en]')).toBeChecked();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('button', { name: '← Back', exact: true })).toHaveCount(0);
  await page.goBack();
  await expect(page.locator('.welcome')).toBeVisible();
  await settings(page); await page.locator('input[value=system]').check();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ko');
  await expect(page.getByRole('heading', { name: '앱 언어', exact: true })).toBeVisible();
  await context.close();
});
test('unsupported system language falls back to English', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ locale: 'fr-FR', baseURL }); const page = await context.newPage();
  await fixture(page); await page.goto('/'); await settings(page);
  await expect(page.locator('input[value=system]')).toBeChecked(); await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await context.close();
});
test('UI language preserves course, source text and the open lesson', async ({ page }) => {
  await fixture(page, true); const requests: string[] = [];
  page.on('request', request => { if (request.url().includes('/api/lessons?')) requests.push(new URL(request.url()).searchParams.get('language')!); });
  await page.goto('/');
  await page.getByRole('navigation', { name: 'Study categories' }).getByRole('button', { name: 'Expression', exact: true }).click();
  await page.getByRole('navigation', { name: 'Expression lists by language' }).getByRole('button', { name: 'Japanese', exact: true }).click();
  await expect(page.locator('.lesson-card')).toBeVisible(); await settings(page); await page.locator('input[value=ko]').check();
  await expect(page.getByRole('button', { name: '← 뒤로', exact: true })).toHaveCount(0);
  await page.goBack();
  await expect(page.getByRole('heading', { name: '일본어 표현', exact: true })).toBeVisible();
  await expect(page.locator('.lesson-card h2')).toHaveText('歯磨き粉を絞り出す');
  await expect(page.locator('.lesson-card .reading')).toHaveText('はみがきこを しぼりだす');
  await page.locator('.lesson-card').click(); await expect(page.locator('.lesson-title-row > h1')).toHaveText('歯磨き粉を絞り出す');
  await settings(page); await page.locator('input[value=en]').check(); await page.goBack();
  await expect(page.locator('.lesson-title-row > h1')).toHaveText('歯磨き粉を絞り出す');
  await expect(page.locator('.reader-content > .meaning')).toHaveText('치약을 짜내다');
  expect(requests).toEqual(['ja']);
  await page.getByRole('link', { name: 'LinguaLoop home', exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Study categories' }).locator('.language-card')).toHaveCount(2);
});
test('System reacts to languagechange and choices synchronize across tabs', async ({ page, context }) => {
  await fixture(page); await page.goto('/'); await expect(page.locator('.welcome')).toBeVisible();
  await page.evaluate(() => { Object.defineProperty(navigator, 'languages', { configurable: true, value: ['ko-KR'] }); window.dispatchEvent(new Event('languagechange')); });
  await expect(page.locator('html')).toHaveAttribute('lang', 'ko');
  const other = await context.newPage(); await fixture(other); await other.goto('/'); await settings(other);
  await other.locator('input[value=en]').check(); await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await other.locator('input[value=ko]').check(); await expect(page.locator('html')).toHaveAttribute('lang', 'ko');
});
test('unavailable storage defaults to System and still allows changing language', async ({ page }) => {
  await fixture(page); await page.addInitScript(() => { Storage.prototype.getItem = () => { throw new Error('Unavailable'); }; Storage.prototype.setItem = () => { throw new Error('Unavailable'); }; });
  await page.goto('/'); await settings(page); await expect(page.locator('input[value=system]')).toBeChecked();
  await page.locator('input[value=ko]').check(); await expect(page.locator('html')).toHaveAttribute('lang', 'ko');
  await expect(page.getByRole('button', { name: '← 뒤로', exact: true })).toHaveCount(0);
  await page.goBack();
  await expect(page.getByRole('link', { name: '카카오톡으로 시작하기 →' })).toBeVisible();
});
test('Korean loading, errors and release notices use the interface language', async ({ page }) => {
  await fixture(page, true); await page.addInitScript(() => localStorage.setItem('lingualoop-app-language', 'ko'));
  let release = () => {}; const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/lessons?**', async route => { await pending; await route.fulfill({ status: 503, json: { error: 'lessons_unavailable' } }); });
  await page.goto('/');
  await page.getByRole('navigation', { name: '학습 영역' }).getByRole('button', { name: '표현', exact: true }).click();
  await page.getByRole('navigation', { name: '언어별 표현 목록' }).getByRole('button', { name: '영어', exact: true }).click();
  await expect(page.getByRole('status', { name: '영어 학습 자료 불러오는 중', exact: true })).toBeVisible(); release();
  await expect(page.getByRole('alert')).toContainText('지금은 학습 자료를 불러올 수 없습니다.');
  await page.route('**/app-release.json', route => route.fulfill({ json: { id: '2100-01-01T00:00:00.000Z', message: 'New improvements', messageKo: '새로운 개선 사항' } }));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByRole('complementary', { name: 'LinguaLoop 업데이트' })).toContainText('업데이트 가능');
  await expect(page.getByRole('button', { name: '지금 업데이트', exact: true })).toBeVisible();
});

test('signed-in language settings survive reload and Back/Forward', async ({ page }) => {
  await fixture(page, true); await page.goto('/');
  await expect(page.getByRole('navigation', { name: 'Study categories' }).locator('.language-card')).toHaveCount(2);
  await settings(page); await page.locator('input[value=ko]').check(); await page.reload();
  await expect(page.locator('.app-language-view h1')).toHaveText('앱 언어');
  await expect(page.locator('input[value=ko]')).toBeChecked();
  await page.goBack();
  await expect(page.getByRole('navigation', { name: '학습 영역' }).getByRole('button', { name: '어휘', exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: '학습 영역' }).getByRole('button', { name: '표현', exact: true })).toBeVisible();
  await page.getByRole('navigation', { name: '학습 영역' }).getByRole('button', { name: '어휘', exact: true }).click();
  await page.getByRole('navigation', { name: '언어별 어휘 목록' }).getByRole('button', { name: '영어', exact: true }).click();
  await expect(page.getByRole('heading', { name: '영어 어휘', exact: true })).toBeVisible();
  await page.getByRole('navigation', { name: '영어 어휘 시험 목록' }).getByRole('button', { name: '수능', exact: true }).click();
  await expect(page.getByRole('heading', { name: '수능', exact: true })).toBeVisible();
  await expect(page.getByRole('group', { name: '수능 어휘 구분' }).getByRole('button')).toHaveText(['단어', '숙어']);
  const days = page.getByRole('navigation', { name: '수능 Lv. 1 Day 목록' }).getByRole('button');
  await expect(days).toHaveCount(2);
  await expect(days.first()).toContainText('30개 어휘');
  await days.first().click();
  await expect(page.getByRole('heading', { name: 'Day 1', exact: true })).toBeVisible();
  await expect(page.locator('.vocab-card h2')).toHaveText('motivate');
  await page.goBack();
  await page.goBack();
  await page.goBack();
  await page.goBack();
  await settings(page);
  await expect(page.locator('.app-language-view h1')).toHaveText('앱 언어');
  expect(await page.evaluate(() => JSON.stringify(history.state))).not.toContain('치약');
});

test('invalid saved preference defaults to System and session network errors are localized', async ({ page }) => {
  await fixture(page); await page.addInitScript(() => { if (!localStorage.getItem('lingualoop-app-language')) localStorage.setItem('lingualoop-app-language', 'invalid'); });
  await page.goto('/'); await settings(page); await expect(page.locator('input[value=system]')).toBeChecked();
  await page.locator('input[value=ko]').check(); await expect(page.getByRole('button', { name: '← 뒤로', exact: true })).toHaveCount(0); await page.goBack();
  await page.route('**/api/auth/me', route => route.abort()); await page.reload();
  await expect(page.getByRole('alert')).toContainText('로그인 정보를 불러오지 못했습니다.');
  await expect(page.getByRole('button', { name: '다시 시도', exact: true })).toBeVisible();
});

for (const signedIn of [false, true]) {
  test(`bottom navigation and settings hierarchy for ${signedIn ? 'members' : 'guests'}`, async ({ page }) => {
    await fixture(page, signedIn);
    await page.goto('/');
    const nav = page.getByRole('navigation', { name: 'Main navigation' });
    const tab = (name: string) => nav.getByRole('button', { name });
    await expect(tab('Library')).toHaveAttribute('aria-current', 'page');
    await tab('Settings').click();
    await expect(page.getByRole('banner')).toHaveCount(0);
    const heading = page.getByRole('heading', { name: 'Settings', exact: true });
    expect((await heading.boundingBox())!.y).toBeLessThan(60);
    const preferences = page.locator('.settings-list');
    await expect(tab('Settings')).toHaveAttribute('aria-current', 'page');
    await preferences.getByRole('button', { name: 'Appearance System' }).click();
    await expect(page.getByRole('banner')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '← Back', exact: true })).toHaveCount(0);
    await page.getByRole('radio', { name: /Dark/ }).check();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.reload();
    await expect(page.getByRole('radio', { name: /Dark/ })).toBeChecked();
    await page.goBack();
    await expect(preferences.getByRole('button', { name: 'Appearance Dark' })).toBeVisible();
    await preferences.getByRole('button', { name: 'App language System' }).click();
    await expect(page.getByRole('banner')).toHaveCount(0);
    await page.getByRole('radio', { name: /English/ }).check();
    await expect(page.getByRole('button', { name: '← Back', exact: true })).toHaveCount(0);
    await page.goBack();
    await expect(preferences.getByRole('button', { name: 'App language English' })).toBeVisible();
    await tab('Review').click();
    await expect(tab('Review')).toHaveAttribute('aria-current', 'page');
    if (signedIn) {
      await expect(page.getByRole('navigation', { name: 'Review categories' }).locator('.language-card')).toHaveText(['Vocabulary', 'Expression']);
      await page.getByRole('navigation', { name: 'Review categories' }).getByRole('button', { name: 'Expression', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Nothing saved yet' })).toBeVisible();
      await page.getByRole('button', { name: 'Browse library' }).click();
    } else {
      await expect(page.getByRole('navigation', { name: 'Review categories' })).toHaveCount(0);
      await expect(page.getByRole('heading', { name: 'Sign in required', exact: true })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Continue with KakaoTalk →', exact: true })).toHaveAttribute('href', '/api/auth/kakao/login');
      await tab('Library').click();
    }
    await expect(tab('Library')).toHaveAttribute('aria-current', 'page');
    await expect(page.locator(signedIn ? '.dashboard-view' : '.welcome')).toBeVisible();
    await expect(page.getByRole('banner')).toBeVisible();
  });
}

test('open an expression from a filtered Review row without trailing controls', async ({ page }) => {
  await fixture(page, true);
  await page.setViewportSize({ width: 390, height: 742 });
  const items = [
    { id: 'fixture', language: 'ja', expression: '歯磨き粉を絞り出す', meaning: '치약을 짜내다' },
    { id: 'fixture', language: 'en', expression: 'Look it up.', meaning: '찾아봐.' },
  ];
  await page.route('**/api/review', route => route.fulfill({ json: { items } }));
  await page.goto('/');
  await page.getByRole('navigation', { name: 'Study categories' }).getByRole('button', { name: 'Expression', exact: true }).click();
  await page.getByRole('navigation', { name: 'Expression lists by language' }).getByRole('button', { name: 'Japanese', exact: true }).click();
  await page.locator('.lesson-card').click();
  await expect(page.locator('.reader-content h1')).toBeVisible();
  await expect(page.getByRole('button', { name: /Saved? for review/ })).toHaveCount(0);
  const reviewTab = page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Review' });
  await reviewTab.click();
  await page.getByRole('navigation', { name: 'Review categories' }).getByRole('button', { name: 'Expression', exact: true }).click();
  const filters = page.getByRole('group', { name: 'Filter by language' });
  await expect(filters.getByRole('button')).toHaveText(['English', 'Japanese', 'Chinese']);
  await filters.getByRole('button', { name: 'Chinese' }).click();
  await expect(page.getByRole('heading', { name: 'No Chinese expressions yet' })).toBeVisible();
  await expect(page.getByText('Reach the end of any Chinese lesson to add it here automatically.')).toBeVisible();
  await page.getByRole('button', { name: 'Browse Chinese lessons' }).click();
  await expect(page.getByRole('heading', { name: 'Chinese expressions' })).toBeVisible();
  await page.goBack();
  await expect(filters.getByRole('button', { name: 'Chinese' })).toHaveAttribute('aria-pressed', 'true');
  await filters.getByRole('button', { name: 'Chinese' }).click();
  await expect(page.locator('.review-open')).toHaveCount(2);
  await expect(page.getByText('Saved expressions', { exact: true })).toHaveCount(0);
  await expect(page.getByText('2 saved', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Japanese', exact: true }).click();
  await expect(page.getByText('Look it up.')).toHaveCount(0);
  await page.getByRole('button', { name: '歯磨き粉を絞り出す 치약을 짜내다', exact: true }).click();
  await expect(page.getByRole('heading', { name: '歯磨き粉を絞り出す', level: 1 })).toBeVisible();
  await expect(reviewTab).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('button', { name: /Saved? for review/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '← Back to Review' })).toHaveCount(0);
  await page.goBack();
  await expect(page.getByRole('button', { name: 'Japanese', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const row = page.locator('.review-row');
  await expect(row.getByRole('button')).toHaveCount(1);
  await expect(row).not.toContainText('›');
  await expect(row).not.toContainText('Remove');
});
