"""Read imported vocabulary tracks/entries and manage user study progress and review bookmarks."""

from __future__ import annotations

import re
from contextlib import contextmanager

from flask import current_app
from psycopg import Error

from .lesson_audio import expression_spoken_parts, spoken_parts
from .postgres import connect

SUPPORTED_TRACKS = frozenset({"csat", "csat-idioms", "ielts", "jlpt", "toefl", "toeic"})
VOCAB_CLIP = re.compile(r"(?:headword|example-[0-9]{1,3})")

USER_VOCAB_TABLES_SQL = """
CREATE TABLE IF NOT EXISTS vocab_progress (
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    track text NOT NULL,
    external_id text NOT NULL,
    completed_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, track, external_id),
    FOREIGN KEY (track, external_id) REFERENCES vocab_entries (track, external_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS review_vocab (
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    track text NOT NULL,
    external_id text NOT NULL,
    saved_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, track, external_id),
    FOREIGN KEY (track, external_id) REFERENCES vocab_entries (track, external_id) ON DELETE CASCADE
);
"""

_user_vocab_tables_ready = False


class VocabNotFound(Exception):
    """Raised when a requested vocabulary entry does not exist."""


class VocabUnavailable(Exception):
    """Raised when the vocabulary database is unconfigured or unreachable."""


@contextmanager
def read_vocab_connection():
    if not current_app.config.get("DATABASE_URL"):
        raise VocabUnavailable()
    try:
        with connect() as connection:
            yield connection
    except Error as error:
        current_app.logger.warning("Vocabulary database operation failed: %s", type(error).__name__)
        raise VocabUnavailable() from None


def ensure_user_vocab_tables(connection) -> None:
    global _user_vocab_tables_ready
    if _user_vocab_tables_ready:
        return
    connection.execute(USER_VOCAB_TABLES_SQL)
    _user_vocab_tables_ready = True


def _serialize_entry(track: str, row: tuple) -> dict:
    return {
        "id": row[0],
        "track": track,
        "language": row[1],
        "level": row[2],
        "headword": row[3],
        "reading": row[4],
        "ipa": row[5],
        "pos": row[6],
        "meaningKo": row[7],
        "meaningEn": row[8],
        "detail": row[9] if isinstance(row[9], dict) else {},
    }


def list_tracks() -> list[dict]:
    with read_vocab_connection() as connection:
        rows = connection.execute(
            """
            SELECT slug, title_ko, language, entry_count, levels, updated_at
            FROM vocab_tracks
            ORDER BY slug
            """
        ).fetchall()

    return [
        {
            "track": row[0],
            "titleKo": row[1],
            "language": row[2],
            "count": row[3],
            "levels": row[4],
            "updatedAt": row[5].isoformat() if row[5] else None,
        }
        for row in rows
    ]


def _escape_like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def list_entries(
    track: str,
    level: str | None = None,
    query: str | None = None,
    offset: int = 0,
    limit: int = 24,
) -> dict:
    conditions = ["track = %s"]
    params: list = [track]

    if level:
        conditions.append("level = %s")
        params.append(level)

    if query:
        pattern = f"%{_escape_like(query)}%"
        conditions.append(
            "(headword ILIKE %s ESCAPE '\\' OR reading ILIKE %s ESCAPE '\\' "
            "OR meaning_ko ILIKE %s ESCAPE '\\' OR meaning_en ILIKE %s ESCAPE '\\')"
        )
        params.extend([pattern, pattern, pattern, pattern])

    where_sql = " AND ".join(conditions)
    params.extend([limit + 1, offset])

    with read_vocab_connection() as connection:
        rows = connection.execute(
            f"""
            SELECT external_id, language, level, headword, reading, ipa, pos,
                   meaning_ko, meaning_en, payload
            FROM vocab_entries
            WHERE {where_sql}
            ORDER BY sort_order
            LIMIT %s OFFSET %s
            """,
            tuple(params),
        ).fetchall()

    return {
        "items": [_serialize_entry(track, row) for row in rows[:limit]],
        "nextOffset": offset + limit if len(rows) > limit else None,
    }


def get_entry(track: str, external_id: str) -> dict:
    with read_vocab_connection() as connection:
        row = connection.execute(
            """
            SELECT external_id, language, level, headword, reading, ipa, pos,
                   meaning_ko, meaning_en, payload
            FROM vocab_entries
            WHERE track = %s AND external_id = %s
            """,
            (track, external_id),
        ).fetchone()

    if row is None:
        raise VocabNotFound()
    return _serialize_entry(track, row)


