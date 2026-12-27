<script setup lang="ts">
import { computed } from "vue";
import { t } from "../services/appLanguage";
import type { LibraryView } from "../services/navigation";
const props = withDefaults(
  defineProps<{
    label?: string;
    showHeading?: boolean;
    library?: boolean;
    days?: boolean;
    savedView?: LibraryView | null;
  }>(),
  { showHeading: true, savedView: null },
);
const cardCount = computed(() => {
  const view = props.savedView;
  if (
    !view ||
    view.kind === "dashboard" ||
    view.kind === "review" ||
    view.kind === "vocabulary-languages"
  )
    return 2;
  if (view.kind === "expression-languages") return 3;
  if (view.kind === "vocabulary") return view.language === "ja" ? 1 : 4;
  return 2;
});
</script>
<template>
  <div
    role="status"
    :aria-label="label || t('Loading view')"
    class="skeleton-view"
  >
    <span class="sr-only">{{ label || t("Loading view") }}</span>
    <template v-if="library && (savedView?.kind === 'lesson' || savedView?.kind === 'vocabulary-entry')">
      <div aria-hidden="true" class="detail-skeleton">
        <div class="skeleton skeleton-heading"></div>
        <div class="skeleton skeleton-subtitle"></div>
        <div class="lesson-section lesson-section-skeleton">
          <div class="skeleton skeleton-subtitle"></div>
          <div v-for="line in 4" :key="line" class="skeleton"></div>
        </div>
      </div>
    </template>
    <template v-else-if="days || (library && savedView?.kind === 'vocabulary-course')">
      <template v-if="library">
        <div aria-hidden="true" class="skeleton skeleton-eyebrow"></div>
        <div v-if="showHeading" aria-hidden="true" class="skeleton skeleton-heading"></div>
      </template>
      <div aria-hidden="true" class="vocab-day-grid">
        <div v-for="n in 12" :key="n" class="vocab-day-card vocab-day-skeleton">
          <div class="skeleton"></div>
          <div class="skeleton"></div>
        </div>
      </div>
    </template>
    <template v-else-if="library && savedView?.kind === 'vocabulary-day'">
      <div aria-hidden="true" class="skeleton skeleton-eyebrow"></div>
      <div v-if="showHeading" aria-hidden="true" class="skeleton skeleton-heading"></div>
      <div aria-hidden="true" class="lesson-grid">
        <div v-for="n in 6" :key="n" class="skeleton-card">
          <div class="skeleton"></div>
          <div class="skeleton"></div>
          <div class="skeleton"></div>
        </div>
      </div>
    </template>
    <template v-else-if="library">
      <div v-if="showHeading" aria-hidden="true" class="skeleton skeleton-heading"></div>
      <div v-if="showHeading" aria-hidden="true" class="skeleton skeleton-subtitle"></div>
      <div aria-hidden="true" class="language-grid">
        <div v-for="n in cardCount" :key="n" class="language-card">
          <div class="language-icon skeleton"></div>
          <div class="skeleton"></div>
        </div>
      </div>
    </template>
    <template v-else>
      <div v-if="showHeading" aria-hidden="true" class="skeleton skeleton-heading"></div>
      <div v-if="showHeading" aria-hidden="true" class="skeleton skeleton-subtitle"></div>
      <div aria-hidden="true" class="lesson-grid">
        <div v-for="n in 3" :key="n" class="skeleton-card">
          <div class="skeleton"></div>
          <div class="skeleton"></div>
          <div class="skeleton"></div>
        </div>
      </div>
    </template>
  </div>
</template>
