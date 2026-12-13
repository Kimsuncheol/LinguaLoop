"""Track completion for a learner and catalog lesson."""

from .lesson_catalog import read_connection
from .lessons import LessonNotFound, LessonsUnavailable


def study_status(account_id, language, article_id, complete=False):
    with read_connection() as connection:
        row = connection.execute(
            """
            SELECT u.id, s.lesson_id, p.completed_at IS NOT NULL
            FROM users AS u
            JOIN lesson_sources AS s ON s.source = %s AND s.external_id = %s
            LEFT JOIN lesson_progress AS p ON p.user_id = u.id AND p.lesson_id = s.lesson_id
            WHERE u.provider_user_id = %s AND s.list_payload IS NOT NULL
            """,
            (language, article_id, account_id),
        ).fetchone()
        if row is None:
            if connection.execute(
                "SELECT 1 FROM users WHERE provider_user_id = %s", (account_id,)
            ).fetchone() is None:
                raise LessonsUnavailable()
            raise LessonNotFound()
        user_id, lesson_id, studied = row
        completed = added = False
        if complete and not studied:
            completed = connection.execute(
                """
                INSERT INTO lesson_progress (user_id, lesson_id, completed_at)
                VALUES (%s, %s, now())
                ON CONFLICT (user_id, lesson_id) DO UPDATE SET completed_at = EXCLUDED.completed_at
                WHERE lesson_progress.completed_at IS NULL
                """,
                (user_id, lesson_id),
            ).rowcount == 1
        if complete:
            added = connection.execute(
                """
                INSERT INTO review_expressions (user_id, source, external_id)
                VALUES (%s, %s, %s)
                ON CONFLICT DO NOTHING
                """,
                (user_id, language, article_id),
            ).rowcount == 1
        return {"studied": studied or complete, **({"showStudied": completed or added} if complete else {})}
