import re
import requests
from flask import Blueprint, Response, jsonify, request, session
from ..services.lesson_audio import CLIP, audio_texts, example_content, glossary_entries, read_audio
from ..services.lesson_catalog import detail, list_page
from ..services.review import list_saved, set_saved
from ..services.lessons import LessonNotFound, LessonsUnavailable

from ..services.study_progress import study_status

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
    def lesson_with_examples():
        lesson = detail(language, article_id)
        if lesson.get("words"):
            lesson = {**lesson, "glossaryEntries": glossary_entries(lesson["words"])}
        if lesson.get("dialogue") or lesson.get("expressions"):
            lesson = {**lesson, "exampleContent": example_content(lesson)}
        return lesson

    return unavailable(lesson_with_examples)


@lessons.get("/lessons/<language>/<article_id>/audio/<clip>")
def lesson_audio(language, article_id, clip):
    if "user" not in session:
        return jsonify(error="unauthenticated"), 401
    if language not in {"en", "ja", "zh"}:
        return jsonify(error="invalid_language"), 400
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,200}", article_id):
        return jsonify(error="invalid_lesson_id"), 400
    if not CLIP.fullmatch(clip):
        return jsonify(error="invalid_audio_clip"), 400

    try:
        texts = audio_texts(detail(language, article_id), clip)
        audio = read_audio(language, texts) if texts else None
    except LessonNotFound:
        return jsonify(error="lesson_not_found"), 404
    except LessonsUnavailable:
        return jsonify(error="lessons_unavailable"), 503
    if not audio:
        return jsonify(error="audio_unavailable"), 404
    return Response(audio, mimetype="audio/mpeg")


@lessons.get("/review")
def review_list():
    user = session.get("user")
    if not user:
        return jsonify(error="unauthenticated"), 401
    return unavailable(lambda: {"items": list_saved(user["id"])})


@lessons.route("/review/<language>/<article_id>", methods=["PUT", "DELETE"])
def review_bookmark(language, article_id):
    user = session.get("user")
    if not user:
        return jsonify(error="unauthenticated"), 401
    if language not in {"en", "ja", "zh"}:
        return jsonify(error="invalid_language"), 400
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,200}", article_id):
        return jsonify(error="invalid_lesson_id"), 400
    saved = request.method == "PUT"
    return unavailable(lambda: _update_bookmark(user["id"], language, article_id, saved))


def _update_bookmark(account_id, language, article_id, saved):
    set_saved(account_id, language, article_id, saved)
    return {"saved": saved}


@lessons.route("/lessons/<language>/<article_id>/study-progress", methods=["GET", "PUT"])
def lesson_study_progress(language, article_id):
    user = session.get("user")
    if not user:
        return jsonify(error="unauthenticated"), 401
    if language not in {"en", "ja", "zh"}:
        return jsonify(error="invalid_language"), 400
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,200}", article_id):
        return jsonify(error="invalid_lesson_id"), 400
    complete = request.method == "PUT"
    return unavailable(lambda: {"studied": study_status(user["id"], language, article_id, complete)})
