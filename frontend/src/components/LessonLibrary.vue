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
import {
  useLibraryNavigation,
  type LibraryView,
  type PanelView,
} from "../services/navigation";
import {
  courseForTrack,
  findVocabularyCourse,
  formatIpa,
  formatVocabLevel,
  vocabularyCourseName,
  vocabularyCoursesByLanguage,
  vocabularyLanguages,
  type VocabularyCourseId,
  type VocabularyLanguage,
  type VocabularyTrackId,
} from "../services/vocabularyCourses";
import {
  fetchVocabEntry,
  fetchVocabPage,
  loadVocabReview,
  vocabReviewKey,
  type SavedVocabItem,
  type VocabEntry,
} from "../services/vocabCatalog";
import { loadReview, reviewKey, type SavedExpression } from "../services/review";
import AppearanceView from "./AppearanceView.vue";
import SettingsView from "./SettingsView.vue";
import ReviewView from "./ReviewView.vue";
import AppLanguage from "./AppLanguage.vue";
import ExitConfirmation from "./ExitConfirmation.vue";
import LoadingSkeleton from "./LoadingSkeleton.vue";
import LessonReader from "./LessonReader.vue";
import VocabDetailView from "./VocabDetailView.vue";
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

interface CourseFilterState {
  track: VocabularyTrackId;
  level: string | null;
  query: string;
}

const courseFilters = reactive<Record<VocabularyCourseId, CourseFilterState>>({
  "korean-sat": { track: "csat", level: null, query: "" },
  toeic: { track: "toeic", level: null, query: "" },
  toefl: { track: "toefl", level: null, query: "" },
  ielts: { track: "ielts", level: null, query: "" },
  jlpt: { track: "jlpt", level: null, query: "" },
});

interface VocabListSlice {
  items: VocabEntry[];
  next: number | null;
  loaded: boolean;
}

const vocabListCache = reactive<Record<string, VocabListSlice>>({});
const vocabEntryCache = new Map<string, VocabEntry>();
const vocabLoading = ref(false);
const vocabError = ref("");
const selectedVocab = ref<VocabEntry | null>(null);
const vocabDetailLoading = ref(false);
const vocabDetailError = ref("");
const searchInput = ref("");
let vocabListController: AbortController | undefined;
let vocabDetailController: AbortController | undefined;
let searchDebounceTimer: ReturnType<typeof setTimeout> | undefined;

const activeCourseId = computed<VocabularyCourseId | null>(() => {
  if (view.value.kind === "vocabulary-course" || view.value.kind === "vocabulary-entry") {
    return view.value.course;
  }
  return null;
});

const activeCourseDef = computed(() => {
  if (
    (view.value.kind === "vocabulary-course" || view.value.kind === "vocabulary-entry") &&
    activeCourseId.value
  ) {
    return findVocabularyCourse(view.value.language, activeCourseId.value);
  }
  return null;
});

const activeCourseFilter = computed(() =>
  activeCourseId.value ? courseFilters[activeCourseId.value] : null,
);

const activeTrackDef = computed(() => {
  const course = activeCourseDef.value;
  const filter = activeCourseFilter.value;
  if (!course || !filter) return null;
  return (
    course.tracks.find((option) => option.track === filter.track) ??
    course.tracks[0] ??
    null
  );
});

function vocabSliceKey(filter: CourseFilterState): string {
  return `${filter.track}\0${filter.level ?? ""}\0${filter.query.trim()}`;
}

function getOrCreateVocabSlice(filter: CourseFilterState): VocabListSlice {
  const key = vocabSliceKey(filter);
  if (!vocabListCache[key]) {
    vocabListCache[key] = { items: [], next: 0, loaded: false };
  }
  return vocabListCache[key]!;
}

const activeVocabState = computed<VocabListSlice>(() => {
  if (!activeCourseFilter.value) {
    return { items: [], next: null, loaded: false };
  }
  return getOrCreateVocabSlice(activeCourseFilter.value);
});