def extract_example_texts(entry: dict) -> list[str]:
    """Extract ordered original-language example sentences matching the detail UI."""
    detail = entry.get("detail") if isinstance(entry.get("detail"), dict) else {}
    track = entry.get("track")
    results: list[str] = []

    if track == "jlpt":
        text = (detail.get("example_ja") or "").strip()
        if text:
            results.append(text)
        return results

    if track == "csat-idioms":
        text = (detail.get("example_en") or "").strip()
        if text:
            results.append(text)
        return results

    if track == "ielts":
        ko_examples = detail.get("examples_ko")
        source_list = ko_examples if isinstance(ko_examples, list) and ko_examples else detail.get("examples")
        if isinstance(source_list, list):
            for item in source_list:
                if isinstance(item, dict):
                    text = (item.get("en") or "").strip()
                    if text and text not in results:
                        results.append(text)
        return results

    # csat, toeic, toefl (dasi-public senses format)
    senses = detail.get("senses")
    if isinstance(senses, list):
        for sense in senses:
            if not isinstance(sense, dict):
                continue
            examples = sense.get("examples")
            if not isinstance(examples, list):
                continue
            for item in examples:
                if isinstance(item, dict):
                    text = (item.get("target") or "").strip()
                    if text and text not in results:
                        results.append(text)
    return results


def vocab_audio_texts(entry: dict, clip: str) -> list[str]:
    if clip == "headword":
        return expression_spoken_parts(entry.get("headword"))
    if clip.startswith("example-"):
        index = int(clip.removeprefix("example-"))
        examples = extract_example_texts(entry)
        return spoken_parts(examples[index]) if index < len(examples) else []
    return []


def vocab_study_status(account_id: str, track: str, external_id: str, complete: bool = False) -> dict:
    with read_vocab_connection() as connection:
        ensure_user_vocab_tables(connection)
        row = connection.execute(
            """
            SELECT u.id, p.completed_at IS NOT NULL
            FROM users AS u
            JOIN vocab_entries AS e ON e.track = %s AND e.external_id = %s
            LEFT JOIN vocab_progress AS p
              ON p.user_id = u.id AND p.track = e.track AND p.external_id = e.external_id
            WHERE u.provider_user_id = %s
            """,
            (track, external_id, account_id),
        ).fetchone()
        if row is None:
            if connection.execute(
                "SELECT 1 FROM users WHERE provider_user_id = %s",
                (account_id,),
            ).fetchone() is None:
                raise VocabUnavailable()
            raise VocabNotFound()

        user_id, studied = row
        completed = added = False
        if complete and not studied:
            completed = (
                connection.execute(
                    """
                    INSERT INTO vocab_progress (user_id, track, external_id, completed_at)
                    VALUES (%s, %s, %s, now())
                    ON CONFLICT (user_id, track, external_id) DO NOTHING
                    """,
                    (user_id, track, external_id),
                ).rowcount
                == 1
            )
        if complete:
            added = (
                connection.execute(
                    """
                    INSERT INTO review_vocab (user_id, track, external_id)
                    VALUES (%s, %s, %s)
                    ON CONFLICT DO NOTHING
                    """,
                    (user_id, track, external_id),
                ).rowcount
                == 1
            )
        return {
            "studied": bool(studied or complete),
            **({"showStudied": bool(completed or added)} if complete else {}),
        }


def list_saved_vocab(account_id: str) -> list[dict]:
    with read_vocab_connection() as connection:
        ensure_user_vocab_tables(connection)
        rows = connection.execute(
            """
            SELECT e.track, e.external_id, e.language, e.level, e.headword,
                   e.reading, e.ipa, e.pos, e.meaning_ko, e.meaning_en
            FROM review_vocab AS r
            JOIN users AS u ON u.id = r.user_id
            JOIN vocab_entries AS e ON e.track = r.track AND e.external_id = r.external_id
            WHERE u.provider_user_id = %s
            ORDER BY r.saved_at DESC, e.track, e.external_id
            """,
            (account_id,),
        ).fetchall()

    return [
        {
            "track": row[0],
            "id": row[1],
            "language": row[2],
            "level": row[3],
            "headword": row[4],
            "reading": row[5],
            "ipa": row[6],
            "pos": row[7],
            "meaningKo": row[8],
            "meaningEn": row[9],
        }
        for row in rows
    ]


def set_saved_vocab(account_id: str, track: str, external_id: str, saved: bool) -> None:
    with read_vocab_connection() as connection:
        ensure_user_vocab_tables(connection)
        account = connection.execute(
            "SELECT id FROM users WHERE provider_user_id = %s",
            (account_id,),
        ).fetchone()
        if account is None:
            raise VocabUnavailable()
        params = (account[0], track, external_id)
        if not saved:
            connection.execute(
                "DELETE FROM review_vocab WHERE user_id = %s AND track = %s AND external_id = %s",
                params,
            )
            return

        cursor = connection.execute(
            """
            INSERT INTO review_vocab (user_id, track, external_id)
            SELECT %s, track, external_id
            FROM vocab_entries
            WHERE track = %s AND external_id = %s
            ON CONFLICT DO NOTHING
            RETURNING external_id
            """,
            params,
        )
        if cursor.fetchone() is None and connection.execute(
            "SELECT 1 FROM vocab_entries WHERE track = %s AND external_id = %s",
            (track, external_id),
        ).fetchone() is None:
            raise VocabNotFound()
