"""Read-only adapter for the configured, shared lesson scraper."""
from urllib.parse import quote, urlparse
from datetime import date
import re
import statistics

import requests
from flask import current_app

HANGUL = re.compile(r"[\u1100-\u11ff\u3130-\u318f\ua960-\ua97f\uac00-\ud7ff\uffa0-\uffdc]")
SPEAKER = re.compile(
    r"^\s*(?:\[([AB])\]\s*|([AB])(?:\s*[:：.)]\s*|[ \t]+-\s+|[ \t]+|(?=[가-힣ぁ-んァ-ヶ一-龯])|$))(.*)$"
)


class LessonsUnavailable(Exception):
    pass


class LessonNotFound(Exception):
    pass


def safe_url(value):
    if not isinstance(value, str):
        return None
    parsed = urlparse(value)
    if parsed.scheme == "https" and parsed.hostname and (parsed.hostname == "chosun.com" or parsed.hostname.endswith(".chosun.com")) and not parsed.username:
        return value
    return None


def safe_image_url(value):
    if safe_url(value):
        return value
    if not isinstance(value, str):
        return None
    parsed = urlparse(value)
    if parsed.scheme == "https" and parsed.hostname == "cloudfront-ap-northeast-1.images.arcpublishing.com" and parsed.path.startswith("/chosun/") and not parsed.username:
        return value
    return None


def publication_date(record, article):
    value = record.get("issue_date")
    match = re.search(r"/national/nie/english/(\d{4})/(\d{2})/(\d{2})/", str(article.get("url") or ""))
    if match:
        value = "-".join(match.groups())
    if isinstance(value, str):
        try:
            return date.fromisoformat(value).isoformat()
        except ValueError:
            pass
    return article.get("published_at")


def _is_noise_region(text):
    stripped = (text or "").strip()
    return not stripped or not any(ch.isalnum() for ch in stripped)


def _rows_from_regions(regions):
    valid = []
    for region in regions:
        if not isinstance(region, dict):
            continue
        text = region.get("text")
        bbox = region.get("bounding_box") or {}
        if not isinstance(text, str) or _is_noise_region(text):
            continue
        x, y = bbox.get("x"), bbox.get("y")
        width, height = bbox.get("width"), bbox.get("height")
        if not all(isinstance(v, (int, float)) for v in (x, y, width, height)) or height <= 0:
            return None
        valid.append({
            "text": text.strip(),
            "x": x,
            "y": y,
            "h": height,
            "cy": y + height / 2,
        })
    if not valid:
        return []
    valid.sort(key=lambda item: (item["cy"], item["x"]))
    rows = []
    for item in valid:
        if rows and abs(item["cy"] - rows[-1]["cy"]) <= 0.55 * max(item["h"], rows[-1]["h"]):
            row = rows[-1]
            row["items"].append(item)
            row["top"] = min(row["top"], item["y"])
            row["bottom"] = max(row["bottom"], item["y"] + item["h"])
            row["h"] = row["bottom"] - row["top"]
            row["cy"] = (row["top"] + row["bottom"]) / 2
        else:
            rows.append({
                "items": [item],
                "top": item["y"],
                "bottom": item["y"] + item["h"],
                "h": item["h"],
                "cy": item["cy"],
            })
    return [
        {
            "text": " ".join(i["text"] for i in sorted(row["items"], key=lambda i: i["x"])),
            "top": row["top"],
            "bottom": row["bottom"],
            "h": row["h"],
        }
        for row in rows
    ]


def _parse_turns(text):
    intro, turns = [], []
    for line in (text or "").splitlines():
        marker = SPEAKER.match(line)
        if marker:
            turns.append({"speaker": marker[1] or marker[2], "text": marker[3].strip()})
        elif turns:
            turns[-1]["text"] = f"{turns[-1]['text']}\n{line}".strip()
        elif line.strip():
            intro.append(line.strip())
    return "\n".join(intro), turns


