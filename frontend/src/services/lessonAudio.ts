import { onUnmounted, ref, watch } from "vue";
import type { Lesson } from "./lessons";
import type { VocabEntry } from "./vocabCatalog";

export function useClipAudio(basePath: () => string) {
  const active = ref<string>();
  const failed = ref(false);
  let player: HTMLAudioElement | undefined;

  function stop() {
    if (player) {
      player.onended = player.onerror = null;
      player.pause();
      player.removeAttribute("src");
      player.load();
      player = undefined;
    }
    active.value = undefined;
  }

  async function play(clip: string) {
    const wasActive = active.value === clip;
    stop();
    failed.value = false;
    if (wasActive) return;

    const audio = new Audio(`${basePath()}/${clip}`);
    player = audio;
    active.value = clip;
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

  watch(basePath, () => {
    stop();
    failed.value = false;
  });
  onUnmounted(stop);

  return { active, failed, play };
}

export function useLessonAudio(lesson: () => Lesson) {
  return useClipAudio(() => {
    const { language, id } = lesson();
    return `/api/lessons/${language}/${encodeURIComponent(id)}/audio`;
  });
}

export function useVocabAudio(entry: () => VocabEntry) {
  return useClipAudio(() => {
    const { track, id } = entry();
    return `/api/vocab/${encodeURIComponent(track)}/${encodeURIComponent(id)}/audio`;
  });
}
