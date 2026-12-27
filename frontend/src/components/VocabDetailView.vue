<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { t } from "../services/appLanguage";
import { useVocabAudio } from "../services/lessonAudio";
import { languageName } from "../services/lessons";
import { shareOrCopy } from "../services/share";
import { useEndpointStudyProgress } from "../services/studyProgress";
import {
  normalizeVocabDetail,
  vocabShareText,
  type VocabEntry,
} from "../services/vocabCatalog";
import {
  courseForTrack,
  formatVocabLevel,
  vocabularyCourseName,
} from "../services/vocabularyCourses";

const props = defineProps<{ entry: VocabEntry; fromReview?: boolean }>();
const emit = defineEmits<{ studied: [] }>();

const studyEnd = ref<HTMLElement | null>(null);
const { newlyStudied, failed: studyFailed, markStudied } =
  useEndpointStudyProgress(
    `/api/vocab/${encodeURIComponent(props.entry.track)}/${encodeURIComponent(props.entry.id)}/study-progress`,
    studyEnd,
    () => emit("studied"),
  );

const showStudied = ref(false);
watch(
  newlyStudied,
  (completed, _, onCleanup) => {
    if (!completed) return;
    showStudied.value = true;
    const timer = window.setTimeout(() => {
      showStudied.value = false;
    }, 3000);
    onCleanup(() => window.clearTimeout(timer));
  },
  { flush: "post" },
);

const { active, failed: audioFailed, play } = useVocabAudio(() => props.entry);
const detail = computed(() => normalizeVocabDetail(props.entry));

const trackBadge = computed(() => {
  const course = vocabularyCourseName(courseForTrack(props.entry.track));
  const subTrack = props.entry.track === "csat-idioms" ? t("Idioms") : null;
  const level = formatVocabLevel(props.entry.level);
  return [course, subTrack, level].filter(Boolean).join(" · ");
});

const metaLine = computed(() =>
  [detail.value.pronunciation, props.entry.pos, detail.value.topic]
    .filter(Boolean)
    .join(" · "),
);

const hasRelatedSection = computed(
  () =>
    detail.value.collocations.length > 0 ||
    detail.value.wordFamily.length > 0 ||
    detail.value.synonyms.length > 0 ||
    detail.value.antonyms.length > 0,
);

const showSensesSection = computed(
  () =>
    detail.value.senses.length > 1 ||
    detail.value.senses.some((sense) => Boolean(sense.meaningEn)),
);

const sharedText = ref("");
const shareStatus = ref("");
const shareField = ref<HTMLTextAreaElement | null>(null);

async function shareVocab() {
  sharedText.value = "";
  shareStatus.value = "";
  const text = vocabShareText(props.entry);
  const result = await shareOrCopy({ text }, text);
  if (result === "copied") {
    shareStatus.value = t("Vocabulary copied to clipboard");
  } else if (result === "manual") {
    sharedText.value = text;
    await nextTick();
    shareField.value?.focus();
    shareField.value?.select();
  }
}
</script>

