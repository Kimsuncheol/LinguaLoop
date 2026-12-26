<script setup lang="ts">
import { t } from "../services/appLanguage";
import type { LibraryView } from "../services/navigation";
withDefaults(
  defineProps<{
    label?: string;
    showHeading?: boolean;
    library?: boolean;
    savedView?: LibraryView | null;
  }>(),
  { showHeading: true, savedView: null },
);
</script>
<template>
  <div
    role="status"
    :aria-label="label || t('Loading view')"
    class="skeleton-view"
  >
    <span class="sr-only">{{ label || t("Loading view") }}</span>
    <template v-if="library && savedView?.kind === 'vocabulary-course'">
      <div aria-hidden="true" class="skeleton skeleton-eyebrow"></div>
      <div v-if="showHeading" aria-hidden="true" class="skeleton skeleton-heading"></div>
      <div aria-hidden="true" class="vocabulary-empty-skeleton">
        <div class="skeleton"></div>
        <div class="skeleton"></div>
      </div>
    </template>
    <template v-else-if="library && savedView?.kind === 'vocabulary'">
      <div v-if="showHeading" aria-hidden="true" class="skeleton skeleton-heading"></div>
      <div v-if="showHeading" aria-hidden="true" class="skeleton skeleton-subtitle"></div>
      <div aria-hidden="true" class="language-grid">
        <div v-for="n in (savedView.language === 'ja' ? 1 : 4)" :key="n" class="language-card">
          <div class="language-icon skeleton"></div>
          <div class="skeleton"></div>
        </div>
      </div>
    </template>
    <template v-else-if="library">
      <div v-if="showHeading" aria-hidden="true" class="skeleton skeleton-heading"></div>
      <div aria-hidden="true" class="dashboard-section">
        <div class="skeleton skeleton-section-title"></div>
        <div class="language-grid">
          <div v-for="n in 2" :key="`v-${n}`" class="language-card">
            <div class="language-icon skeleton"></div>
            <div class="skeleton"></div>
          </div>
        </div>
      </div>
      <div aria-hidden="true" class="dashboard-section">
        <div class="skeleton skeleton-section-title"></div>
        <div class="language-grid">
          <div v-for="n in 3" :key="`e-${n}`" class="language-card">
            <div class="language-icon skeleton"></div>
            <div class="skeleton"></div>
          </div>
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
