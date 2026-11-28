import { t } from "./appLanguage";
import { dialogueMessages, meaningParagraphs } from "./lessonText";
import type { Example, Expression, Lesson } from "./lessons";
import { vocabularyItems } from "./vocabulary";

function lines(...parts: (string | null | undefined)[]) {
  return parts.map((part) => part?.trim()).filter(Boolean).join("\n");
}

function section(heading: string, parts: string[]) {
  const body = parts.filter(Boolean).join("\n\n");
  return body ? lines(heading, body) : "";
}

function exampleText(example: Example) {
  return lines(example.text, example.reading, example.meaning);
}

function expressionText(expression: Expression) {
  return [exampleText(expression), meaningParagraphs(expression.explanation).join("\n\n")]
    .filter(Boolean).join("\n\n");
}

export function lessonShareText(lesson: Lesson) {
  const dialogue = dialogueMessages(lesson.dialogue, lesson.translation);
  const dialogueText = dialogue.messages.length
    ? [dialogue.intro, ...dialogue.messages.map((turn) =>
        lines(`${turn.speaker}: ${turn.text}`, turn.translation))]
    : [lines(lesson.dialogue)];
  if (dialogue.separateTranslation?.trim()) {
    dialogueText.push(lines(t("KOREAN TRANSLATION"), dialogue.separateTranslation));
  }

  return [
    lines(lesson.expression || lesson.title || t("Lesson text unavailable"), lesson.reading, lesson.meaning),
    section(t("Meaning"), meaningParagraphs(lesson.explanation)),
    section(t("Expressions"), lesson.expressions.map(expressionText)),
    section(t("Examples"), lesson.expressions.filter((entry) => entry.examples.length).map((entry) =>
      lines(entry.text, entry.examples.map(exampleText).join("\n\n")))),
    section(t("Dialogue"), dialogueText),
    section(t("Vocabulary"), [
      ...lesson.vocabulary.map((word) =>
        [expressionText(word), ...word.examples.map(exampleText)].filter(Boolean).join("\n\n")),
      ...vocabularyItems(lesson.words),
      ...lesson.notes.map((note) => note.trim()),
    ]),
    lines(
      lesson.imageUrl && lines(t("View original lesson image ↗"), lesson.imageUrl),
      lesson.sourceUrl && lines(t("Read the source article ↗"), lesson.sourceUrl),
    ),
    t(lesson.partial
      ? "Extracted from a lesson image with incomplete or uncertain text. If something looks off, compare the original."
      : "Extracted from a lesson image. If something looks off, compare the original."),
  ].filter(Boolean).join("\n\n");
}
