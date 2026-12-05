"""Read the imported expression cards from PostgreSQL."""

from datetime import datetime, timezone

from flask import current_app
from psycopg import Error

from .lessons import LessonsUnavailable
from .postgres import connect


def publication_timestamp(value):
    if not isinstance(value, str):
        return None
    try:
        timestamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return timestamp if timestamp.tzinfo else timestamp.replace(tzinfo=timezone.utc)


def list_page(offset, language):
    if not current_app.config["DATABASE_URL"]:
        raise LessonsUnavailable()

    size = 6 if language == "en" else 10
    try:
        with connect() as connection:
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
    except Error as error:
        current_app.logger.warning("Lesson catalog read failed: %s", type(error).__name__)
        raise LessonsUnavailable() from None

    return {
        "items": [payload for (payload,) in rows[:size]],
        "nextOffset": offset + size if len(rows) > size else None,
    }
