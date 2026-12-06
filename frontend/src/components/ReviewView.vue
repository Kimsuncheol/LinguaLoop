<script setup lang="ts">
import { t } from '../services/appLanguage';

defineEmits<{ library: [] }>();
</script>

<template>
  <section class="view settings-view">
    <h1 tabindex="-1">{{ t('Review') }}</h1>
    <div class="review-empty">
      <p class="muted">{{ t('Your review list is empty.') }}</p>
      <button type="button" class="secondary" @click="$emit('library')">{{ t('Browse library') }}</button>
    </div>
  </section>
</template>
