<script setup lang="ts">
import { t } from "../services/appLanguage";
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import { useStudyProgress } from "../services/studyProgress";
import { useLessonAudio } from "../services/lessonAudio";
import LessonMeaning from "./LessonMeaning.vue";
import LessonDialogue from "./LessonDialogue.vue";
import { vocabularyItems } from "../services/vocabulary";
import { lessonShareText } from "../services/lessonShare";
import { shareOrCopy } from "../services/share";
import { languageName, type Lesson } from "../services/lessons";
const props = defineProps<{ lesson: Lesson; fromReview?: boolean }>();
const studyEnd = ref<HTMLElement | null>(null);
const { newlyStudied, failed: studyFailed, markStudied } = useStudyProgress(props.lesson, studyEnd);
const showStudied = ref(false);
watch(newlyStudied, (completed, _, onCleanup) => {
  if (!completed) return;
  showStudied.value = true;
  const timer = window.setTimeout(() => { showStudied.value = false; }, 3000);
  onCleanup(() => window.clearTimeout(timer));
}, { flush: "post" });
const { active, failed, play } = useLessonAudio(() => props.lesson);
const japaneseExamples = computed(() => ({
  intro: "",
  separateTranslation: null,
  messages: props.lesson.expressions.flatMap(expression => expression.examples.map(example => ({
    text: example.text,
    reading: example.reading,
    translation: example.meaning,
  }))).map((example, i) => ({ ...example, speaker: i % 2 ? "B" : "A" })),
}));
const hasExamples = computed(() => Boolean(props.lesson.exampleContent
  ? props.lesson.exampleContent.intro || props.lesson.exampleContent.messages.length
  : props.lesson.dialogue || japaneseExamples.value.messages.length));

const sharedText = ref("");
const shareStatus = ref("");
const shareField = ref<HTMLTextAreaElement | null>(null);

