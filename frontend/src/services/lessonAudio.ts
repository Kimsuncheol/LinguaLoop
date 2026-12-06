import { onUnmounted, ref, watch } from "vue";
import type { Lesson } from "./lessons";

export function useLessonAudio(lesson: () => Lesson) {
  const active = ref<string>();
  const requested = ref<string>();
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

  async function play(clip: string) {
    const wasActive = active.value === clip;
    stop();
    failed.value = false;
    if (wasActive) return;
    requested.value = clip;

    const { language, id } = lesson();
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

  watch(() => [lesson().language, lesson().id], () => {
    stop();
    failed.value = false;
  });
  onUnmounted(stop);

  return { active, requested, loading, failed, play };
}
