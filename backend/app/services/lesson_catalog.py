"""Read imported lesson content from PostgreSQL."""

from contextlib import contextmanager
from datetime import datetime, timezone

from flask import current_app
from psycopg import Error

from .lessons import LessonNotFound, LessonsUnavailable
from .postgres import connect


def publication_timestamp(value):
    if not isinstance(value, str):
        return None
    try:
        timestamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return timestamp if timestamp.tzinfo else timestamp.replace(tzinfo=timezone.utc)


@contextmanager
def read_connection():
    if not current_app.config["DATABASE_URL"]:
        raise LessonsUnavailable()

    try:
        with connect() as connection:
            yield connection
    except Error as error:
        current_app.logger.warning("Lesson catalog read failed: %s", type(error).__name__)
        raise LessonsUnavailable() from None


def list_page(offset, language):
    size = 6 if language == "en" else 10
    with read_connection() as connection:
        rows = connection.execute(
            """
            SELECT list_payload
            FROM lesson_sources
            WHERE source = %s AND list_payload IS NOT NULL
            ORDER BY publication_at DESC NULLS LAST, external_id
            LIMIT %s OFFSET %s
            """,
            (language, size + 1, offset),
        ).fetchall()

    return {
        "items": [payload for (payload,) in rows[:size]],
        "nextOffset": offset + size if len(rows) > size else None,
    }


def detail(language, article_id):
    with read_connection() as connection:
        row = connection.execute(
            """
            SELECT list_payload
            FROM lesson_sources
            WHERE source = %s AND external_id = %s AND list_payload IS NOT NULL
            """,
            (language, article_id),
        ).fetchone()
        if row is None and language == "zh" and not article_id.isdigit():
            # Older Chinese links use the Chosun article ID in the source URL.
            row = connection.execute(
                """
                SELECT list_payload
                FROM lesson_sources
                WHERE source = 'zh' AND list_payload IS NOT NULL
                  AND substring(source_url FROM '/([A-Za-z0-9_-]{1,200})/?(?:[?#].*)?$') = %s
                ORDER BY publication_at DESC NULLS LAST, external_id
                LIMIT 1
                """,
                (article_id,),
            ).fetchone()
    if row is None:
        raise LessonNotFound()
    return row[0]
