"""Synthesize catalog text when a pre-generated lesson clip is missing."""

import base64
from time import monotonic

import google.auth
from google.auth.exceptions import GoogleAuthError
from google.auth.transport.requests import AuthorizedSession
import requests
from flask import current_app

from .lessons import LessonsUnavailable

VOICES = {
    "en": ("en-US", "en-US-Standard-C"),
    "ja": ("ja-JP", "ja-JP-Standard-A"),
    "zh": ("cmn-CN", "cmn-CN-Standard-A"),
}
SYNTHESIS_URL = "https://texttospeech.googleapis.com/v1/text:synthesize"


def batches(texts):
    batch = []
    size = 0
    for text in texts:
        length = len(text.encode("utf-8")) + 1
        if size + length > 5000 and batch:
            yield "\n".join(batch)
            batch = []
            size = 0
        batch.append(text)
        size += length
    if batch:
        yield "\n".join(batch)


def synthesize(language, texts):
    locale, voice = VOICES[language]
    deadline = monotonic() + 25
    try:
        credentials, _ = google.auth.default(scopes=["https://www.googleapis.com/auth/cloud-platform"])
        with AuthorizedSession(credentials, refresh_timeout=5) as client:
            clips = []
            for text in batches(texts):
                remaining = deadline - monotonic()
                if remaining <= 0:
                    raise requests.Timeout()
                response = client.post(
                    SYNTHESIS_URL,
                    json={
                        "input": {"text": text},
                        "voice": {"languageCode": locale, "name": voice},
                        "audioConfig": {"audioEncoding": "MP3", "sampleRateHertz": 24000},
                    },
                    timeout=(3, min(12, remaining)),
                    max_allowed_time=remaining,
                    allow_redirects=False,
                )
                response.raise_for_status()
                audio = base64.b64decode(response.json()["audioContent"], validate=True)
                if not audio:
                    raise ValueError("Empty audio")
                clips.append(audio)
        return b"".join(clips)
    except (GoogleAuthError, requests.RequestException, ValueError, KeyError, TypeError) as error:
        current_app.logger.warning("Lesson speech synthesis failed: %s", type(error).__name__)
        raise LessonsUnavailable() from None
