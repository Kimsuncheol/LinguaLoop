<script setup lang="ts">
import { t } from "./services/appLanguage";
import { appearance, setAppearance } from "./services/appearance";
import { computed, nextTick, onMounted, onUnmounted, ref } from "vue";
import { currentSession, logout, type User } from "./services/api";
import { shareOrCopy } from "./services/share";
import {
  peekSavedLibraryView,
  type PanelView,
} from "./services/navigation";
import AppearanceView from "./components/AppearanceView.vue";
import SettingsView from "./components/SettingsView.vue";
import ReviewView from "./components/ReviewView.vue";
import AppLanguage from "./components/AppLanguage.vue";
import LessonLibrary from "./components/LessonLibrary.vue";
import LoadingSkeleton from "./components/LoadingSkeleton.vue";
import ReleaseSnackbar from "./components/ReleaseSnackbar.vue";
const library = ref<InstanceType<typeof LessonLibrary> | null>(null);
function goHome() {
  if (guestPanel.value) { window.history.go(-guestDepth()); return; }
  if (library.value) library.value.home();
  else window.scrollTo({ top: 0, behavior: "instant" });
}
const bento = ref<HTMLDetailsElement | null>(null);
const websiteUrl = new URL("/", window.location.origin).href;
const websiteShare = ref<"copied" | "manual" | null>(null);
const websiteShareField = ref<HTMLInputElement | null>(null);
async function shareWebsite() {
  websiteShare.value = null;
  const result = await shareOrCopy({ title: "LinguaLoop", url: websiteUrl }, websiteUrl);
  if (result === "shared" || result === "cancelled") return;
  websiteShare.value = result;
  if (result === "manual") {
    await nextTick();
    websiteShareField.value?.focus();
    websiteShareField.value?.select();
  }
}
function readGuestPanel(): PanelView | null {
  const value = window.history.state?.lingualoopGuestSettings;
  switch (value) {
    case true: return 'app-language'; // Restore entries written by earlier releases.
    case 'settings':
    case 'appearance':
    case 'app-language':
    case 'review':
    case 'review-vocabulary':
    case 'review-expression':
      return value;
    default: return null;
  }
}
const guestPanel = ref(readGuestPanel());
function guestDepth() { return window.history.state?.lingualoopGuestDepth || 1; }
let guestScroll = 0;
function syncGuestPanel() {
  const previous = guestPanel.value;
  guestPanel.value = readGuestPanel();
  if (previous === guestPanel.value) return;
  void nextTick(() => {
    if (guestPanel.value) {
      window.scrollTo({ top: 0, behavior: 'instant' });
      document.querySelector<HTMLElement>('.view h1')?.focus({ preventScroll: true });
    } else if (previous) window.scrollTo({ top: guestScroll, behavior: 'instant' });
  });
}
function openPanel(panel: PanelView) {
  if (bento.value) bento.value.open = false;
  if (library.value) library.value.openPanel(panel);
  else if (guestPanel.value !== panel) {
    if (!guestPanel.value) guestScroll = window.scrollY;
    window.history.pushState({
      ...window.history.state,
      lingualoopGuestSettings: panel,
      lingualoopGuestDepth: guestPanel.value ? guestDepth() + 1 : 1,
    }, '');
    syncGuestPanel();
  }
}
const initialLibraryView = computed(() => peekSavedLibraryView());
const currentView = computed(() => guestPanel.value ?? library.value?.view.kind);
const isReviewKind = (value: string | undefined) =>
  value === 'review' || value === 'review-vocabulary' || value === 'review-expression';
const activeTab = computed(() => {
  const current = currentView.value;
  if (isReviewKind(current) || library.value?.fromReview) return 'Review';
  if (current === 'settings' || current === 'appearance' || current === 'app-language') return 'Settings';
  return 'Library';
});
const appearanceLabel = (value: string) => t(value === 'system' ? 'System' : value === 'light' ? 'Light' : 'Dark');
onMounted(() => window.addEventListener('popstate', syncGuestPanel));
onUnmounted(() => window.removeEventListener('popstate', syncGuestPanel));
const nextAppearance = computed(() =>
  appearance.value === "system" ? "light" : appearance.value === "light" ? "dark" : "system",
);
function closeBento(event: Event) {
  if (bento.value && !bento.value.contains(event.target as Node)) {
    bento.value.open = false;
  }
}
function dismissBento() {
  if (!bento.value?.open) return;
  bento.value.open = false;
  bento.value.querySelector("summary")?.focus();
}
onMounted(() => document.addEventListener("click", closeBento));
onUnmounted(() => document.removeEventListener("click", closeBento));
const user = ref<User | null>(null),
  googleSignIn = ref(false),
  loading = ref(true),
  signingOut = ref(false),
  error = ref("");
