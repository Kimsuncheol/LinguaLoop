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
import {
  vocabularyCourseName,
  vocabularyCoursesByLanguage,
  vocabularyLanguages,
  type VocabularyCourseId,
  type VocabularyLanguage,
} from "../services/vocabularyCourses";
import { loadReview, reviewKey, type SavedExpression } from "../services/review";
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
let reviewRequest: Promise<void> | undefined;

function refreshReview() {
  if (reviewRequest) return reviewRequest;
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

const detailCache = new Map<string, Lesson>();
const {
  entry,
  view,
  navigate,
  home,
  exitRequested,
  exitReady,
  exitHint,
  stay,
  leave,
} = useLibraryNavigation(restoreView);
const fromReview = computed(
  () =>
    view.value.kind === "lesson" &&
    (entry.value.parent === "review" || entry.value.parent === "review-expression"),
);
async function restoreView(target: LibraryView) {
  listController?.abort();
  detailController?.abort();
  loading.value = false;
  detailLoading.value = false;
  error.value = "";
  detailError.value = "";
  selected.value = null;
  language.value = target.language;
  if (target.kind === "expressions") {
    if (!state.value.loaded) await load();
    return;
  }
  if (target.kind === "review" || target.kind === "review-expression") {
    const request = refreshReview();
    if (!reviewLoaded.value && target.kind === "review-expression") await request;
    return;
  }
  if (target.kind !== "lesson") return;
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
function openVocabularyLanguages() {
  navigate({ kind: "vocabulary-languages", language: language.value });
}
function openExpressionLanguages() {
  navigate({ kind: "expression-languages", language: language.value });
}
function openVocabulary(value: VocabularyLanguage) {
  navigate({ kind: "vocabulary", language: value });
}
function browseVocabularyFromReview(value: VocabularyLanguage | "all") {
  if (value === "all") openVocabularyLanguages();
  else openVocabulary(value);
}
function openVocabularyCourse(
  value: VocabularyLanguage,
  course: VocabularyCourseId,
) {
  navigate({ kind: "vocabulary-course", language: value, course });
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
  <AppLanguage v-if="view.kind === 'app-language'" />
  <AppearanceView v-if="view.kind === 'appearance'" />
  <SettingsView v-if="view.kind === 'settings'" @open="openPanel" />
  <ReviewView
    v-if="view.kind === 'review' || view.kind === 'review-vocabulary' || view.kind === 'review-expression'"
    v-model:filter="reviewFilter"
    :mode="view.kind === 'review-vocabulary' ? 'vocabulary' : view.kind === 'review-expression' ? 'expression' : 'hub'"
    :items="savedItems"
    :loading="reviewLoading"
    :error="reviewError"
    @select="(kind) => openPanel(kind === 'vocabulary' ? 'review-vocabulary' : 'review-expression')"
    @library="home"
    @browse="openExpressions"
    @browse-vocabulary="browseVocabularyFromReview"
    @retry="refreshReview"
    @open="open"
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
    v-if="
      view.kind === 'dashboard' ||
      view.kind === 'vocabulary-languages' ||
      view.kind === 'expression-languages' ||
      view.kind === 'vocabulary' ||
      view.kind === 'vocabulary-course' ||
      view.kind === 'expressions' ||
      view.kind === 'lesson'
    "
    class="view"
    :class="{
      'dashboard-view':
        view.kind === 'dashboard' ||
        view.kind === 'vocabulary-languages' ||
        view.kind === 'expression-languages',
      'vocabulary-view': view.kind === 'vocabulary',
      'vocabulary-course-view': view.kind === 'vocabulary-course',
      'expression-list': view.kind === 'expressions',
      'loading-more': loading && state.items.length > 0,
    }"
    :aria-label="t('Lesson library')"
  >
    <template v-if="view.kind === 'dashboard'">
      <h1 tabindex="-1">{{ t("Lesson library") }}</h1>
      <p class="muted">{{ t("Choose a category to start learning.") }}</p>
      <nav class="language-grid" :aria-label="t('Study categories')">
        <button
          type="button"
          class="language-card"
          :aria-label="t('Vocabulary')"
          @click="openVocabularyLanguages"
        >
          <span class="language-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 0-3 3V4Z" />
              <path d="M5 18h14M9 8h6M9 12h4" />
            </svg>
          </span>
          <span class="language-card-name">{{ t("Vocabulary") }}</span>
        </button>
        <button
          type="button"
          class="language-card"
          :aria-label="t('Expression')"
          @click="openExpressionLanguages"
        >
          <span class="language-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              <path d="M8 9h8M8 13h5" />
            </svg>
          </span>
          <span class="language-card-name">{{ t("Expression") }}</span>
        </button>
      </nav>
    </template>
    <template v-else-if="view.kind === 'vocabulary-languages'">
      <h1 tabindex="-1">{{ t("Vocabulary") }}</h1>
      <p class="muted">{{ t("Choose a language to browse exam vocabulary.") }}</p>
      <nav class="language-grid" :aria-label="t('Vocabulary lists by language')">
        <button
          v-for="value in vocabularyLanguages"
          :key="`vocab-${value}`"
          type="button"
          class="language-card"
          :aria-label="languageName(value)"
          @click="openVocabulary(value)"
        >
          <span class="language-icon" :lang="value" aria-hidden="true">{{ { en: 'Aa', ja: 'あ' }[value] }}</span>
          <span class="language-card-name">{{ languageName(value) }}</span>
        </button>
      </nav>
    </template>
    <template v-else-if="view.kind === 'expression-languages'">
      <h1 tabindex="-1">{{ t("Expression") }}</h1>
      <p class="muted">{{ t("Choose a language to explore its expressions.") }}</p>
      <nav class="language-grid" :aria-label="t('Expression lists by language')">
        <button
          v-for="value in ['en', 'ja', 'zh'] as const"
          :key="`expr-${value}`"
          type="button"
          class="language-card"
          :aria-label="languageName(value)"
          @click="openExpressions(value)"
        >
          <span class="language-icon" :lang="value" aria-hidden="true">{{ { en: 'Aa', ja: 'あ', zh: '文' }[value] }}</span>
          <span class="language-card-name">{{ languageName(value) }}</span>
        </button>
      </nav>
    </template>
    <template v-else-if="view.kind === 'vocabulary'">
      <h1 tabindex="-1">{{ t('{language} vocabulary', { language: languageName(view.language) }) }}</h1>
      <p class="muted">{{ t("Choose a test to browse its vocabulary.") }}</p>
      <nav
        class="language-grid"
        :aria-label="t('{language} vocabulary categories', { language: languageName(view.language) })"
      >
        <button
          v-for="course in vocabularyCoursesByLanguage[view.language]"
          :key="course.id"
          type="button"
          class="language-card"
          :aria-label="t(course.label)"
          @click="openVocabularyCourse(view.language, course.id)"
        >
          <span class="language-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 0-3 3V4Z" />
              <path d="M5 18h14M9 8h6M9 12h4" />
            </svg>
          </span>
          <span class="language-card-name">{{ t(course.label) }}</span>
        </button>
      </nav>
    </template>
    <template v-else-if="view.kind === 'vocabulary-course'">
      <p class="eyebrow vocabulary-eyebrow">{{ t('{language} vocabulary', { language: languageName(view.language) }) }}</p>
      <h1 tabindex="-1">{{ vocabularyCourseName(view.course) }}</h1>
      <div class="empty vocabulary-empty">
        <h2>{{ t("No vocabulary data yet") }}</h2>
        <p class="muted">{{ t("{course} vocabulary isn’t available yet. Check back soon.", { course: vocabularyCourseName(view.course) }) }}</p>
      </div>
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
          <p>{{ t(detailError) }}</p>
          <button class="secondary" @click="retry">{{ t("Try again") }}</button>
        </div>
        <LessonReader
          v-else-if="selected"
          :key="reviewKey(selected)"
          :lesson="selected"
          :from-review="fromReview"
        />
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