async function loadVocab() {
  const filter = activeCourseFilter.value;
  if (!filter) return;
  const slice = getOrCreateVocabSlice(filter);
  if (vocabLoading.value || slice.next === null) return;

  vocabListController?.abort();
  const controller = new AbortController();
  vocabListController = controller;
  vocabLoading.value = true;
  vocabError.value = "";
  const requestedTrack = filter.track;
  const requestedLevel = filter.level;
  const requestedQuery = filter.query.trim();

  try {
    const result = await fetchVocabPage({
      track: requestedTrack,
      level: requestedLevel,
      query: requestedQuery,
      offset: slice.next,
      limit: 24,
      signal: controller.signal,
    });
    if (controller.signal.aborted) return;
    for (const item of result.items) {
      vocabEntryCache.set(`${item.track}:${item.id}`, item);
      if (!slice.items.some((existing) => existing.id === item.id)) {
        slice.items.push(item);
      }
    }
    slice.next = result.nextOffset;
    slice.loaded = true;
  } catch (cause) {
    if (!controller.signal.aborted) {
      vocabError.value = (cause as Error).message;
    }
  } finally {
    if (vocabListController === controller) {
      vocabLoading.value = false;
    }
  }
}

function selectVocabTrack(track: VocabularyTrackId) {
  const filter = activeCourseFilter.value;
  if (!filter || filter.track === track) return;
  filter.track = track;
  filter.level = null;
  vocabError.value = "";
  const slice = getOrCreateVocabSlice(filter);
  if (!slice.loaded) void loadVocab();
}

function selectVocabLevel(level: string | null) {
  const filter = activeCourseFilter.value;
  if (!filter) return;
  const nextLevel = filter.level === level ? null : level;
  if (filter.level === nextLevel) return;
  filter.level = nextLevel;
  vocabError.value = "";
  const slice = getOrCreateVocabSlice(filter);
  if (!slice.loaded) void loadVocab();
}

function applySearchQuery(value: string) {
  clearTimeout(searchDebounceTimer);
  const filter = activeCourseFilter.value;
  if (!filter) return;
  const trimmed = value.trim();
  if (filter.query === trimmed) return;
  filter.query = trimmed;
  vocabError.value = "";
  const slice = getOrCreateVocabSlice(filter);
  if (!slice.loaded) void loadVocab();
}

function onSearchInput(event: Event) {
  const value = (event.target as HTMLInputElement).value;
  searchInput.value = value;
  clearTimeout(searchDebounceTimer);
  searchDebounceTimer = setTimeout(() => {
    applySearchQuery(value);
  }, 240);
}

function clearVocabFilters() {
  clearTimeout(searchDebounceTimer);
  const filter = activeCourseFilter.value;
  if (!filter) return;
  searchInput.value = "";
  filter.query = "";
  filter.level = null;
  vocabError.value = "";
  const slice = getOrCreateVocabSlice(filter);
  if (!slice.loaded) void loadVocab();
}

function refreshCurrentVocab() {
  const filter = activeCourseFilter.value;
  if (!filter) return;
  const slice = getOrCreateVocabSlice(filter);
  slice.items = [];
  slice.next = 0;
  slice.loaded = false;
  void loadVocab();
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
    .then((items) => {
      savedItems.value = items;
      reviewLoaded.value = true;
    })
    .catch((cause: Error) => {
      reviewError.value = cause.message;
    })
    .finally(() => {
      reviewLoading.value = false;
      reviewRequest = undefined;
    });
  return reviewRequest;
}

const savedVocabItems = ref<SavedVocabItem[]>([]);
const vocabReviewFilter = ref<VocabularyLanguage | "all">("all");
const vocabReviewLoading = ref(false);
const vocabReviewLoaded = ref(false);
const vocabReviewError = ref("");
let vocabReviewRequest: Promise<void> | undefined;

function refreshVocabReview() {
  if (vocabReviewRequest) return vocabReviewRequest;
  vocabReviewLoading.value = true;
  vocabReviewError.value = "";
  vocabReviewRequest = loadVocabReview()
    .then((items) => {
      savedVocabItems.value = items;
      vocabReviewLoaded.value = true;
    })
    .catch((cause: Error) => {
      vocabReviewError.value = cause.message;
    })
    .finally(() => {
      vocabReviewLoading.value = false;
      vocabReviewRequest = undefined;
    });
  return vocabReviewRequest;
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
    (view.value.kind === "lesson" &&
      (entry.value.parent === "review" ||
        entry.value.parent === "review-expression")) ||
    (view.value.kind === "vocabulary-entry" &&
      entry.value.parent === "review-vocabulary"),
);

