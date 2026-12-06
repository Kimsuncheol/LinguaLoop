"""Backfill original-language pronunciation clips outside the request path."""

from array import array
from sys import byteorder

import click
from flask.cli import with_appcontext

from .lesson_audio import audio_key, audio_text
from .postgres import connect

VOICES = {
    "en": ("a", "af_heart"),
    "ja": ("j", "jf_alpha"),
    "zh": ("z", "zf_xiaoxiao"),
}


def synthesize(pipeline, voice, text):
    import lameenc

    encoder = lameenc.Encoder()
    encoder.set_in_sample_rate(24000)
    encoder.set_channels(1)
    encoder.set_bit_rate(48)
    chunks = []
    for result in pipeline(text, voice=voice):
        if result.audio is None or not result.audio.numel():
            continue
        pcm = array("h", (result.audio.clamp(-1, 1) * 32767).short().tolist())
        if byteorder != "little":
            pcm.byteswap()
        chunks.append(encoder.encode(pcm.tobytes()))
    if not chunks:
        raise ValueError("The model returned no audio.")
    return b"".join(chunks) + encoder.flush()


@click.command("generate-lesson-audio")
@click.option("--language", type=click.Choice(VOICES), multiple=True)
@click.option("--limit", type=click.IntRange(min=1), help="Maximum new clips per language.")
@with_appcontext
def generate_lesson_audio(language, limit):
    try:
        from kokoro import KPipeline
        import torch
    except ImportError:
        raise click.ClickException("Install requirements-audio.txt in the audio environment.") from None

    torch.set_num_threads(2)
    for course in dict.fromkeys(language or VOICES):
        model_language, voice = VOICES[course]
        pipeline = None
        cursor_date, cursor_id = "infinity", ""
        written = 0
        with connect() as connection:
            while limit is None or written < limit:
                rows = connection.execute(
                    """
                    SELECT COALESCE(publication_at, '-infinity')::text, external_id, list_payload
                    FROM lesson_sources
                    WHERE source = %s AND list_payload IS NOT NULL
                      AND (COALESCE(publication_at, '-infinity'), external_id) < (%s::timestamptz, %s)
                    ORDER BY COALESCE(publication_at, '-infinity') DESC, external_id DESC
                    LIMIT 50
                    """,
                    (course, cursor_date, cursor_id),
                ).fetchall()
                connection.commit()
                if not rows:
                    break
                for cursor_date, cursor_id, lesson in rows:
                    for clip in ("expression", "example"):
                        if limit is not None and written >= limit:
                            break
                        text = audio_text(lesson, clip)
                        if text is None:
                            continue
                        key = audio_key(course, text)
                        exists = connection.execute(
                            "SELECT 1 FROM lesson_audio WHERE clip_key = %s", (key,),
                        ).fetchone()
                        connection.commit()
                        if exists:
                            continue
                        if pipeline is None:
                            pipeline = KPipeline(
                                lang_code=model_language, repo_id="hexgrad/Kokoro-82M", device="cpu",
                            )
                        audio = synthesize(pipeline, voice, text)
                        inserted = connection.execute(
                            "INSERT INTO lesson_audio VALUES (%s, %s) ON CONFLICT DO NOTHING",
                            (key, audio),
                        ).rowcount
                        connection.commit()
                        written += inserted
                    if limit is not None and written >= limit:
                        break
        click.echo(f"{course}: generated {written} clips.")