async function shareLesson() {
  sharedText.value = "";
  shareStatus.value = "";
  const text = lessonShareText(props.lesson);
  const result = await shareOrCopy({ text }, text);
  if (result === "copied") {
    shareStatus.value = t("Lesson copied to clipboard");
  } else if (result === "manual") {
    sharedText.value = text;
    await nextTick();
    shareField.value?.focus();
    shareField.value?.select();
  }
}
const wordItems = computed(() => props.lesson.glossaryEntries ?? vocabularyItems(props.lesson.words).map(suffix => ({ text: "", suffix })));
const tab = ref("Expressions");
const tabs = computed(() =>
  props.lesson.language === "ja"
    ? ["Expressions", "Examples", "Vocabulary"]
    : ["Meaning", "Dialogue", "Vocabulary"],
);
watch(
  () => props.lesson.id,
  () => {
    tab.value = tabs.value[0]!;
  },
  { immediate: true },
);
const mobile = ref(false);
let viewport: MediaQueryList;
let scrollFrame = 0;
function updateViewport() {
  mobile.value = viewport.matches;
}
function scrollToSection(name: string) {
  tab.value = name;
  const section = document.getElementById(`lesson-section-${name}`);
  section?.focus({ preventScroll: true });
  section?.scrollIntoView({
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "instant"
      : "smooth",
    block: "start",
  });
}
function trackSection() {
  if (!mobile.value || scrollFrame) return;
  scrollFrame = window.requestAnimationFrame(() => {
    scrollFrame = 0;
    let active = tabs.value[0]!;
    for (const name of tabs.value) {
      const section = document.getElementById(`lesson-section-${name}`);
      if (section && section.getBoundingClientRect().top <= 160) active = name;
    }
    if (
      window.scrollY + window.innerHeight >=
      document.documentElement.scrollHeight - 2
    ) {
      active = tabs.value[tabs.value.length - 1]!;
    }
    tab.value = active;
  });
}
onMounted(() => {
  viewport = window.matchMedia("(max-width: 800px)");
  updateViewport();
  viewport.addEventListener("change", updateViewport);
  window.addEventListener("scroll", trackSection, { passive: true });
});
onUnmounted(() => {
  viewport.removeEventListener("change", updateViewport);
  window.removeEventListener("scroll", trackSection);
  window.cancelAnimationFrame(scrollFrame);
});
function navigate(event: KeyboardEvent) {
  const i = tabs.value.indexOf(tab.value);
  const n =
    event.key === "ArrowRight"
      ? (i + 1) % 3
      : event.key === "ArrowLeft"
        ? (i + 2) % 3
        : event.key === "Home"
          ? 0
          : event.key === "End"
            ? 2
            : -1;
  if (n < 0) return;
  event.preventDefault();
  tab.value = tabs.value[n]!;
  document.getElementById(`tab-${tab.value}`)?.focus();
}
</script>
<template>
  <article class="reader-content" :aria-label="t('Lesson detail')">
    <div class="lesson-title-area" :class="{ 'review-hero': fromReview }">
      <p v-if="fromReview" class="muted review-hero-language">{{ languageName(lesson.language) }}</p>
      <div class="lesson-title-row">
        <h1 tabindex="-1" :lang="lesson.language">
          <button v-if="lesson.expression && !fromReview" class="expression-play" type="button" @click="play('expression')" :aria-pressed="active === 'expression'">
            {{ lesson.expression }}
          </button>
          <template v-else>{{ lesson.expression || lesson.title || t("Lesson text unavailable") }}</template>
        </h1>
        <button
          class="lesson-share-button"
          type="button"
          :aria-label="t('Share lesson')"
          :title="t('Share lesson')"
          @click="shareLesson"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 15V3m-4 4 4-4 4 4M7 11H5v10h14V11h-2" />
          </svg>
        </button>
      </div>
      <div v-if="fromReview && lesson.expression" class="review-lesson-actions">
        <button type="button" class="review-pill review-play"
          :aria-pressed="active === 'expression'" @click="play('expression')"
        >{{ t('Play audio') }}</button>
      </div>
    </div>
    <p v-if="lesson.reading" class="reading" :lang="lesson.language">{{ lesson.reading }}</p>
    <p v-if="lesson.meaning" class="meaning" lang="ko">{{ lesson.meaning }}</p>
    <Teleport to="body">
      <div class="lesson-audio-status" role="status">
        <span v-if="failed">{{ t("Lesson audio is unavailable right now.") }}</span>
      </div>
    </Teleport>
    <p v-if="shareStatus" class="muted" role="status">{{ shareStatus }}</p>
    <label v-if="sharedText" class="lesson-share-copy">
      {{ t("Copy this lesson text") }}
      <textarea ref="shareField" :value="sharedText" rows="6" readonly></textarea>
    </label>
    <nav v-if="mobile" class="tabs section-chips" :aria-label="t('Lesson sections')">
      <a
        v-for="name in tabs"
        :key="name"
        :href="`#lesson-section-${name}`"
        :class="{ active: tab === name }"
        :aria-current="tab === name ? 'location' : undefined"
        @click.prevent="scrollToSection(name)"
        >{{ t(name) }}</a
      >
    </nav>
    <div v-else class="tabs" role="tablist" :aria-label="t('Lesson sections')">
      <button
        v-for="name in tabs"
        :id="`tab-${name}`"
        :key="name"
        role="tab"
        :tabindex="tab === name ? 0 : -1"
        :aria-selected="tab === name"
        :aria-controls="`lesson-section-${name}`"
        :class="{ active: tab === name }"
        @keydown="navigate"
        @click="tab = name"
      >
        {{ t(name) }}
      </button>
    </div>
    <section
      v-for="section in tabs"
      v-show="mobile || tab === section"
      :id="`lesson-section-${section}`"
      :key="section"
      class="lesson-section"
      :role="mobile ? 'region' : 'tabpanel'"
      :aria-label="mobile ? t(section) : undefined"
      :aria-labelledby="mobile ? undefined : `tab-${section}`"
      :tabindex="mobile ? -1 : 0"
    >
      <template v-if="section === 'Examples' || section === 'Dialogue'">
        <h2 class="lesson-section-heading" :class="{ 'has-example-audio': hasExamples }">{{ t(section) }}</h2>
        <button
          v-if="hasExamples"
          class="lesson-share-button example-audio-button"
          type="button"
          :aria-pressed="active === 'example'"
          :aria-label="t(active === 'example' ? 'Stop example audio' : 'Listen to all examples')"
          :title="t(active === 'example' ? 'Stop example audio' : 'Listen to all examples')"
          @click="play('example')"
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M11 5 6 9H3v6h3l5 4z" />
            <path v-if="active === 'example'" d="M16 9v6m4-6v6" />
            <path v-else d="M15 9a4 4 0 0 1 0 6m3-9a8.5 8.5 0 0 1 0 12" />
          </svg>
        </button>
      </template>
      <h2 v-else-if="mobile" class="lesson-section-heading">{{ t(section) }}</h2>
      <template v-if="lesson.language === 'ja' && section === 'Expressions'">
        <section
          v-for="(expression, i) in lesson.expressions"
          :key="i"
          class="expression-block"
        >
          <h2 lang="ja"><button class="expression-play" type="button" :aria-pressed="active === `expression-${i}`" @click="play(`expression-${i}`)">{{ expression.text }}</button></h2>
          <p v-if="expression.reading" class="reading" lang="ja">
            {{ expression.reading }}
          </p>
          <p v-if="expression.meaning" lang="ko">{{ expression.meaning }}</p>
          <LessonMeaning
            v-if="expression.explanation"
            :text="expression.explanation"
            :expression="expression.text"
          />
        </section>
        <p v-if="!lesson.expressions.length">{{ t("Expressions are unavailable for this lesson.") }}</p>
      </template>
      <template v-else-if="section === 'Vocabulary'">
        <ul
          v-if="
            lesson.vocabulary.length || wordItems.length || lesson.notes.length
          "
          class="vocabulary-list"
        >
          <li v-for="(word, i) in lesson.vocabulary" :key="`word-${i}`">
            <h3 :lang="lesson.language"><button type="button" class="expression-play" :aria-pressed="active === `vocabulary-${i}`" @click="play(`vocabulary-${i}`)">{{ word.text }}</button></h3>
            <p v-if="word.reading" class="reading" :lang="lesson.language">
              {{ word.reading }}
            </p>
            <p v-if="word.meaning" lang="ko">{{ word.meaning }}</p>
            <p v-if="word.explanation" lang="ko">{{ word.explanation }}</p>
            <div
              v-for="(example, j) in word.examples"
              :key="j"
              class="example-block"
            >
              <p :lang="lesson.language">{{ example.text }}</p>
              <p v-if="example.reading" :lang="lesson.language">
                {{ example.reading }}
              </p>
              <p v-if="example.meaning" lang="ko">{{ example.meaning }}</p>
            </div>
          </li>
          <li
            v-for="(item, i) in wordItems"
            :key="`text-${i}`"
            class="lesson-copy"
          >
            <button v-if="item.text" type="button" class="expression-play" lang="en" :aria-pressed="active === `glossary-${i}`" @click="play(`glossary-${i}`)">{{ item.text }}</button><span>{{ item.suffix }}</span>
          </li>
          <li
            v-for="(note, i) in lesson.notes"
            :key="`note-${i}`"
            class="lesson-copy"
          >
            {{ note }}
          </li>
        </ul>
        <p
          v-if="
            !wordItems.length &&
            !lesson.vocabulary.length &&
            !lesson.notes.length
          "
        >{{ t("Vocabulary is unavailable for this lesson.") }}</p>
      </template>
      <template v-else-if="section === 'Meaning'">
        <LessonMeaning
          v-if="lesson.explanation"
          :text="lesson.explanation"
          :expression="lesson.expression"
        />
        <p v-else>{{ t("This section is unavailable. Compare the original lesson below.") }}</p>
      </template>
      <LessonDialogue
        v-else-if="section === 'Dialogue' || section === 'Examples'"
        :dialogue="lesson.dialogue"
        :translation="lesson.translation"
        :language="lesson.language"
        :examples="lesson.exampleContent ?? (lesson.language === 'ja' ? japaneseExamples : undefined)"
        @play="index => play(`turn-${index}`)"
      />
    </section>
    <div class="source-links">
      <a
        v-if="lesson.imageUrl"
        :href="lesson.imageUrl"
        target="_blank"
        rel="noopener noreferrer"
        >{{ t("View original lesson image ↗") }}</a
      >
      <a
        v-if="lesson.sourceUrl"
        :href="lesson.sourceUrl"
        target="_blank"
        rel="noopener noreferrer"
        >{{ t("Read the source article ↗") }}</a
      >
    </div>
    <p class="muted">
      {{ t(lesson.partial
        ? "Extracted from a lesson image with incomplete or uncertain text. If something looks off, compare the original."
        : "Extracted from a lesson image. If something looks off, compare the original.") }}
    </p>
    <div v-if="studyFailed" class="study-progress">
      <span role="status">{{ t("Unable to save study progress.") }}</span>
      <button type="button" class="secondary" @click="markStudied">{{ t("Try again") }}</button>
    </div>
    <div class="study-announcement" role="status">
      <span v-if="showStudied" class="release-snackbar study-snackbar">{{ t("Studied") }}</span>
    </div>
    <div ref="studyEnd" class="study-end" aria-hidden="true"></div>
  </article>
</template>
