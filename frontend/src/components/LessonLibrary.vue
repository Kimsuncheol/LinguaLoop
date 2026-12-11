<script setup lang="ts">
import { t } from "../services/appLanguage";
import { computed, onUnmounted, reactive, ref, watch } from "vue";
import {
  lessons,
  lesson,
  type Lesson,
  type Language,
  languageName,
  lessonDate,
  newestLessonFirst,
} from "../services/lessons";
import { useLibraryNavigation, type LibraryView, type PanelView } from "../services/navigation";
import { loadReview, updateReview, reviewKey, type SavedExpression } from "../services/review";
import AppearanceView from "./AppearanceView.vue";
import SettingsView from "./SettingsView.vue";
import ReviewView from "./ReviewView.vue";
import AppLanguage from "./AppLanguage.vue";
import ExitConfirmation from "./ExitConfirmation.vue";
import LoadingSkeleton from "./LoadingSkeleton.vue";
import LessonReader from "./LessonReader.vue";
import BackToTop from "./BackToTop.vue";
const language = ref<Language>("en");
const cache = reactive<
  Record<Language, { items: Lesson[]; next: number | null; loaded: boolean }>
>({
  en: { items: [], next: 0, loaded: false },
  ja: { items: [], next: 0, loaded: false },
  zh: { items: [], next: 0, loaded: false },
});
const state = computed(() => cache[language.value]);
const loading = ref(false),
  error = ref(""),
  selected = ref<Lesson | null>(null),
  detailLoading = ref(false),
  detailError = ref("");
let listController: AbortController | undefined,
  detailController: AbortController | undefined;
async function load() {
  if (loading.value || state.value.next === null) return;
  listController = new AbortController();
  const controller = listController;
  const target = state.value,
    requestedLanguage = language.value;
  loading.value = true;
  error.value = "";
  try {
    const result = await lessons(
      target.next!,
      requestedLanguage,
      controller.signal,
    );
    if (controller.signal.aborted) return;
    target.items.push(
      ...result.items.filter(
        (item) => !target.items.some((old) => old.id === item.id),
      ),
    );
    target.items.sort(newestLessonFirst);
    target.next = result.nextOffset;
    target.loaded = true;
  } catch (cause) {
    if (!controller.signal.aborted) error.value = (cause as Error).message;
  } finally {
    if (listController === controller) loading.value = false;
  }
}
const savedItems = ref<SavedExpression[]>([]);
const reviewFilter = ref<Language | "all">("all");
const reviewLoading = ref(false);
const reviewLoaded = ref(false);
const reviewError = ref("");
const reviewUpdateError = ref("");
const reviewPending = ref(false);
let reviewRequest: Promise<void> | undefined;

function refreshReview() {
  if (reviewRequest) return reviewRequest;
  if (reviewPending.value) return;
  reviewLoading.value = true;
  reviewError.value = "";
  reviewRequest = loadReview()
    .then(items => {
      savedItems.value = items;
      reviewLoaded.value = true;
    })
    .catch((cause: Error) => { reviewError.value = cause.message; })
    .finally(() => {
      reviewLoading.value = false;
      reviewRequest = undefined;
    });
  return reviewRequest;
}

function isSaved(item: SavedExpression) {
  return savedItems.value.some(saved => reviewKey(saved) === reviewKey(item));
}

async function changeSaved(item: SavedExpression, saved: boolean) {
  if (reviewPending.value) return;
  reviewPending.value = true;
  reviewUpdateError.value = "";
  try {
    await reviewRequest;
    await updateReview(item, saved);
    const others = savedItems.value.filter(old => reviewKey(old) !== reviewKey(item));
    savedItems.value = saved ? [item, ...others] : others;
  } catch (cause) {
    reviewUpdateError.value = (cause as Error).message;
  } finally {
    reviewPending.value = false;
  }
}

