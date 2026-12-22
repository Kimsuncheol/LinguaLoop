"""Build the displayed example turns and select their original-language audio."""

import hashlib
import re
import textwrap
import unicodedata

from .cloud_speech import synthesize
from .lesson_catalog import read_connection

HANGUL = re.compile(r"[\u1100-\u11ff\u3130-\u318f\ua960-\ua97f\uac00-\ud7ff\uffa0-\uffdc]")
SPEAKER = re.compile(
    r"^\s*(?:\[([AB])\]\s*|([AB])(?:\s*[:：.)]\s*|[ \t]+-\s+|[ \t]+|(?=[가-힣ぁ-んァ-ヶ一-龯])|$))(.*)$"
)
CLIP = re.compile(r"(?:expression|example|(?:expression|turn|vocabulary|glossary)-[0-9]{1,4})")


def spoken_parts(text):
    if not isinstance(text, str):
        return []
    # Keep usable original lines even if a separate OCR line contains a Korean guide.
    original = " ".join(
        line for line in text.splitlines()
        if not HANGUL.search(line)
    )
    if not any(char.isalpha() for char in original):
        return []
    return textwrap.wrap(" ".join(original.split()), width=240, break_on_hyphens=False)


def expression_spoken_parts(text):
    if not isinstance(text, str):
        return []
    characters = []
    for index, char in enumerate(text):
        contraction = (
            char in "'’"
            and 0 < index < len(text) - 1
            and text[index - 1].isalpha()
            and text[index + 1].isalpha()
        )
        if contraction or char.isspace() or unicodedata.category(char)[0] in "LMN":
            characters.append(char)
        else:
            characters.append(" ")
    return spoken_parts("".join(characters))


def parse_dialogue(text):
    intro, turns = [], []
    for line in (text or "").splitlines():
        marker = SPEAKER.match(line)
        if marker:
            turns.append({"speaker": marker[1] or marker[2], "text": marker[3].strip()})
        elif re.match(r"^\s*(?:\[[C-Z]\]|[C-Z]\s*[:：.)])", line):
            return text, []
        elif turns:
            turns[-1]["text"] += "\n" + line
        else:
            intro.append(line)
    for turn in turns:
        turn["text"] = turn["text"].strip()
    return "\n".join(intro).strip(), turns


def sentences(text):
    return re.split(r"(?<=[.!?。！？])\s+|(?<=[.!?。！？])(?=[가-힣])", " ".join(text.split()))


def example_content(lesson):
    language = lesson["language"]
    intro, turns = parse_dialogue(lesson.get("dialogue"))
    translation = lesson.get("translation")
    examples = [
        example for expression in lesson.get("expressions", [])
        for example in expression.get("examples", [])
    ]
    if language != "en" and examples:
        messages = []
        for i, example in enumerate(examples):
            text = example["text"]
            marker = re.match(r"^\s*(?:\[([AB])\]|([AB])\s*[:：])\s*", text)
            speaker = ("A", "B")[i % 2]
            if marker:
                speaker = marker[1] or marker[2]
                text = text[marker.end():]
            elif len(turns) == len(examples):
                speaker = turns[i]["speaker"]
            messages.append({
                "speaker": speaker,
                "text": text,
                "translation": example.get("meaning"),
                "reading": example.get("reading"),
            })
        return {"intro": intro, "messages": messages, "separateTranslation": None}

    translated_intro, translated = parse_dialogue(translation)
    # Recover a missing OCR speaker marker only when every surviving marker and
    # each translated sentence boundary agree.
    if language == "en" and 0 < len(turns) < len(translated) and not translated_intro:
        lines = [(sentence, turn["speaker"] if i == 0 else None)
                 for turn in turns for i, sentence in enumerate(sentences(turn["text"]))]
        boundaries = [(j, turn["speaker"] if i == 0 else None)
                      for j, turn in enumerate(translated)
                      for i, _ in enumerate(sentences(turn["text"]))]
        if len(lines) == len(boundaries) and all(
            speaker is None or speaker == boundary for (_, speaker), (_, boundary) in zip(lines, boundaries)
        ):
            groups = [[] for _ in translated]
            for (text, _), (group, _) in zip(lines, boundaries):
                groups[group].append(text)
            turns = [{"speaker": turn["speaker"], "text": " ".join(group)}
                     for turn, group in zip(translated, groups)]
    aligned = not translated_intro and bool(turns) and (
        [turn["speaker"] for turn in turns] == [turn["speaker"] for turn in translated]
    )
    for i, turn in enumerate(turns):
        turn["translation"] = (
            re.sub(r"\s*\n\s*", " ", translated[i]["text"]) if aligned else None
        )
        if language == "zh":
            lines = turn["text"].splitlines()
            turn["text"] = lines[0] if lines else ""
            turn["reading"] = "\n".join(lines[1:])
        elif language == "en":
            turn["text"] = re.sub(
                r"(?<![\uac00-\ud7ff])\s*\n\s*(?![\uac00-\ud7ff])", " ", turn["text"]
            )
    return {"intro": intro, "messages": turns, "separateTranslation": None if aligned else translation}