async function session() {
  loading.value = true;
  error.value = "";
  try {
    const account = await currentSession();
    user.value = account.user;
    googleSignIn.value = account.googleSignIn;
  } catch (cause) {
    error.value = (cause as Error).message;
  } finally {
    loading.value = false;
  }
}
onMounted(session);
async function signOut() {
  signingOut.value = true;
  error.value = "";
  try {
    await logout();
    user.value = null;
  } catch (cause) {
    error.value = (cause as Error).message;
  } finally {
    signingOut.value = false;
  }
}
</script>
<template>
  <div class="app-shell">
    <header v-if="activeTab !== 'Settings'" class="app-header">
      <div class="app-container app-header-content">
        <a class="brand" href="/" :aria-label="t('LinguaLoop home')" @click.exact.prevent="goHome">
          <img class="brand-icon" src="/lingualoop-logo.png" alt="" width="32" height="32" />
          <span>LinguaLoop</span>
        </a>
        <details ref="bento" class="bento" @keydown.esc.stop.prevent="dismissBento">
          <summary class="bento-toggle" :aria-label="t('Open settings and account')">
            <span class="bento-dots" aria-hidden="true">
              <span v-for="dot in 9" :key="dot"></span>
            </span>
          </summary>
          <div class="bento-panel">
            <button
              class="menu-tile"
              :aria-label="t('Appearance: {current}. Switch to {next}', { current: appearanceLabel(appearance), next: appearanceLabel(nextAppearance) })"
              :title="t('Switch to {mode} appearance', { mode: appearanceLabel(nextAppearance) })"
              @click="setAppearance(nextAppearance)"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <g v-if="appearance === 'system'">
                  <rect x="3" y="4" width="18" height="13" rx="1" />
                  <path d="M8 21h8M12 17v4" />
                </g>
                <g v-else-if="appearance === 'light'">
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
                </g>
                <path v-else d="M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z" />
              </svg>
              <span class="menu-tile-label appearance-mode" aria-live="polite">{{ appearanceLabel(appearance) }}</span>
            </button>
            <button class="menu-tile" :disabled="loading" @click="openPanel('app-language')">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c5 5 5 13 0 18-5-5-5-13 0-18Z" />
              </svg>
              <span class="menu-tile-label">{{ t('App language') }}</span>
            </button>
            <button class="menu-tile" type="button" :disabled="loading" @click="openPanel('settings')">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">
                <path d="M4 6h16M4 12h16M4 18h16" />
              </svg>
              <span class="menu-tile-label">{{ t('Settings') }}</span>
            </button>
            <div v-if="loading" class="menu-tile menu-tile-loading" role="status" :aria-label="t('Loading account')">
              <span class="skeleton menu-icon-skeleton" aria-hidden="true"></span>
              <span class="skeleton menu-label-skeleton" aria-hidden="true"></span>
            </div>
            <button v-else-if="user" class="menu-tile" :title="t('Signed in as {name}', { name: user.name })" :disabled="signingOut" @click="signOut">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M9 4H4v16h5M13 8l4 4-4 4M8 12h13" />
              </svg>
              <span class="menu-tile-label">{{ t(signingOut ? "Signing out…" : "Sign out") }}</span>
            </button>
            <button v-else-if="error" class="menu-tile" @click="session">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M20 7v5h-5M4 17v-5h5M6 7a7 7 0 0 1 12-1l2 3M4 15l2 3a7 7 0 0 0 12-1" />
              </svg>
              <span class="menu-tile-label">{{ t("Retry account") }}</span>
            </button>
            <a v-else class="menu-tile" href="/api/auth/kakao/login" :aria-label="t('Sign in with KakaoTalk')">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M15 4h5v16h-5M9 8l4 4-4 4M3 12h10" />
              </svg>
              <span class="menu-tile-label">{{ t("Sign in") }}</span>
            </a>
            <button class="menu-tile" type="button" @click="shareWebsite">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 15V3m-4 4 4-4 4 4M7 11H5v10h14V11h-2" />
              </svg>
              <span class="menu-tile-label">{{ t("Share website") }}</span>
            </button>
            <p v-if="websiteShare === 'copied'" class="website-share-feedback" role="status">{{ t("Website link copied") }}</p>
            <label v-if="websiteShare === 'manual'" class="website-share-feedback">
              {{ t("Copy website link") }}
              <input ref="websiteShareField" type="url" :value="websiteUrl" readonly />
            </label>
          </div>
        </details>
      </div>
    </header>
    <main class="app-container app-content" :class="{ 'settings-content': activeTab === 'Settings' }">
      <ReleaseSnackbar />
      <AppLanguage v-if="guestPanel === 'app-language'" />
      <AppearanceView v-else-if="guestPanel === 'appearance'" />
      <SettingsView v-else-if="guestPanel === 'settings'" @open="openPanel" />
      <ReviewView
        v-else-if="guestPanel === 'review' || guestPanel === 'review-vocabulary' || guestPanel === 'review-expression'"
        :mode="guestPanel === 'review-vocabulary' ? 'vocabulary' : guestPanel === 'review-expression' ? 'expression' : 'hub'"
        signed-out
        @select="(kind) => openPanel(kind === 'vocabulary' ? 'review-vocabulary' : 'review-expression')"
        @library="goHome"
      />
      <LoadingSkeleton v-else-if="loading" library :saved-view="initialLibraryView" :label="t('Loading your session')" />
      <div v-else-if="error" role="alert" class="error">
        <p>{{ t(error) }}</p>
        <button class="secondary" @click="session">{{ t("Try again") }}</button>
      </div>
      <LessonLibrary v-else-if="user" ref="library" />
      <section v-else class="welcome view">
        <p class="eyebrow">{{ t("MAKE A LITTLE ROOM FOR LANGUAGES") }}</p>
        <h1>{{ t("Keep your language") }}<br />{{ t("learning in motion.") }}</h1>
        <p class="intro">{{ t("English, Japanese, and Chinese expressions, Korean meanings, and examples that make them stick.") }}</p>
        <div class="sign-in-options">
          <a class="kakao" href="/api/auth/kakao/login">{{ t("Continue with KakaoTalk →") }}</a>
          <a v-if="googleSignIn" class="google-sign-in" href="/api/auth/google/login">
            <img src="/google-sign-in-icon.png" alt="" width="20" height="20" />
            {{ t("Continue with Google") }}
          </a>
        </div>
        <p class="muted">{{ t("A little language, every day.") }}</p>
        <div class="welcome-preview" aria-hidden="true">
          <span class="eyebrow">{{ t("READ · RECALL · REPEAT") }}</span>
          <h2>{{ t("Your next expression") }}<br />{{ t("is waiting.") }}</h2>
          <span>{{ t("Learn it in context. Make it your own.") }}</span>
        </div>
      </section>
    </main>
    <nav class="bottom-nav" :aria-label="t('Main navigation')">
      <div class="bottom-nav-items">
        <button type="button" :aria-current="activeTab === 'Library' ? 'page' : undefined" @click="goHome">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1Zm0 0v14" /></svg>
          {{ t('Library') }}
        </button>
        <button type="button" :aria-current="activeTab === 'Review' ? 'page' : undefined" :disabled="loading" @click="openPanel('review')">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11a9 9 0 1 1 2 7M3 6v5h5m4-4v5l3 2" /></svg>
          {{ t('Review') }}
        </button>
        <button type="button" :aria-current="activeTab === 'Settings' ? 'page' : undefined" :disabled="loading" @click="openPanel('settings')">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /><circle cx="8" cy="6" r="2" /><circle cx="15" cy="12" r="2" /><circle cx="10" cy="18" r="2" /></svg>
          {{ t('Settings') }}
        </button>
      </div>
    </nav>
  </div>
</template>