<template>
  <article class="reader-content" :aria-label="t('Vocabulary detail')">
    <div class="lesson-title-area" :class="{ 'review-hero': fromReview }">
      <p v-if="fromReview" class="muted review-hero-language">
        {{ languageName(entry.language) }} · {{ trackBadge }}
      </p>
      <p v-else class="eyebrow vocabulary-eyebrow">{{ trackBadge }}</p>
      <div class="lesson-title-row">
        <h1 tabindex="-1" :lang="entry.language">
          <button
            v-if="!fromReview"
            class="expression-play"
            type="button"
            :aria-pressed="active === 'headword'"
            @click="play('headword')"
          >{{ entry.headword }}</button>
          <template v-else>{{ entry.headword }}</template>
        </h1>
        <button
          class="lesson-share-button"
          type="button"
          :aria-label="t('Share vocabulary')"
          :title="t('Share vocabulary')"
          @click="shareVocab"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 15V3m-4 4 4-4 4 4M7 11H5v10h14V11h-2" />
          </svg>
        </button>
      </div>
      <div v-if="fromReview" class="review-lesson-actions">
        <button
          type="button"
          class="review-pill review-play"
          :aria-pressed="active === 'headword'"
          @click="play('headword')"
        >{{ t("Play audio") }}</button>
      </div>
    </div>

    <p v-if="metaLine" class="reading">{{ metaLine }}</p>
    <p v-if="entry.meaningKo" class="meaning" lang="ko">{{ entry.meaningKo }}</p>
    <p v-if="entry.meaningEn" class="vocab-meaning-en" lang="en">{{ entry.meaningEn }}</p>

    <Teleport to="body">
      <div class="lesson-audio-status" role="status">
        <span v-if="audioFailed">{{ t("Audio is unavailable right now.") }}</span>
      </div>
    </Teleport>

    <p v-if="shareStatus" class="muted" role="status">{{ shareStatus }}</p>
    <label v-if="sharedText" class="lesson-share-copy">
      {{ t("Copy this vocabulary text") }}
      <textarea ref="shareField" :value="sharedText" rows="6" readonly></textarea>
    </label>

    <section v-if="showSensesSection" class="lesson-section" :aria-label="t('Meanings')">
      <h2 class="lesson-section-heading">{{ t("Meanings") }}</h2>
      <ol class="vocab-senses-list">
        <li v-for="(sense, i) in detail.senses" :key="i">
          <span v-if="sense.pos" class="vocab-pos-tag">{{ sense.pos }}</span>
          <span v-if="sense.glossKo.length" lang="ko">{{ sense.glossKo.join("; ") }}</span>
          <span v-if="sense.meaningEn" lang="en">{{ sense.meaningEn }}</span>
        </li>
      </ol>
    </section>

    <section v-if="detail.examples.length" class="lesson-section" :aria-label="t('Examples')">
      <h2 class="lesson-section-heading">{{ t("Examples") }}</h2>
      <div class="vocab-examples-list">
        <div v-for="(example, index) in detail.examples" :key="index" class="vocab-example-item">
          <p class="vocab-example-target" :lang="entry.language">
            <button
              type="button"
              class="expression-play"
              :aria-pressed="active === `example-${index}`"
              @click="play(`example-${index}`)"
            >{{ example.text }}</button>
          </p>
          <p v-if="example.reading" class="reading" :lang="entry.language">{{ example.reading }}</p>
          <p v-if="example.meaningKo" class="vocab-example-translation" lang="ko">{{ example.meaningKo }}</p>
          <p v-if="example.meaningEn" class="muted" lang="en">{{ example.meaningEn }}</p>
        </div>
      </div>
    </section>

    <section v-if="hasRelatedSection" class="lesson-section" :aria-label="t('Vocabulary')">
      <div v-if="detail.collocations.length" class="vocab-related-group">
        <h2 class="lesson-section-heading">{{ t("Collocations") }}</h2>
        <ul class="vocabulary-list">
          <li v-for="(item, i) in detail.collocations" :key="`col-${i}`" lang="en">{{ item }}</li>
        </ul>
      </div>
      <div v-if="detail.wordFamily.length" class="vocab-related-group">
        <h2 class="lesson-section-heading">{{ t("Word family") }}</h2>
        <div class="vocab-chip-list">
          <span v-for="(word, i) in detail.wordFamily" :key="`wf-${i}`" class="vocab-tag-chip" lang="en">{{ word }}</span>
        </div>
      </div>
      <div v-if="detail.synonyms.length" class="vocab-related-group">
        <h2 class="lesson-section-heading">{{ t("Synonyms") }}</h2>
        <div class="vocab-chip-list">
          <span v-for="(word, i) in detail.synonyms" :key="`syn-${i}`" class="vocab-tag-chip" lang="en">{{ word }}</span>
        </div>
      </div>
      <div v-if="detail.antonyms.length" class="vocab-related-group">
        <h2 class="lesson-section-heading">{{ t("Antonyms") }}</h2>
        <div class="vocab-chip-list">
          <span v-for="(word, i) in detail.antonyms" :key="`ant-${i}`" class="vocab-tag-chip" lang="en">{{ word }}</span>
        </div>
      </div>
    </section>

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