def example_texts(content):
    # Preserve an intro without reading speaker labels or Korean guide lines.
    return [*spoken_parts(content["intro"]),
            *(text for message in content["messages"] for text in spoken_parts(message["text"]))]


def glossary_entries(words):
    text = re.sub(r"""([가-힣][.!?…)\]”’"']*)\s*/\s*(?=[A-Za-z])""", r"\1\n", words or "")
    text = re.sub(r"\s+/\s+|[•●▪]|\s+·\s+", "\n", text)
    entries = []
    for line in text.splitlines():
        line = re.sub(r"^(?:[-*]\s+|\d+[.)]\s+)", "", line.strip())
        if not line:
            continue
        korean = HANGUL.search(line)
        prefix = line[:korean.start()] if korean else line
        head = prefix.rstrip(" \t:：–—-([{")
        if not re.match(r"[A-Za-z]", head):
            head = ""
        entries.append({"text": head, "suffix": line[len(head):]})
    return entries


def audio_texts(lesson, clip):
    if clip == "expression":
        return expression_spoken_parts(lesson.get("expression"))
    if clip.startswith("expression-"):
        expressions = lesson.get("expressions", [])
        index = int(clip.removeprefix("expression-"))
        return expression_spoken_parts(expressions[index].get("text")) if index < len(expressions) else []
    if clip.startswith(("vocabulary-", "glossary-")):
        kind, index = clip.split("-")
        entries = lesson.get("vocabulary", []) if kind == "vocabulary" else glossary_entries(lesson.get("words"))
        index = int(index)
        return spoken_parts(entries[index]["text"]) if index < len(entries) else []
    content = example_content(lesson)
    if clip == "example":
        return example_texts(content)
    index = int(clip.removeprefix("turn-"))
    messages = content["messages"]
    return spoken_parts(messages[index]["text"]) if index < len(messages) else []


def generation_texts(lesson):
    return dict.fromkeys([
        *audio_texts(lesson, "expression"),
        *example_texts(example_content(lesson)),
        *(text for item in lesson.get("expressions", []) for text in expression_spoken_parts(item.get("text"))),
        *(text for item in lesson.get("vocabulary", []) for text in spoken_parts(item.get("text"))),
        *(text for item in glossary_entries(lesson.get("words")) for text in spoken_parts(item["text"])),
    ])


def audio_key(language, text):
    return hashlib.sha256(f"kokoro-v1-1:{language}:{text}".encode()).hexdigest()


def read_audio(language, texts):
    keys = [audio_key(language, text) for text in texts]
    with read_connection() as connection:
        rows = connection.execute(
            "SELECT clip_key, mp3 FROM lesson_audio WHERE clip_key = ANY(%s)", (keys,),
        ).fetchall()
    clips = dict(rows)
    if all(key in clips for key in keys):
        # LAME emits consecutive MPEG audio frames with identical encoding settings.
        return b"".join(clips[key] for key in keys)


    # Keep each fallback MP3 in one format, including multi-turn examples.
    content = "\n".join(texts)
    fallback_key = hashlib.sha256(f"cloud-standard-v1:{language}:{content}".encode()).hexdigest()
    with read_connection() as connection:
        stored = connection.execute(
            "SELECT mp3 FROM lesson_audio WHERE clip_key = %s", (fallback_key,),
        ).fetchone()
    if stored:
        return stored[0]

    audio = synthesize(language, texts)
    with read_connection() as connection:
        connection.execute(
            "INSERT INTO lesson_audio (clip_key, mp3) VALUES (%s, %s) ON CONFLICT DO NOTHING",
            (fallback_key, audio),
        )
    return audio