const detailCache = new Map<string, Lesson>();
const {
  entry,
  view,
  navigate,
  back,
  home,
  exitRequested,
  exitReady,
  exitHint,
  stay,
  leave,
} = useLibraryNavigation(restoreView);
const fromReview = computed(() => view.value.kind === "lesson" && entry.value.parent === "review");
const backLabel = computed(() =>
  fromReview.value ? "← Back to Review" :
  entry.value.parent === "lesson" ? "← Previous lesson" : "← Back to library",
);
async function restoreView(target: LibraryView) {
  listController?.abort();
  detailController?.abort();
  loading.value = false;
  detailLoading.value = false;
  error.value = "";
  detailError.value = "";
  reviewUpdateError.value = "";
  selected.value = null;
  language.value = target.language;
  if (target.kind === "expressions") {
    if (!state.value.loaded) await load();
    return;
  }
  if (target.kind === "review") {
    const request = refreshReview();
    if (!reviewLoaded.value) await request;
    return;
  }
  if (target.kind !== "lesson") return;
  if (!reviewLoaded.value) void refreshReview();
  const controller = new AbortController();
  detailController = controller;
  detailLoading.value = true;
  const id = target.ids[0]!;
  const key = `${target.language}:${id}`;
  try {
    const result = detailCache.get(key) ?? await lesson(target.language, id, controller.signal);
    if (!controller.signal.aborted) {
      detailCache.set(key, result);
      selected.value = result;
    }
  } catch (cause) {
    if (!controller.signal.aborted) detailError.value = (cause as Error).message;
  } finally {
    if (detailController === controller) detailLoading.value = false;
  }
}
function openExpressions(value: Language) {
  navigate({ kind: "expressions", language: value });
}
function open(item: Pick<Lesson, "id" | "language">) {
  navigate({ kind: "lesson", language: item.language, ids: [item.id] });
}
function retry() {
  void restoreView(view.value);
}
const loadMoreTarget = ref<HTMLElement | null>(null);
let loadMoreObserver: IntersectionObserver | undefined;
watch(
  [loadMoreTarget, loading, error, () => state.value.next, () => view.value.kind, language],
  () => {
    loadMoreObserver?.disconnect();
    loadMoreObserver = undefined;
    if (
      !loadMoreTarget.value || loading.value || error.value ||
      view.value.kind !== "expressions" || state.value.next === null ||
      !state.value.loaded || !state.value.items.length ||
      typeof IntersectionObserver === "undefined"
    ) return;
    const observer = new IntersectionObserver((entries) => {
      if (loadMoreObserver === observer && entries.some((entry) => entry.isIntersecting) && !error.value && view.value.kind === "expressions")
        void load();
    }, { rootMargin: "0px 0px 240px 0px" });
    loadMoreObserver = observer;
    loadMoreObserver.observe(loadMoreTarget.value);
  },
  { flush: "post" },
);
function openPanel(kind: PanelView) { navigate({ kind, language: language.value }); }
defineExpose({ home, openPanel, view, fromReview });
onUnmounted(() => {
  loadMoreObserver?.disconnect();
  listController?.abort();
  detailController?.abort();
});
</script>
<template>
  <AppLanguage v-if="view.kind === 'app-language'" @back="back" />
  <AppearanceView v-if="view.kind === 'appearance'" @back="back" />
  <SettingsView v-if="view.kind === 'settings'" @open="openPanel" />
  <ReviewView
    v-if="view.kind === 'review'"
    v-model:filter="reviewFilter"
    :items="savedItems"
    :loading="reviewLoading"
    :error="reviewError || reviewUpdateError"
    :pending="reviewPending"
    @library="home"
    @retry="() => { reviewUpdateError = ''; refreshReview(); }"
    @open="open"
    @remove="item => changeSaved(item, false)"
  />
  <BackToTop v-if="view.kind === 'expressions'" />
  <ExitConfirmation
    :open="exitRequested"
    :ready="exitReady"
    @stay="stay"
    @leave="leave"
  />
  <p v-if="exitHint" class="hint" role="status">{{ t("Press Back once more to leave the app.") }}</p>
  <section
    v-if="view.kind === 'dashboard' || view.kind === 'expressions' || view.kind === 'lesson'"
    class="view"
    :class="{ 'expression-list': view.kind === 'expressions', 'loading-more': loading && state.items.length > 0 }"
    :aria-label="t('Lesson library')"
  >
    <template v-if="view.kind === 'dashboard'">
      <h1 tabindex="-1">{{ t("Lesson library") }}</h1>
      <p class="muted">{{ t("Choose a language to explore its expressions.") }}</p>
      <nav class="language-grid" :aria-label="t('Expression lists by language')">
        <button
          v-for="value in ['en', 'ja', 'zh'] as const"
          :key="value"
          class="language-card"
          :aria-label="languageName(value)"
          @click="openExpressions(value)"
        >
          <span class="language-icon" :lang="value" aria-hidden="true">{{ { en: 'Aa', ja: 'あ', zh: '文' }[value] }}</span>
          <span class="language-card-name">{{ languageName(value) }}</span>
        </button>
      </nav>
    </template>
    <div v-if="view.kind === 'lesson'" class="reader-workspace" :class="{ 'review-reader': fromReview }">
      <aside v-if="!fromReview" class="lesson-sidebar" :aria-label="t('Lessons on this page')">
        <div class="lesson-sidebar-scroll">
          <p class="eyebrow">{{ t('{language} lessons', { language: languageName(language) }) }}</p>
          <button
            v-for="item in state.items"
            :key="item.id"
            class="sidebar-lesson"
            :aria-current="selected?.id === item.id ? 'true' : undefined"
            @click="open(item)"
          >
            <strong :lang="language">{{
              item.expression || item.title || t("Lesson")
            }}</strong><span>{{ lessonDate(item.date) }}</span>
          </button>
        </div>
      </aside>
      <div>
        <button v-if="fromReview" type="button" class="review-pill review-back" @click="back">{{ t(backLabel) }}</button>
        <div
          v-if="detailLoading"
          class="detail-skeleton"
          role="status"
          :aria-label="t('Loading lesson detail')"
        >
          <span class="sr-only">{{ t("Loading lesson detail") }}</span>
          <div class="skeleton skeleton-heading" aria-hidden="true"></div>
          <div class="skeleton skeleton-subtitle" aria-hidden="true"></div>
          <div class="lesson-section lesson-section-skeleton" aria-hidden="true">
            <div class="skeleton skeleton-subtitle"></div>
            <div v-for="line in 4" :key="line" class="skeleton"></div>
          </div>
        </div>
        <div v-else-if="detailError" class="error" role="alert">
          <button v-if="!fromReview" class="text-button" @click="back">{{ t(backLabel) }}</button>
          <p>{{ t(detailError) }}</p>
          <button class="secondary" @click="retry">{{ t("Try again") }}</button>
        </div>
        <LessonReader
          v-else-if="selected"
          :lesson="selected"
          :from-review="fromReview"
        >
          <template #review-action>
            <button v-if="reviewLoaded" type="button" class="review-pill"
              :disabled="reviewPending || reviewLoading"
              :aria-pressed="isSaved(selected)"
              @click="changeSaved(selected, !isSaved(selected))"
            >{{ t(isSaved(selected) ? 'Saved for review' : 'Save for review') }}</button>
            <span v-else-if="reviewLoading" class="muted" role="status">{{ t('Loading your review list') }}</span>
            <button v-else type="button" class="review-pill" @click="refreshReview">{{ t('Retry loading review') }}</button>
            <span v-if="reviewUpdateError || reviewError" class="muted" role="alert">{{ t(reviewUpdateError || reviewError) }}</span>
          </template>
        </LessonReader>
      </div>
    </div>
    <template v-else-if="view.kind === 'expressions'">
      <div class="section-heading">
        <h1 tabindex="-1">{{ t('{language} expressions', { language: languageName(language) }) }}</h1>
      </div>
      <LoadingSkeleton
        :show-heading="false"
        v-if="loading && !state.items.length"
        :label="t('Loading {language} lessons', { language: languageName(language) })"
      />
      <div v-if="state.items.length" class="lesson-grid">
        <button
          v-for="item in state.items"
          :key="item.id"
          class="lesson-card"
          @click="open(item)"
        >
          <span class="eyebrow"
            >{{ lessonDate(item.date) }}</span
          >
          <h2 :lang="language">
            {{ item.expression || item.title || t("Lesson text unavailable") }}
          </h2>
          <p v-if="item.reading" class="reading" :lang="language">
            {{ item.reading }}
          </p>
          <p lang="ko">
            {{ item.meaning || t("Open the lesson to view available context.") }}
          </p>
        </button>
      </div>
      <LoadingSkeleton
        :show-heading="false"
        v-if="loading && state.items.length"
        :label="t('Loading more lessons')"
      />
      <div v-if="error" role="alert" class="error">
        <p>{{ t(error) }}</p>
        <button class="secondary" @click="load">{{ t("Try again") }}</button>
      </div>
      <div
        v-else-if="state.loaded && !state.items.length && !loading"
        class="empty"
      >
        <h2>{{ t("Your first expression is on its way.") }}</h2>
        <p>{{ t('No {language} lessons are available yet.', { language: languageName(language) }) }}</p>
        <button
          class="secondary"
          @click="
            state.next = 0;
            load();
          "
        >{{ t("Refresh lessons") }}</button>
      </div>
      <button
        v-if="!loading && !error && state.next !== null && state.items.length"
        ref="loadMoreTarget"
        class="secondary load-more"
        @click="load"
      >{{ t("Load more lessons") }}</button>
    </template>
  </section>
</template>
