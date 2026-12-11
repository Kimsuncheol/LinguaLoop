<script setup lang="ts">
import { computed } from "vue";
import { t } from "../services/appLanguage";
import { languageName, type Language } from "../services/lessons";
import { reviewKey, type SavedExpression } from "../services/review";

const props = withDefaults(defineProps<{
  items?: SavedExpression[];
  loading?: boolean;
  error?: string;
  pending?: boolean;
  signedOut?: boolean;
}>(), { items: () => [] });
const filter = defineModel<Language | "all">("filter", { default: "all" });
defineEmits<{ library: []; retry: []; open: [item: SavedExpression]; remove: [item: SavedExpression] }>();
const languages = computed(() => (["en", "ja", "zh"] as const).filter(
  language => props.items.some(item => item.language === language),
));
const activeFilter = computed(() => languages.value.length > 1 && filter.value !== "all" &&
  languages.value.includes(filter.value) ? filter.value : "all");
const visibleItems = computed(() => props.items.filter(
  item => activeFilter.value === "all" || item.language === activeFilter.value,
));
</script>

<template>
  <section class="view review-view">
    <h1 tabindex="-1">{{ t('Review') }}</h1>
    <p v-if="items.length" class="muted review-intro">{{ t('Revisit expressions you saved while studying.') }}</p>

    <div v-if="loading && !items.length" class="review-items" role="status">
      <span class="sr-only">{{ t('Loading your review list') }}</span>
      <div v-for="row in 3" :key="row" class="review-row review-skeleton" aria-hidden="true">
        <div class="skeleton"></div>
        <div class="skeleton"></div>
      </div>
    </div>

    <div v-if="error" class="error" role="alert">
      <p>{{ t(error) }}</p>
      <button class="secondary" type="button" :disabled="loading || pending" @click="$emit('retry')">{{ t('Try again') }}</button>
    </div>

    <template v-if="items.length">
      <div v-if="languages.length > 1" class="review-filters" role="group" :aria-label="t('Filter by language')">
        <button
          v-for="option in (['all', ...languages] as const)" :key="option" type="button"
          class="review-pill" :aria-pressed="activeFilter === option" @click="filter = option"
        >{{ option === 'all' ? t('All') : languageName(option) }}</button>
      </div>
      <div class="review-list-heading">
        <h2>{{ t('Saved expressions') }}</h2>
        <span class="muted">{{ t('{count} saved', { count: String(visibleItems.length) }) }}</span>
      </div>
      <ul class="review-items">
        <li v-for="item in visibleItems" :key="reviewKey(item)" class="review-row">
          <button class="review-open" type="button" @click="$emit('open', item)">
            <span>
              <strong :lang="item.language">{{ item.expression || t('Lesson') }}</strong>
              <small class="muted">{{ languageName(item.language) }}</small>
            </span>
            <span class="muted" aria-hidden="true">›</span>
          </button>
          <button class="review-remove" type="button" :disabled="pending"
            :aria-label="t('Remove {expression} from review', { expression: item.expression || t('Lesson') })"
            @click="$emit('remove', item)"
          >{{ t('Remove') }}</button>
        </li>
      </ul>
    </template>

    <div v-else-if="!loading && !error" class="review-empty-card">
      <h2>{{ t('Nothing saved yet') }}</h2>
      <p class="muted">{{ t(signedOut ? 'Sign in to save expressions for review.' : 'Open an expression in the library and tap Save for review to see it here.') }}</p>
      <button class="primary review-empty-cta" type="button" @click="$emit('library')">
        <svg class="review-empty-cta-icon" viewBox="0 0 24 24" aria-hidden="true">
          <path v-if="signedOut" d="M15 4h5v16h-5M9 8l4 4-4 4M3 12h10" />
          <path v-else d="M12 6c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1Zm0 0v14" />
        </svg>
        <span>{{ t(signedOut ? 'Back to sign in' : 'Browse library') }}</span>
        <svg class="review-empty-cta-arrow" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M5 12h14m-6-6 6 6-6 6" />
        </svg>
      </button>
    </div>
  </section>
</template>
