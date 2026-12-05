"""PostgreSQL account persistence and migration from Firestore."""

from pathlib import Path

import click
import psycopg
from flask import current_app


LOGIN_UPSERT = """
    INSERT INTO users (provider_user_id, display_name, last_login_at)
    VALUES (%s, %s, now())
    ON CONFLICT (provider_user_id) DO UPDATE
    SET display_name = EXCLUDED.display_name, last_login_at = EXCLUDED.last_login_at
"""

IMPORT_UPSERT = """
    INSERT INTO users (provider_user_id, display_name, last_login_at)
    VALUES (%s, %s, %s)
    ON CONFLICT (provider_user_id) DO UPDATE
    SET display_name = EXCLUDED.display_name, last_login_at = EXCLUDED.last_login_at
    WHERE users.last_login_at IS NULL OR users.last_login_at < EXCLUDED.last_login_at
"""


def connect():
    return psycopg.connect(
        current_app.config["DATABASE_URL"],
        connect_timeout=5,
        options="-c statement_timeout=10000 -c lock_timeout=5000",
    )


def save_user(user):
    with connect() as connection:
        connection.execute(LOGIN_UPSERT, (user["id"], user["name"]))


@click.command("init-postgres")
@click.option("--import-firestore", is_flag=True, help="Import existing account profiles.")
def init_postgres(import_firestore):
    if not current_app.config["DATABASE_URL"]:
        raise click.ClickException("DATABASE_URL is required.")

    try:
        with connect() as connection:
            schema = Path(__file__).with_name("postgres_schema.sql").read_text(encoding="utf-8")
            connection.execute(schema)
            if import_firestore:
                from .firebase import get_db

                count = 0
                for document in get_db().collection("users").stream(timeout=60):
                    profile = document.to_dict()
                    connection.execute(
                        IMPORT_UPSERT,
                        (document.id, profile.get("name", "Learner"), profile.get("last_login_at")),
                    )
                    count += 1
    except psycopg.Error as error:
        raise click.ClickException(f"PostgreSQL setup failed ({type(error).__name__}).") from None

    click.echo("PostgreSQL schema is ready.")
    if import_firestore:
        click.echo(f"Processed {count} Firestore account profiles.")
