import { ref, watch, type Ref } from "vue";
import type { Lesson } from "./lessons";

export function useStudyProgress(lesson: Lesson, end: Ref<HTMLElement | null>) {
  const studied = ref(false);
  const newlyStudied = ref(false);
  const failed = ref(false);
  let reachedEnd = false;
  let saving = false;
  const path = `/api/lessons/${lesson.language}/${encodeURIComponent(lesson.id)}/study-progress`;

  async function markStudied() {
    if (!reachedEnd || studied.value || saving) return;
    saving = true;
    failed.value = false;
    try {
      const response = await fetch(path, {
        method: "PUT",
        keepalive: true,
        headers: { "X-Requested-With": "LinguaLoop" },
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error("Study progress unavailable");
      const result: { studied: boolean; showStudied: boolean } = await response.json();
      studied.value = result.studied;
      newlyStudied.value = result.showStudied;
      failed.value = !studied.value;
    } catch {
      failed.value = !studied.value;
    } finally {
      saving = false;
    }
  }

  watch(end, (marker, _, onCleanup) => {
    if (!marker || typeof IntersectionObserver === "undefined") return;
    const bottomNav = document.querySelector(".bottom-nav");
    const coveredHeight = Math.ceil(bottomNav?.getBoundingClientRect().height ?? 0);
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      reachedEnd = true;
      observer.disconnect();
      void markStudied();
    }, { rootMargin: `0px 0px -${coveredHeight}px 0px`, threshold: 1 });
    observer.observe(marker);
    onCleanup(() => observer.disconnect());
  }, { flush: "post" });

  return { newlyStudied, failed, markStudied };
}
