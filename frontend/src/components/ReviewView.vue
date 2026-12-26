<script setup lang="ts">
import { computed, ref } from "vue";
import { t } from "../services/appLanguage";
import { languageName, type Language } from "../services/lessons";
import { reviewKey, type SavedExpression } from "../services/review";

const props = withDefaults(defineProps<{
  items?: SavedExpression[];
  loading?: boolean;
  error?: string;
  signedOut?: boolean;
}>(), { items: () => [] });
const filter = defineModel<Language | "all">("filter", { default: "all" });
const emit = defineEmits<{ library: []; browse: [language: Language]; retry: []; open: [item: SavedExpression] }>();
const languages = ["en", "zh", "ja"] as const;
const vocabularyLanguages = ["en", "ja"] as const;
const reviewKind = ref<"expression" | "vocabulary">("expression");
const vocabularyFilter = ref<"en" | "ja" | "all">("all");
const selectedLanguage = computed(() =>
  filter.value === "all" || props.signedOut ? "" : languageName(filter.value),
);
function browseLibrary() {
  if (filter.value !== "all" && !props.signedOut) emit("browse", filter.value);
  else emit("library");
}
const visibleItems = computed(() => props.items.filter(
  item => filter.value === "all" || item.language === filter.value,
));
</script>

<template>
  <section class="view review-view">
    <h1 tabindex="-1">{{ t('Review') }}</h1>

    <div class="review-filters" role="group" :aria-label="t('Review type')">
      <button
        v-for="option in (['vocabulary', 'expression'] as const)" :key="option" type="button"
        class="review-pill" :aria-pressed="reviewKind === option"
        @click="reviewKind = option"
      >{{ t(option === 'vocabulary' ? 'Vocabulary' : 'Expression') }}</button>
    </div>

    <template v-if="reviewKind === 'vocabulary'">
      <div class="review-filters" role="group" :aria-label="t('Filter by language')">
        <button
          v-for="option in vocabularyLanguages" :key="option" type="button"
          class="review-pill" :aria-pressed="vocabularyFilter === option"
          @click="vocabularyFilter = vocabularyFilter === option ? 'all' : option"
        >{{ languageName(option) }}</button>
      </div>
      <div class="review-empty-card">
        <h2>{{ t('No saved vocabulary yet') }}</h2>
        <p class="muted">{{ signedOut ? t('Sign in to see your review list.') : t('Vocabulary you study will appear here.') }}</p>
      </div>
    </template>

    <template v-else>
    <div class="review-filters" role="group" :aria-label="t('Filter by language')">
      <button
        v-for="option in languages" :key="option" type="button"
        class="review-pill" :aria-pressed="filter === option"
        @click="filter = filter === option ? 'all' : option"
      >{{ languageName(option) }}</button>
    </div>

    <div v-if="loading && !items.length" class="review-items" role="status">
      <span class="sr-only">{{ t('Loading your review list') }}</span>
      <div v-for="row in 3" :key="row" class="review-row review-skeleton" aria-hidden="true">
        <div class="skeleton"></div>
        <div class="skeleton"></div>
      </div>
    </div>

    <div v-if="error" class="error" role="alert">
      <p>{{ t(error) }}</p>
      <button class="secondary" type="button" :disabled="loading" @click="$emit('retry')">{{ t('Try again') }}</button>
    </div>

    <ul v-if="visibleItems.length" class="review-items">
      <li v-for="item in visibleItems" :key="reviewKey(item)" class="review-row">
        <button class="review-open" type="button" @click="$emit('open', item)">
          <strong :lang="item.language">{{ item.expression || t('Lesson') }}</strong>
          <small v-if="item.meaning" class="muted" lang="ko">{{ item.meaning }}</small>
        </button>
      </li>
    </ul>

    <div v-else-if="!loading && !error" class="review-empty-card">
      <h2>{{ selectedLanguage ? t('No {language} expressions yet', { language: selectedLanguage }) : t('Nothing saved yet') }}</h2>
      <p v-if="signedOut" class="muted">{{ t('Sign in to see your review list.') }}</p>
      <p v-else-if="selectedLanguage" class="muted">{{ t('Reach the end of any {language} lesson to add it here automatically.', { language: selectedLanguage }) }}</p>
      <p v-else class="muted">{{ t('Reach the end of a lesson to add it here automatically.') }}</p>
      <button class="primary review-empty-cta" type="button" @click="browseLibrary">
        <svg class="review-empty-cta-icon" viewBox="0 0 24 24" aria-hidden="true">
          <path v-if="signedOut" d="M15 4h5v16h-5M9 8l4 4-4 4M3 12h10" />
          <path v-else d="M12 6c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1Zm0 0v14" />
        </svg>
        <span>{{ selectedLanguage ? t('Browse {language} lessons', { language: selectedLanguage }) : t(signedOut ? 'Back to sign in' : 'Browse library') }}</span>
        <svg class="review-empty-cta-arrow" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M5 12h14m-6-6 6 6-6 6" />
        </svg>
      </button>
    </div>
    </template>
  </section>
</template>
