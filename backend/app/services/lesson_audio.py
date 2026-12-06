"""Select original lesson text and look up its pregenerated audio."""

import hashlib
import re

from .lesson_catalog import read_connection

# Ignore OCR content that might accidentally mix a Korean guide into source text.
HANGUL = re.compile(r"[\u1100-\u11ff\u3130-\u318f\ua960-\ua97f\uac00-\ud7ff\uffa0-\uffdc]")
SPEAKER = re.compile(r"(?m)^\s*(?:\[[AB]\]|[AB]\s*[:：.)])\s*")


def speakable(text):
    return (
        isinstance(text, str) and 0 < len(text.strip()) <= 600
        and not HANGUL.search(text) and any(char.isalpha() for char in text)
    )


def audio_text(lesson, clip):
    if clip == "expression":
        value = lesson.get("expression")
    elif lesson["language"] == "en":
        turns = SPEAKER.split(lesson.get("dialogue") or "")
        value = next((line for turn in turns for line in turn.splitlines() if speakable(line)), None)
    else:
        value = next(
            (example["text"] for expression in lesson.get("expressions", [])
             for example in expression.get("examples", []) if speakable(example.get("text"))),
            None,
        )
    return " ".join(value.split()) if speakable(value) else None


def audio_key(language, text):
    return hashlib.sha256(f"kokoro-v1-1:{language}:{text}".encode()).hexdigest()


def read_audio(language, text):
    with read_connection() as connection:
        row = connection.execute(
            "SELECT mp3 FROM lesson_audio WHERE clip_key = %s", (audio_key(language, text),),
        ).fetchone()
    return row[0] if row else None
