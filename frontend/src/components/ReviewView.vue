<script setup lang="ts">
import { computed } from "vue";
import { t } from "../services/appLanguage";
import { languageName, type Language } from "../services/lessons";
import { reviewKey, type SavedExpression } from "../services/review";
import { vocabReviewKey, type SavedVocabItem } from "../services/vocabCatalog";
import {
  courseForTrack,
  formatVocabLevel,
  vocabularyCourseName,
  vocabularyLanguages,
  type VocabularyLanguage,
} from "../services/vocabularyCourses";

const props = withDefaults(
  defineProps<{
    mode?: "hub" | "vocabulary" | "expression";
    items?: SavedExpression[];
    loading?: boolean;
    error?: string;
    vocabItems?: SavedVocabItem[];
    vocabLoading?: boolean;
    vocabError?: string;
    signedOut?: boolean;
    googleSignIn?: boolean;
  }>(),
  {
    mode: "hub",
    items: () => [],
    vocabItems: () => [],
  },
);
const filter = defineModel<Language | "all">("filter", { default: "all" });
const vocabularyFilter = defineModel<VocabularyLanguage | "all">(
  "vocabFilter",
  { default: "all" },
);
const emit = defineEmits<{
  select: [kind: "vocabulary" | "expression"];
  library: [];
  browse: [language: Language];
  browseVocabulary: [language: VocabularyLanguage | "all"];
  retry: [];
  retryVocab: [];
  open: [item: SavedExpression];
  openVocab: [item: SavedVocabItem];
}>();

const expressionLanguages = ["en", "ja", "zh"] as const;

const selectedLanguage = computed(() =>
  filter.value === "all" || props.signedOut ? "" : languageName(filter.value),
);
const selectedVocabularyLanguage = computed(() =>
  vocabularyFilter.value === "all" || props.signedOut
    ? ""
    : languageName(vocabularyFilter.value),
);

function browseLibrary() {
  if (filter.value !== "all" && !props.signedOut) emit("browse", filter.value);
  else emit("library");
}

function browseVocabularySection() {
  if (props.signedOut) emit("library");
  else emit("browseVocabulary", vocabularyFilter.value);
}

const visibleItems = computed(() =>
  props.items.filter(
    (item) => filter.value === "all" || item.language === filter.value,
  ),
);

const visibleVocabItems = computed(() =>
  props.vocabItems.filter(
    (item) =>
      vocabularyFilter.value === "all" ||
      item.language === vocabularyFilter.value,
  ),
);

function vocabBadge(item: SavedVocabItem): string {
  const course = vocabularyCourseName(courseForTrack(item.track));
  return `${course} · ${formatVocabLevel(item.level)}`;
}
</script>