def _recover_bilingual_dialogue(fields, ocr, dialogue, translation):
    regions = (ocr or {}).get("regions")
    if not isinstance(regions, list) or not regions:
        return dialogue, translation

    def indices(name):
        value = fields.get(name)
        raw = value.get("region_indices") if isinstance(value, dict) else None
        if not isinstance(raw, list):
            return []
        return sorted(i for i in raw if isinstance(i, int) and 0 <= i < len(regions))

    dialogue_idx = indices("english_dialogue")
    translation_idx = indices("korean_dialogue_translation")
    explanation_idx = (
        indices("korean_explanation")
        or indices("korean_meaning")
        or indices("expression")
    )
    trailing_idx = indices("vocabulary_notes") or indices("source_credit")

    if not dialogue and explanation_idx and (translation_idx or trailing_idx):
        start = max(explanation_idx) + 1
        stop = min(translation_idx or trailing_idx)
        candidates = []
        for idx in range(start, stop):
            region = regions[idx] if isinstance(regions[idx], dict) else {}
            text = (region.get("text") or "").strip()
            if _is_noise_region(text):
                continue
            if HANGUL.search(text):
                break
            if any("A" <= ch <= "Z" or "a" <= ch <= "z" for ch in text):
                candidates.append(idx)
        rows = _rows_from_regions([regions[i] for i in candidates])
        if rows and any(SPEAKER.match(row["text"]) for row in rows):
            dialogue_idx = candidates
            dialogue = "\n".join(row["text"] for row in rows)

    if not translation and dialogue_idx and trailing_idx:
        start = max(dialogue_idx) + 1
        stop = min(trailing_idx)
        candidates = [
            idx for idx in range(start, stop)
            if isinstance(regions[idx], dict) and not _is_noise_region(regions[idx].get("text"))
        ]
        rows = _rows_from_regions([regions[i] for i in candidates])
        if (
            rows
            and any(HANGUL.search(row["text"]) for row in rows)
            and sum(1 for row in rows if SPEAKER.match(row["text"])) >= 2
        ):
            translation = "\n".join(row["text"] for row in rows)

    if dialogue and dialogue_idx:
        rows = _rows_from_regions([regions[i] for i in dialogue_idx])
        if rows:
            median_h = statistics.median(row["h"] for row in rows)
            blocks = []
            for row in rows:
                marker = SPEAKER.match(row["text"])
                gap = (row["top"] - blocks[-1]["bottom"]) if blocks else 0
                if not blocks or marker or gap >= 0.45 * median_h:
                    speaker = (marker[1] or marker[2]) if marker else None
                    body = marker[3].strip() if marker else row["text"]
                    blocks.append({
                        "speaker": speaker,
                        "lines": [body] if body else [],
                        "bottom": row["bottom"],
                    })
                else:
                    blocks[-1]["lines"].append(row["text"])
                    blocks[-1]["bottom"] = max(blocks[-1]["bottom"], row["bottom"])

            if any(block["speaker"] is None for block in blocks):
                ko_intro, ko_turns = _parse_turns(translation)
                if (
                    not ko_intro
                    and len(blocks) == len(ko_turns)
                    and all(
                        block["speaker"] is None or block["speaker"] == ko_turn["speaker"]
                        for block, ko_turn in zip(blocks, ko_turns)
                    )
                ):
                    for block, ko_turn in zip(blocks, ko_turns):
                        block["speaker"] = ko_turn["speaker"]
                elif len(blocks) >= 2 and any(block["speaker"] for block in blocks):
                    for idx, block in enumerate(blocks):
                        if block["speaker"] is None:
                            prev_s = blocks[idx - 1]["speaker"] if idx > 0 else None
                            next_s = blocks[idx + 1]["speaker"] if idx + 1 < len(blocks) else None
                            if prev_s == "A" and next_s in (None, "A"):
                                block["speaker"] = "B"
                            elif prev_s == "B" and next_s in (None, "B"):
                                block["speaker"] = "A"
                if all(block["speaker"] in ("A", "B") for block in blocks):
                    dialogue = "\n".join(
                        f"{block['speaker']} {' '.join(block['lines'])}".strip()
                        for block in blocks
                    )

    return dialogue, translation


