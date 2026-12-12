import { ref, watch, type Ref } from "vue";
import type { Lesson } from "./lessons";

export function useStudyProgress(lesson: Lesson, end: Ref<HTMLElement | null>) {
  const studied = ref(false);
  const newlyStudied = ref(false);
  const failed = ref(false);
  let reachedEnd = false;
  let saving = false;
  const path = `/api/lessons/${lesson.language}/${encodeURIComponent(lesson.id)}/study-progress`;

  async function request(method: "GET" | "PUT", signal?: AbortSignal) {
    const timeout = AbortSignal.timeout(10000);
    const response = await fetch(path, {
      method,
      keepalive: method === "PUT",
      headers: method === "PUT" ? { "X-Requested-With": "LinguaLoop" } : undefined,
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!response.ok) throw new Error("Study progress unavailable");
    const result: { studied: boolean } = await response.json();
    return result.studied;
  }

  async function markStudied() {
    if (!reachedEnd || studied.value || saving) return;
    saving = true;
    failed.value = false;
    try {
      studied.value = await request("PUT");
      newlyStudied.value = studied.value;
      failed.value = !studied.value;
    } catch {
      failed.value = !studied.value;
    } finally {
      saving = false;
    }
  }

  watch(end, (marker, _, onCleanup) => {
    if (!marker || typeof IntersectionObserver === "undefined") return;
    const controller = new AbortController();
    const bottomNav = document.querySelector(".bottom-nav");
    const coveredHeight = Math.ceil(bottomNav?.getBoundingClientRect().height ?? 0);
    const initialStatus = request("GET", controller.signal)
      .then(result => { if (result) studied.value = true; })
      .catch(() => { /* The completion request can still succeed. */ });
    const observer = new IntersectionObserver(entries => {
      if (controller.signal.aborted || !entries.some(entry => entry.isIntersecting)) return;
      reachedEnd = true;
      observer.disconnect();
      void initialStatus.then(() => {
        if (!controller.signal.aborted) void markStudied();
      });
    }, { rootMargin: `0px 0px -${coveredHeight}px 0px`, threshold: 1 });
    observer.observe(marker);
    onCleanup(() => {
      observer.disconnect();
      if (!reachedEnd) controller.abort();
    });
  }, { flush: "post" });

  return { newlyStudied, failed, markStudied };
}
