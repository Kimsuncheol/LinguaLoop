import re
import requests
from flask import Blueprint, Response, jsonify, request, session
from ..services.lesson_audio import audio_text, read_audio
from ..services.lesson_catalog import detail, list_page
from ..services.lessons import LessonNotFound, LessonsUnavailable

lessons = Blueprint("lessons", __name__)


def unavailable(operation):
    try:
        return jsonify(operation())
    except LessonNotFound:
        return jsonify(error="lesson_not_found"), 404
    except (LessonsUnavailable, requests.RequestException, ValueError, KeyError, TypeError, AttributeError):
        return jsonify(error="lessons_unavailable"), 503


@lessons.get("/lessons")
def list_lessons():
    if "user" not in session:
        return jsonify(error="unauthenticated"), 401
    language = request.args.get("language", "en")
    if language not in {"en", "ja", "zh"}:
        return jsonify(error="invalid_language"), 400
    try:
        offset = int(request.args.get("offset", "0"))
        if not 0 <= offset <= 100000:
            raise ValueError()
    except ValueError:
        return jsonify(error="invalid_offset"), 400
    return unavailable(lambda: list_page(offset, language))


@lessons.get("/lessons/<language>/<article_id>")
def lesson_detail(language, article_id):
    if "user" not in session:
        return jsonify(error="unauthenticated"), 401
    if language not in {"en", "ja", "zh"}:
        return jsonify(error="invalid_language"), 400
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,200}", article_id):
        return jsonify(error="invalid_lesson_id"), 400
    return unavailable(lambda: detail(language, article_id))


@lessons.get("/lessons/<language>/<article_id>/audio/<clip>")
def lesson_audio(language, article_id, clip):
    if "user" not in session:
        return jsonify(error="unauthenticated"), 401
    if language not in {"en", "ja", "zh"}:
        return jsonify(error="invalid_language"), 400
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,200}", article_id):
        return jsonify(error="invalid_lesson_id"), 400
    if clip not in {"expression", "example"}:
        return jsonify(error="invalid_audio_clip"), 400

    try:
        text = audio_text(detail(language, article_id), clip)
        audio = read_audio(language, text) if text else None
    except LessonNotFound:
        return jsonify(error="lesson_not_found"), 404
    except LessonsUnavailable:
        return jsonify(error="lessons_unavailable"), 503
    if not audio:
        return jsonify(error="audio_unavailable"), 404
    return Response(audio, mimetype="audio/mpeg")
