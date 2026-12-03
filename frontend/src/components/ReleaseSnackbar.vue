<script setup lang="ts">
import { t, locale } from "../services/appLanguage";
import { computed, onMounted, onUnmounted, ref, watch } from "vue";

type Release = { id: string; message: string; messageKo?: string };
const current = __APP_RELEASE__;
const release = ref<Release>(current);
const dismissed = ref("");
const refreshing = ref(false);
const error = ref("");
const snackbar = ref<HTMLElement | null>(null);
watch(snackbar, (element, _previous, cleanup) => {
  const updateClearance = () => document.documentElement.style.setProperty(
    "--release-clearance", `${element ? element.getBoundingClientRect().height + 16 : 0}px`,
  );
  updateClearance();
  const observer = new ResizeObserver(updateClearance);
  if (element) observer.observe(element);
  cleanup(() => {
    observer.disconnect();
    document.documentElement.style.removeProperty("--release-clearance");
  });
}, { flush: "post" });
const storageKey = "lingualoop-dismissed-release";
const visible = computed(() => {
  const lastDismissed = Date.parse(dismissed.value);
  return !Number.isFinite(lastDismissed) || Date.parse(release.value.id) > lastDismissed;
});
const updateAvailable = computed(() => release.value.id !== current.id);
let interval: ReturnType<typeof setInterval> | undefined;
let request: AbortController | undefined;

function readDismissal() {
  try {
    dismissed.value = localStorage.getItem(storageKey) || "";
  } catch {
    // Dismissal still works for this visit when storage is unavailable.
  }
}
readDismissal();
function dismiss() {
  dismissed.value = release.value.id;
  try {
    localStorage.setItem(storageKey, dismissed.value);
  } catch {
    // Keep the in-memory dismissal.
  }
}
async function checkForRelease() {
  if (document.hidden || request) return;
  request = new AbortController();
  const timeout = window.setTimeout(() => request?.abort(), 8000);
  try {
    const response = await fetch("/app-release.json", {
      cache: "no-store",
      signal: request.signal,
    });
    if (!response.ok) return;
    const candidate: unknown = await response.json();
    if (
      candidate && typeof candidate === "object" &&
      "id" in candidate && typeof candidate.id === "string" &&
      "message" in candidate && typeof candidate.message === "string" &&
      candidate.message.length <= 1000 &&
      Date.parse(candidate.id) > Date.parse(release.value.id)
    ) {
      release.value = { id: candidate.id, message: candidate.message,
        messageKo: "messageKo" in candidate && typeof candidate.messageKo === "string" && candidate.messageKo.length <= 1000 ? candidate.messageKo : undefined };
    }
  } catch {
    // Offline checks must not interrupt learning or hide existing content.
  } finally {
    window.clearTimeout(timeout);
    request = undefined;
  }
}
async function refresh() {
  refreshing.value = true;
  error.value = "";
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    await registration?.update();
    const worker = registration?.installing || registration?.waiting;
    if (worker && worker.state !== "activated") {
      await new Promise<void>((resolve, reject) => {
        const finish = () => {
          if (worker.state === "activated" || worker.state === "redundant") {
            cleanup();
            worker.state === "activated" ? resolve() : reject(new Error());
          }
        };
        const timeout = window.setTimeout(() => {
          cleanup();
          reject(new Error());
        }, 15000);
        function cleanup() {
          window.clearTimeout(timeout);
          worker?.removeEventListener("statechange", finish);
        }
        worker.addEventListener("statechange", finish);
        finish();
      });
    }
    window.location.reload();
  } catch {
    error.value = "Couldn’t load the update. Check your connection and try again.";
    refreshing.value = false;
  }
}
onMounted(() => {
  void checkForRelease();
  interval = setInterval(checkForRelease, 60000);
  document.addEventListener("visibilitychange", checkForRelease);
  window.addEventListener("focus", checkForRelease);
  window.addEventListener("online", checkForRelease);
  window.addEventListener("storage", readDismissal);
});
onUnmounted(() => {
  clearInterval(interval);
  request?.abort();
  document.removeEventListener("visibilitychange", checkForRelease);
  window.removeEventListener("focus", checkForRelease);
  window.removeEventListener("online", checkForRelease);
  window.removeEventListener("storage", readDismissal);
});
</script>

<template>
  <aside v-if="visible" ref="snackbar" class="release-snackbar" :aria-label="t('LinguaLoop update')">
    <div class="release-copy" role="status" aria-live="polite" aria-atomic="true">
      <strong>{{ t(updateAvailable ? "Update available" : "Update installed") }}</strong>
      <p>{{ locale === 'ko' ? release.messageKo || t('A new update is available.') : release.message }}</p>
      <span v-if="updateAvailable" id="update-refresh-note" class="sr-only">{{ t("Updating refreshes this page.") }}</span>
      <p v-if="error">{{ t(error) }}</p>
    </div>
    <div class="release-actions">
      <button v-if="updateAvailable" class="primary" aria-describedby="update-refresh-note" :disabled="refreshing" @click="refresh">
        {{ t(refreshing ? "Updating…" : "Update now") }}
      </button>
      <button class="text-button" :disabled="refreshing" :aria-label="t('Dismiss update notification')" @click="dismiss">{{ t("Dismiss") }}</button>
    </div>
  </aside>
</template>
