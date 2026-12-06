"""Import the shared lesson feeds into PostgreSQL."""

from time import sleep

import click
import psycopg
import requests
from flask import current_app
from flask.cli import with_appcontext
from psycopg.types.json import Jsonb

from .lesson_catalog import publication_timestamp
from .lessons import LessonNotFound, LessonsUnavailable, page
from .postgres import connect


def store_lesson(connection, language, item):
    source_id = item["id"]
    if item["language"] != language or not isinstance(source_id, (str, int)) or not str(source_id).strip():
        raise LessonsUnavailable("invalid source record")
    external_id = str(source_id)

    source = connection.execute(
        "SELECT lesson_id FROM lesson_sources WHERE source = %s AND external_id = %s",
        (language, external_id),
    ).fetchone()
    title = item["title"] or item["expression"] or external_id
    if source is None:
        lesson_id, = connection.execute(
            "INSERT INTO lessons (target_language, title) VALUES (%s, %s) RETURNING id",
            (language, title),
        ).fetchone()
        connection.execute(
            """
            INSERT INTO lesson_sources (source, external_id, lesson_id)
            VALUES (%s, %s, %s)
            """,
            (language, external_id, lesson_id),
        )
    else:
        lesson_id, = source
        connection.execute("UPDATE lessons SET title = %s WHERE id = %s", (title, lesson_id))

    connection.execute(
        """
        UPDATE lesson_sources
        SET source_url = %s, list_payload = %s, publication_at = %s
        WHERE source = %s AND external_id = %s
        """,
        (item["sourceUrl"], Jsonb({**item, "id": external_id}),
         publication_timestamp(item["date"]), language, external_id),
    )

    for position, expression in enumerate(item["expressions"], start=1):
        expression_id, = connection.execute(
            """
            INSERT INTO expressions (lesson_id, position, text, reading, meaning, usage_note)
            VALUES (%s, %s, %s, %s, %s, %s)
            ON CONFLICT (lesson_id, position) DO UPDATE SET
                text = EXCLUDED.text, reading = EXCLUDED.reading,
                meaning = EXCLUDED.meaning, usage_note = EXCLUDED.usage_note
            RETURNING id
            """,
            (lesson_id, position, expression["text"], expression["reading"],
             expression["meaning"], expression["explanation"]),
        ).fetchone()
        examples = expression["examples"]
        for index, example in enumerate(examples, start=1):
            connection.execute(
                """
                INSERT INTO expression_examples (expression_id, position, sentence, reading, translation)
                VALUES (%s, %s, %s, %s, %s)
                ON CONFLICT (expression_id, position) DO UPDATE SET
                    sentence = EXCLUDED.sentence, reading = EXCLUDED.reading,
                    translation = EXCLUDED.translation
                """,
                (expression_id, index, example["text"], example["reading"], example["meaning"]),
            )
        connection.execute(
            "DELETE FROM expression_examples WHERE expression_id = %s AND position > %s",
            (expression_id, len(examples)),
        )

    connection.execute(
        "DELETE FROM expressions WHERE lesson_id = %s AND position > %s",
        (lesson_id, len(item["expressions"])),
    )
    if item["dialogue"] or item["translation"]:
        # Keep the two source blocks intact. Their speaker boundaries sometimes differ.
        connection.execute(
            """
            INSERT INTO dialogue_lines (lesson_id, position, text, translation)
            VALUES (%s, 1, %s, %s)
            ON CONFLICT (lesson_id, position) DO UPDATE SET
                text = EXCLUDED.text, translation = EXCLUDED.translation
            """,
            (lesson_id, item["dialogue"], item["translation"]),
        )
    else:
        connection.execute("DELETE FROM dialogue_lines WHERE lesson_id = %s", (lesson_id,))


def fetch_page(offset, language):
    for delay in (1, 3, None):
        try:
            return page(offset, language)
        except (LessonsUnavailable, requests.RequestException) as error:
            if delay is None:
                raise LessonsUnavailable(
                    f"feed request failed at offset {offset} ({type(error).__name__})"
                ) from None
            sleep(delay)


def import_language(language):
    offset = 0
    count = 0
    with connect() as connection:
        # Serialize imports for this feed while committing each page independently.
        connection.execute("SELECT pg_advisory_lock(hashtext(%s))", (f"lesson-import:{language}",))
        connection.commit()
        while offset is not None:
            listing = fetch_page(offset, language)
            items = listing["items"]
            next_offset = listing["nextOffset"]
            if next_offset is not None and (not items or not isinstance(next_offset, int) or next_offset <= offset):
                raise LessonsUnavailable(f"invalid pagination at offset {offset}")
            with connection.transaction():
                for item in items:
                    store_lesson(connection, language, item)
            count += len(items)
            offset = next_offset
    return count


@click.command("import-lessons")
@click.option("--language", "languages", type=click.Choice(["en", "ja", "zh"]), multiple=True)
@click.option("--with-audio", is_flag=True, help="Generate pronunciation clips after importing.")
@with_appcontext
def import_lessons(languages, with_audio):
    if not current_app.config["DATABASE_URL"]:
        raise click.ClickException("DATABASE_URL is required.")

    failures = []
    for language in dict.fromkeys(languages or ("en", "ja", "zh")):
        try:
            count = import_language(language)
        except LessonsUnavailable as error:
            click.echo(f"{language}: import stopped ({error}).", err=True)
            failures.append(language)
        except (LessonNotFound, requests.RequestException, psycopg.Error,
                KeyError, TypeError, ValueError, AttributeError) as error:
            click.echo(f"{language}: import stopped ({type(error).__name__}).", err=True)
            failures.append(language)
        else:
            click.echo(f"{language}: imported {count} lessons.")
    if with_audio:
        from .generate_lesson_audio import generate_lesson_audio

        completed = tuple(course for course in (languages or ("en", "ja", "zh")) if course not in failures)
        if completed:
            click.get_current_context().invoke(generate_lesson_audio, language=completed)
    if failures:
        raise click.ClickException(f"Retry failed feeds: {', '.join(failures)}.")
