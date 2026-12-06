<script setup lang="ts">
import { appearance, setAppearance } from '../services/appearance';
import { t } from '../services/appLanguage';

defineEmits<{ back: [] }>();

const options = [
  { value: 'system', label: 'System', description: 'Use your device appearance.' },
  { value: 'light', label: 'Light', description: 'Always use the light theme.' },
  { value: 'dark', label: 'Dark', description: 'Always use the dark theme.' },
];
</script>

<template>
  <section class="view settings-view" :aria-label="t('Appearance')">
    <button type="button" class="text-button" @click="$emit('back')">{{ t('← Back') }}</button>
    <h1 tabindex="-1">{{ t('Appearance') }}</h1>
    <fieldset class="language-options">
      <legend class="sr-only">{{ t('Appearance') }}</legend>
      <label v-for="option in options" :key="option.value" class="language-option">
        <input type="radio" name="appearance" :value="option.value" :checked="appearance === option.value" @change="setAppearance(option.value)" />
        <span><strong>{{ t(option.label) }}</strong><span class="muted">{{ t(option.description) }}</span></span>
      </label>
    </fieldset>
  </section>
</template>