def normalize(record):
    payload = record.get("payload") or {}
    article = payload.get("article") or {}
    lesson = payload.get("lesson") or {}
    fields = lesson.get("fields") or {}
    sections = {section.get("key"): section.get("text")
                for section in (payload.get("content") or {}).get("sections", [])
                if isinstance(section, dict)}
    def field(name):
        value = fields.get(name) or {}
        text = value.get("text")
        if isinstance(text, str) and text.strip():
            return text
        fallback = sections.get(name)
        return fallback if isinstance(fallback, str) and fallback.strip() else None
    dialogue, translation = _recover_bilingual_dialogue(
        fields,
        payload.get("ocr"),
        field("english_dialogue"),
        field("korean_dialogue_translation"),
    )
    expression = field("expression")
    meaning = field("korean_meaning")
    explanation = field("korean_explanation")
    return {
        "id": record["id"], "language": "en", "reading": None, "title": article.get("title"),
        "date": publication_date(record, article), "sourceUrl": safe_url(article.get("url")),
        "imageUrl": safe_image_url((payload.get("lesson_image") or {}).get("url")),
        "expression": expression, "meaning": meaning,
        "explanation": explanation, "dialogue": dialogue,
        "translation": translation, "words": field("vocabulary_notes"),
        "expressions": [{"text": expression, "reading": None, "meaning": meaning, "explanation": explanation, "examples": []}] if expression else [],
        "vocabulary": [], "notes": [],
        "partial": (payload.get("processing") or {}).get("status") == "partial",
    }


def fetch(language, path, params=None):
    key = {"en": "ENGLISH", "ja": "JAPANESE", "zh": "CHINESE"}[language]
    base = current_app.config.get(key + "_SCRAPER_API_URL") or (current_app.config.get("SCRAPER_API_URL") if language == "en" else "")
    if not base:
        raise LessonsUnavailable()
    parsed = urlparse(base)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname or parsed.username or parsed.query or parsed.fragment or parsed.path not in {"", "/"}:
        raise LessonsUnavailable()
    token = current_app.config.get(key + "_SCRAPER_API_TOKEN") or (current_app.config.get("SCRAPER_API_TOKEN") if language == "en" else "")
    response = requests.get(base.rstrip("/") + path, params=params,
                            headers={"Authorization": f"Bearer {token}"} if token else {},
                            timeout=(3, 15), allow_redirects=False)
    if response.status_code == 404:
        raise LessonNotFound()
    if response.status_code != 200:
        raise LessonsUnavailable()
    return response.json()


def detail(language, article_id):
    if language == "zh":
        from .chinese_lessons import detail as chinese_detail
        return chinese_detail(article_id)
    path = "/api/v1/articles/" if language == "en" else "/api/articles/"
    record = fetch(language, path + quote(article_id, safe=""))
    if record["id"] != article_id:
        raise LessonsUnavailable()
    if language == "ja":
        from .japanese_lessons import normalize as normalize_japanese
        if record.get("status") != "ready":
            raise LessonNotFound()
        return normalize_japanese(record)
    return normalize(record)


def page(offset, language="en"):
    if language == "zh":
        from .chinese_lessons import page as chinese_page
        return chinese_page(offset)
    if language == "ja":
        from .japanese_lessons import page as japanese_page
        return japanese_page(offset)
    # The generic /api/v1/articles feed sorts by import time. The scraper's
    # saved series feed paginates by publication date and includes lesson fields.
    try:
        listing = fetch("en", "/_dev/test-site/series/saved", {"limit": 6, "offset": offset})
    except LessonNotFound as exc:
        raise LessonsUnavailable() from exc
    items = [normalize({"id": record["id"], "issue_date": record.get("issue_date"), "payload": {
        "article": record.get("article"), "lesson": record.get("lesson"),
        "lesson_image": record.get("lesson_image"),
        "ocr": record.get("ocr"), "content": record.get("content"),
        "processing": {"status": record.get("processing_status")},
    }}) for record in listing["items"]]
    return {"items": items, "nextOffset": listing["next_offset"]}
