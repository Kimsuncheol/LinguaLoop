<script setup lang="ts">
import { appearance } from '../services/appearance';
import { appLanguage, t } from '../services/appLanguage';

defineEmits<{ open: [page: 'appearance' | 'app-language'] }>();

const modeLabels = { system: 'System', light: 'Light', dark: 'Dark' };
const languageLabels = { system: 'System', en: 'English', ko: 'Korean' };
</script>

<template>
  <section class="view settings-view settings-home">
    <h1 tabindex="-1">{{ t('Settings') }}</h1>
    <ul class="settings-list">
      <li>
        <button type="button" @click="$emit('open', 'appearance')">
          <strong>{{ t('Appearance') }}</strong>
          <span class="muted">{{ t(modeLabels[appearance]) }}</span>
          <span aria-hidden="true">›</span>
        </button>
      </li>
      <li>
        <button type="button" @click="$emit('open', 'app-language')">
          <strong>{{ t('App language') }}</strong>
          <span class="muted">{{ t(languageLabels[appLanguage]) }}</span>
          <span aria-hidden="true">›</span>
        </button>
      </li>
    </ul>
  </section>
</template>