async function restoreView(target: LibraryView) {
  listController?.abort();
  detailController?.abort();
  vocabListController?.abort();
  vocabDetailController?.abort();
  clearTimeout(searchDebounceTimer);
  loading.value = false;
  detailLoading.value = false;
  vocabLoading.value = false;
  vocabDetailLoading.value = false;
  error.value = "";
  detailError.value = "";
  vocabError.value = "";
  vocabDetailError.value = "";
  selected.value = null;
  selectedVocab.value = null;
  language.value = target.language;

  if (target.kind === "expressions") {
    if (!state.value.loaded) await load();
    return;
  }
  if (target.kind === "vocabulary-course") {
    const filter = courseFilters[target.course];
    searchInput.value = filter.query;
    const slice = getOrCreateVocabSlice(filter);
    if (!slice.loaded) await loadVocab();
    return;
  }
  if (target.kind === "vocabulary-entry") {
    const controller = new AbortController();
    vocabDetailController = controller;
    vocabDetailLoading.value = true;
    const key = `${target.track}:${target.id}`;
    try {
      const result =
        vocabEntryCache.get(key) ??
        (await fetchVocabEntry(target.track, target.id, controller.signal));
      if (!controller.signal.aborted) {
        vocabEntryCache.set(key, result);
        selectedVocab.value = result;
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        vocabDetailError.value = (cause as Error).message;
      }
    } finally {
      if (vocabDetailController === controller) {
        vocabDetailLoading.value = false;
      }
    }
    return;
  }
  if (target.kind === "review" || target.kind === "review-expression") {
    const request = refreshReview();
    if (!reviewLoaded.value && target.kind === "review-expression") await request;
    return;
  }
  if (target.kind === "review-vocabulary") {
    const request = refreshVocabReview();
    if (!vocabReviewLoaded.value) await request;
    return;
  }
  if (target.kind !== "lesson") return;

  const controller = new AbortController();
  detailController = controller;
  detailLoading.value = true;
  const id = target.ids[0]!;
  const key = `${target.language}:${id}`;
  try {
    const result =
      detailCache.get(key) ??
      (await lesson(target.language, id, controller.signal));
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
function openVocabEntry(item: Pick<VocabEntry, "id" | "track" | "language">) {
  navigate({
    kind: "vocabulary-entry",
    language: item.language,
    course: courseForTrack(item.track),
    track: item.track,
    id: item.id,
  });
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
      !loadMoreTarget.value ||
      loading.value ||
      error.value ||
      view.value.kind !== "expressions" ||
      state.value.next === null ||
      !state.value.loaded ||
      !state.value.items.length ||
      typeof IntersectionObserver === "undefined"
    )
      return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (
          loadMoreObserver === observer &&
          entries.some((item) => item.isIntersecting) &&
          !error.value &&
          view.value.kind === "expressions"
        )
          void load();
      },
      { rootMargin: "0px 0px 240px 0px" },
    );
    loadMoreObserver = observer;
    loadMoreObserver.observe(loadMoreTarget.value);
  },
  { flush: "post" },
);

const loadMoreVocabTarget = ref<HTMLElement | null>(null);
let loadMoreVocabObserver: IntersectionObserver | undefined;
watch(
  [
    loadMoreVocabTarget,
    vocabLoading,
    vocabError,
    () => activeVocabState.value.next,
    () => activeVocabState.value.items.length,
    () => view.value.kind,
  ],
  () => {
    loadMoreVocabObserver?.disconnect();
    loadMoreVocabObserver = undefined;
    if (
      !loadMoreVocabTarget.value ||
      vocabLoading.value ||
      vocabError.value ||
      view.value.kind !== "vocabulary-course" ||
      activeVocabState.value.next === null ||
      !activeVocabState.value.loaded ||
      !activeVocabState.value.items.length ||
      typeof IntersectionObserver === "undefined"
    )
      return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (
          loadMoreVocabObserver === observer &&
          entries.some((item) => item.isIntersecting) &&
          !vocabError.value &&
          view.value.kind === "vocabulary-course"
        )
          void loadVocab();
      },
      { rootMargin: "0px 0px 240px 0px" },
    );
    loadMoreVocabObserver = observer;
    loadMoreVocabObserver.observe(loadMoreVocabTarget.value);
  },
  { flush: "post" },
);

function openPanel(kind: PanelView) {
  navigate({ kind, language: language.value });
}
defineExpose({ home, openPanel, view, fromReview });

