"""Store review bookmarks for the authenticated account."""

from .lesson_catalog import read_connection
from .lessons import LessonNotFound, LessonsUnavailable


def list_saved(account_id):
    with read_connection() as connection:
        rows = connection.execute(
            """
            SELECT s.source, s.external_id,
                   COALESCE(NULLIF(s.list_payload->>'expression', ''), s.list_payload->>'title'),
                   s.list_payload->>'meaning'
            FROM review_expressions AS r
            JOIN users AS u ON u.id = r.user_id
            JOIN lesson_sources AS s ON s.source = r.source AND s.external_id = r.external_id
            WHERE u.provider_user_id = %s AND s.list_payload IS NOT NULL
            ORDER BY r.saved_at DESC, s.source, s.external_id
            """,
            (account_id,),
        ).fetchall()
    return [{"language": language, "id": lesson_id, "expression": expression, "meaning": meaning}
            for language, lesson_id, expression, meaning in rows]


def set_saved(account_id, language, lesson_id, saved):
    with read_connection() as connection:
        account = connection.execute(
            "SELECT id FROM users WHERE provider_user_id = %s", (account_id,)
        ).fetchone()
        if account is None:
            raise LessonsUnavailable()
        params = (account[0], language, lesson_id)
        if not saved:
            connection.execute(
                "DELETE FROM review_expressions WHERE user_id = %s AND source = %s AND external_id = %s",
                params,
            )
            return

        cursor = connection.execute(
            """
            INSERT INTO review_expressions (user_id, source, external_id)
            SELECT %s, source, external_id FROM lesson_sources
            WHERE source = %s AND external_id = %s AND list_payload IS NOT NULL
            ON CONFLICT DO NOTHING
            RETURNING external_id
            """,
            params,
        )
        if cursor.fetchone() is None and connection.execute(
            "SELECT 1 FROM lesson_sources WHERE source = %s AND external_id = %s AND list_payload IS NOT NULL",
            (language, lesson_id),
        ).fetchone() is None:
            raise LessonNotFound()