<template>
  <section
    class="view"
    :class="!signedOut && mode === 'hub' ? 'dashboard-view' : 'review-view'"
  >
    <template v-if="signedOut">
      <h1 tabindex="-1">{{ t("Review") }}</h1>
      <div class="review-empty-card review-signin-card">
        <h2>{{ t("Sign in required") }}</h2>
        <p class="muted">{{ t("Sign in to save and review your studied vocabulary and expressions.") }}</p>
        <div class="sign-in-options review-signin-options">
          <a class="kakao" href="/api/auth/kakao/login">{{ t("Continue with KakaoTalk →") }}</a>
          <a v-if="googleSignIn" class="google-sign-in" href="/api/auth/google/login">
            <img src="/google-sign-in-icon.png" alt="" width="20" height="20" />
            {{ t("Continue with Google") }}
          </a>
        </div>
      </div>
    </template>

    <template v-else-if="mode === 'hub'">
      <h1 tabindex="-1">{{ t("Review") }}</h1>
      <p class="muted">{{ t("Choose a category to review.") }}</p>
      <nav class="language-grid" :aria-label="t('Review categories')">
        <button
          type="button"
          class="language-card"
          :aria-label="t('Vocabulary')"
          @click="$emit('select', 'vocabulary')"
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
          @click="$emit('select', 'expression')"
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

    <template v-else-if="mode === 'vocabulary'">
      <p class="eyebrow vocabulary-eyebrow">{{ t("Review") }}</p>
      <h1 tabindex="-1">{{ t("Vocabulary") }}</h1>

      <div class="review-filters" role="group" :aria-label="t('Filter by language')">
        <button
          v-for="option in vocabularyLanguages"
          :key="option"
          type="button"
          class="review-pill"
          :aria-pressed="vocabularyFilter === option"
          @click="vocabularyFilter = vocabularyFilter === option ? 'all' : option"
        >{{ languageName(option) }}</button>
      </div>

      <div v-if="vocabLoading && !vocabItems.length" class="review-items" role="status">
        <span class="sr-only">{{ t("Loading your review list") }}</span>
        <div v-for="row in 3" :key="row" class="review-row review-skeleton" aria-hidden="true">
          <div class="skeleton"></div>
          <div class="skeleton"></div>
        </div>
      </div>

      <div v-if="vocabError" class="error" role="alert">
        <p>{{ t(vocabError) }}</p>
        <button class="secondary" type="button" :disabled="vocabLoading" @click="$emit('retryVocab')">{{ t("Try again") }}</button>
      </div>

      <ul v-if="visibleVocabItems.length" class="review-items">
        <li v-for="item in visibleVocabItems" :key="vocabReviewKey(item)" class="review-row">
          <button class="review-open" type="button" @click="$emit('openVocab', item)">
            <strong :lang="item.language">{{ item.headword }}</strong>
            <small v-if="item.meaningKo || item.meaningEn" class="muted" :lang="item.meaningKo ? 'ko' : 'en'">
              {{ item.meaningKo || item.meaningEn }} · {{ vocabBadge(item) }}
            </small>
          </button>
        </li>
      </ul>

      <div v-else-if="!vocabLoading && !vocabError" class="review-empty-card">
        <h2>
          {{
            selectedVocabularyLanguage
              ? t("No {language} vocabulary yet", { language: selectedVocabularyLanguage })
              : t("No saved vocabulary yet")
          }}
        </h2>
        <p class="muted">{{ t("Reach the end of any word detail page to add it here automatically.") }}</p>
        <button class="primary review-empty-cta" type="button" @click="browseVocabularySection">
          <svg class="review-empty-cta-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 6c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1Zm0 0v14" />
          </svg>
          <span>
            {{
              selectedVocabularyLanguage
                ? t("Browse {language} vocabulary", { language: selectedVocabularyLanguage })
                : t("Browse vocabulary")
            }}
          </span>
          <svg class="review-empty-cta-arrow" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 12h14m-6-6 6 6-6 6" />
          </svg>
        </button>
      </div>
    </template>

    <template v-else>
      <p class="eyebrow vocabulary-eyebrow">{{ t("Review") }}</p>
      <h1 tabindex="-1">{{ t("Expression") }}</h1>

      <div class="review-filters" role="group" :aria-label="t('Filter by language')">
        <button
          v-for="option in expressionLanguages"
          :key="option"
          type="button"
          class="review-pill"
          :aria-pressed="filter === option"
          @click="filter = filter === option ? 'all' : option"
        >{{ languageName(option) }}</button>
      </div>

      <div v-if="loading && !items.length" class="review-items" role="status">
        <span class="sr-only">{{ t("Loading your review list") }}</span>
        <div v-for="row in 3" :key="row" class="review-row review-skeleton" aria-hidden="true">
          <div class="skeleton"></div>
          <div class="skeleton"></div>
        </div>
      </div>

      <div v-if="error" class="error" role="alert">
        <p>{{ t(error) }}</p>
        <button class="secondary" type="button" :disabled="loading" @click="$emit('retry')">{{ t("Try again") }}</button>
      </div>

      <ul v-if="visibleItems.length" class="review-items">
        <li v-for="item in visibleItems" :key="reviewKey(item)" class="review-row">
          <button class="review-open" type="button" @click="$emit('open', item)">
            <strong :lang="item.language">{{ item.expression || t("Lesson") }}</strong>
            <small v-if="item.meaning" class="muted" lang="ko">{{ item.meaning }}</small>
          </button>
        </li>
      </ul>

      <div v-else-if="!loading && !error" class="review-empty-card">
        <h2>{{ selectedLanguage ? t("No {language} expressions yet", { language: selectedLanguage }) : t("Nothing saved yet") }}</h2>
        <p v-if="selectedLanguage" class="muted">{{ t("Reach the end of any {language} lesson to add it here automatically.", { language: selectedLanguage }) }}</p>
        <p v-else class="muted">{{ t("Reach the end of a lesson to add it here automatically.") }}</p>
        <button class="primary review-empty-cta" type="button" @click="browseLibrary">
          <svg class="review-empty-cta-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 6c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1Zm0 0v14" />
          </svg>
          <span>{{ selectedLanguage ? t("Browse {language} lessons", { language: selectedLanguage }) : t("Browse library") }}</span>
          <svg class="review-empty-cta-arrow" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 12h14m-6-6 6 6-6 6" />
          </svg>
        </button>
      </div>
    </template>
  </section>
</template>
