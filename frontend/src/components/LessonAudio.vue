<script setup lang="ts">
import { onUnmounted, ref } from "vue";
import { t } from "../services/appLanguage";
import type { Lesson } from "../services/lessons";

const props = defineProps<{ lesson: Lesson }>();
type Clip = "expression" | "example";
const active = ref<Clip>();
const loading = ref(false);
const failed = ref(false);
let player: HTMLAudioElement | undefined;

function stop() {
  if (player) {
    player.onplaying = player.onended = player.onerror = null;
    player.pause();
    player.removeAttribute("src");
    player.load();
    player = undefined;
  }
  active.value = undefined;
  loading.value = false;
}

async function play(clip: Clip) {
  const wasActive = active.value === clip;
  stop();
  failed.value = false;
  if (wasActive) return;

  const { language, id } = props.lesson;
  const audio = new Audio(`/api/lessons/${language}/${encodeURIComponent(id)}/audio/${clip}`);
  player = audio;
  active.value = clip;
  loading.value = true;
  audio.onplaying = () => { loading.value = false; };
  audio.onended = stop;
  audio.onerror = () => {
    stop();
    failed.value = true;
  };
  try {
    await audio.play();
  } catch {
    if (player === audio) {
      stop();
      failed.value = true;
    }
  }
}

onUnmounted(stop);
</script>

<template>
  <div class="lesson-audio">
    <button v-if="lesson.expression" type="button" @click="play('expression')">
      {{ t(active === 'expression' ? 'Stop expression audio' : 'Listen to expression') }}
    </button>
    <button
      v-if="lesson.language === 'en' ? lesson.dialogue : lesson.expressions.some(expression => expression.examples.length)"
      type="button"
      @click="play('example')"
    >
      {{ t(active === 'example' ? 'Stop example audio' : 'Listen to example') }}
    </button>
    <p v-if="loading || failed" class="muted" role="status">
      {{ t(loading ? 'Loading lesson audio…' : 'Lesson audio is unavailable right now.') }}
    </p>
  </div>
</template>
