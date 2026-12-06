import { onUnmounted, ref, watch } from "vue";
import type { Lesson } from "./lessons";

export function useLessonAudio(lesson: () => Lesson) {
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

    const { language, id } = lesson();
    const audio = new Audio(`/api/lessons/${language}/${encodeURIComponent(id)}/audio/${clip}`);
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

  watch(() => [lesson().language, lesson().id], () => {
    stop();
    failed.value = false;
  });
  onUnmounted(stop);

  return { active, failed, play };
}