onUnmounted(() => {
  loadMoreObserver?.disconnect();
  loadMoreVocabObserver?.disconnect();
  listController?.abort();
  detailController?.abort();
  vocabListController?.abort();
  vocabDetailController?.abort();
  clearTimeout(searchDebounceTimer);
});
</script>
<template>
  <AppLanguage v-if="view.kind === 'app-language'" />
  <AppearanceView v-if="view.kind === 'appearance'" />
  <SettingsView v-if="view.kind === 'settings'" @open="openPanel" />
  <ReviewView
    v-if="
      view.kind === 'review' ||
      view.kind === 'review-vocabulary' ||
      view.kind === 'review-expression'
    "
    v-model:filter="reviewFilter"
    v-model:vocab-filter="vocabReviewFilter"
    :mode="
      view.kind === 'review-vocabulary'
        ? 'vocabulary'
        : view.kind === 'review-expression'
          ? 'expression'
          : 'hub'
    "
    :items="savedItems"
    :loading="reviewLoading"
    :error="reviewError"
    :vocab-items="savedVocabItems"
    :vocab-loading="vocabReviewLoading"
    :vocab-error="vocabReviewError"
    @select="(kind) => openPanel(kind === 'vocabulary' ? 'review-vocabulary' : 'review-expression')"
    @library="home"
    @browse="openExpressions"
    @browse-vocabulary="browseVocabularyFromReview"
    @retry="refreshReview"
    @retry-vocab="refreshVocabReview"
    @open="open"
    @open-vocab="openVocabEntry"
  />
  <BackToTop
    v-if="view.kind === 'expressions' || view.kind === 'vocabulary-course'"
  />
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
      view.kind === 'vocabulary-entry' ||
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
      'expression-list':
        view.kind === 'expressions' || view.kind === 'vocabulary-course',
      'loading-more':
        (view.kind === 'expressions' && loading && state.items.length > 0) ||
        (view.kind === 'vocabulary-course' &&
          vocabLoading &&
          activeVocabState.items.length > 0),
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

    <template v-else-if="view.kind === 'vocabulary-course' && activeCourseDef && activeCourseFilter && activeTrackDef">
      <p class="eyebrow vocabulary-eyebrow">{{ t('{language} vocabulary', { language: languageName(view.language) }) }}</p>
      <h1 tabindex="-1">{{ vocabularyCourseName(view.course) }}</h1>

      <div class="vocab-controls">
        <div
          v-if="activeCourseDef.tracks.length > 1"
          class="review-filters vocab-subtrack-filters"
          role="group"
          :aria-label="t('Korean SAT category')"
        >
          <button
            v-for="option in activeCourseDef.tracks"
            :key="option.track"
            type="button"
            class="review-pill"
            :aria-pressed="activeCourseFilter.track === option.track"
            @click="selectVocabTrack(option.track)"
          >{{ t(option.label) }}</button>
        </div>

        <div class="review-filters vocab-level-filters" role="group" :aria-label="t('Filter by level')">
          <button
            type="button"
            class="review-pill"
            :aria-pressed="activeCourseFilter.level === null"
            @click="selectVocabLevel(null)"
          >{{ t("All") }}</button>
          <button
            v-for="lvl in activeTrackDef.levels"
            :key="lvl"
            type="button"
            class="review-pill"
            :aria-pressed="activeCourseFilter.level === lvl"
            @click="selectVocabLevel(lvl)"
          >{{ formatVocabLevel(lvl) }}</button>
        </div>

        <form class="vocab-search-bar" role="search" @submit.prevent="applySearchQuery(searchInput)">
          <svg class="vocab-search-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            type="search"
            class="vocab-search-input"
            :value="searchInput"
            maxlength="100"
            :placeholder="t('Search words or meanings')"
            :aria-label="t('Search vocabulary')"
            @input="onSearchInput"
          />
          <button
            v-if="searchInput"
            type="button"
            class="vocab-search-clear"
            :aria-label="t('Clear search')"
            @click="
              searchInput = '';
              applySearchQuery('');
            "
          >×</button>
        </form>
      </div>

      <LoadingSkeleton
        v-if="vocabLoading && !activeVocabState.items.length"
        :show-heading="false"
        :label="t('Loading {course} vocabulary', { course: vocabularyCourseName(view.course) })"
      />

      <div v-if="activeVocabState.items.length" class="lesson-grid">
        <button
          v-for="item in activeVocabState.items"
          :key="`${item.track}:${item.id}`"
          type="button"
          class="lesson-card vocab-card"
          @click="openVocabEntry(item)"
        >
          <span class="vocab-card-meta">
            <span v-if="item.pos" class="vocab-card-pos">{{ item.pos }}</span>
            <span class="eyebrow">{{ formatVocabLevel(item.level) }}</span>
          </span>
          <h2 :lang="item.language">{{ item.headword }}</h2>
          <p v-if="item.reading || item.ipa" class="reading" :lang="item.language">
            {{ item.reading || formatIpa(item.ipa) }}
          </p>
          <p v-if="item.meaningKo" lang="ko">{{ item.meaningKo }}</p>
          <p v-else-if="item.meaningEn" lang="en">{{ item.meaningEn }}</p>
        </button>
      </div>

      <LoadingSkeleton
        v-if="vocabLoading && activeVocabState.items.length"
        :show-heading="false"
        :label="t('Loading more vocabulary')"
      />

      <div v-if="vocabError" role="alert" class="error">
        <p>{{ t(vocabError) }}</p>
        <button type="button" class="secondary" @click="loadVocab">{{ t("Try again") }}</button>
      </div>

      <div
        v-else-if="activeVocabState.loaded && !activeVocabState.items.length && !vocabLoading"
        class="empty vocabulary-empty"
      >
        <template v-if="activeCourseFilter.query || activeCourseFilter.level">
          <h2>{{ t("No matching vocabulary") }}</h2>
          <p class="muted">{{ t("Try a different search term or level filter.") }}</p>
          <button type="button" class="secondary vocab-empty-action" @click="clearVocabFilters">{{ t("Clear filters") }}</button>
        </template>
        <template v-else>
          <h2>{{ t("No vocabulary data yet") }}</h2>
          <p class="muted">{{ t("{course} vocabulary isn’t available yet. Check back soon.", { course: vocabularyCourseName(view.course) }) }}</p>
          <button type="button" class="secondary vocab-empty-action" @click="refreshCurrentVocab">{{ t("Refresh vocabulary") }}</button>
        </template>
      </div>

      <button
        v-if="!vocabLoading && !vocabError && activeVocabState.next !== null && activeVocabState.items.length"
        ref="loadMoreVocabTarget"
        type="button"
        class="secondary load-more"
        @click="loadVocab"
      >{{ t("Load more vocabulary") }}</button>
    </template>

    <div
      v-else-if="view.kind === 'vocabulary-entry'"
      class="reader-workspace"
      :class="{ 'review-reader': fromReview }"
    >
      <aside v-if="!fromReview && activeVocabState.items.length" class="lesson-sidebar" :aria-label="t('Words on this page')">
        <div class="lesson-sidebar-scroll">
          <p class="eyebrow">{{ vocabularyCourseName(view.course) }}</p>
          <button
            v-for="item in activeVocabState.items"
            :key="`${item.track}:${item.id}`"
            type="button"
            class="sidebar-lesson"
            :aria-current="selectedVocab?.id === item.id && selectedVocab?.track === item.track ? 'true' : undefined"
            @click="openVocabEntry(item)"
          >
            <strong :lang="item.language">{{ item.headword }}</strong>
            <span lang="ko">{{ item.meaningKo || item.meaningEn || formatVocabLevel(item.level) }}</span>
          </button>
        </div>
      </aside>
      <div>
        <div
          v-if="vocabDetailLoading"
          class="detail-skeleton"
          role="status"
          :aria-label="t('Loading vocabulary detail')"
        >
          <span class="sr-only">{{ t("Loading vocabulary detail") }}</span>
          <div class="skeleton skeleton-heading" aria-hidden="true"></div>
          <div class="skeleton skeleton-subtitle" aria-hidden="true"></div>
          <div class="lesson-section lesson-section-skeleton" aria-hidden="true">
            <div class="skeleton skeleton-subtitle"></div>
            <div v-for="line in 4" :key="line" class="skeleton"></div>
          </div>
        </div>
        <div v-else-if="vocabDetailError" class="error" role="alert">
          <p>{{ t(vocabDetailError) }}</p>
          <button type="button" class="secondary" @click="retry">{{ t("Try again") }}</button>
        </div>
        <VocabDetailView
          v-else-if="selectedVocab"
          :key="vocabReviewKey(selectedVocab)"
          :entry="selectedVocab"
          :from-review="fromReview"
          @studied="refreshVocabReview"
        />
      </div>
    </div>

    <div v-else-if="view.kind === 'lesson'" class="reader-workspace" :class="{ 'review-reader': fromReview }">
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
