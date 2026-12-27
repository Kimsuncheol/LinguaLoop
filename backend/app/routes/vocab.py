import re
from flask import Blueprint, Response, jsonify, request, session

from ..services.lesson_audio import read_audio
from ..services.lessons import LessonsUnavailable
from ..services.vocab import (
    SUPPORTED_TRACKS,
    VOCAB_CLIP,
    VocabNotFound,
    VocabUnavailable,
    get_entry,
    list_entries,
    list_saved_vocab,
    list_tracks,
    set_saved_vocab,
    vocab_audio_texts,
    vocab_study_status,
)

vocab = Blueprint("vocab", __name__)

VALID_ID_PATTERN = re.compile(r"^[A-Za-z0-9._-]{1,200}$")
VALID_LEVEL_PATTERN = re.compile(r"^[A-Za-z0-9_-]{1,32}$")


def _run_vocab(operation):
    try:
        return jsonify(operation())
    except VocabNotFound:
        return jsonify(error="vocab_not_found"), 404
    except (VocabUnavailable, LessonsUnavailable, ValueError, KeyError, TypeError):
        return jsonify(error="vocab_unavailable"), 503


@vocab.get("/vocab/tracks")
def vocab_tracks():
    if "user" not in session:
        return jsonify(error="unauthenticated"), 401
    return _run_vocab(lambda: {"tracks": list_tracks()})


@vocab.get("/vocab/<track>")
def vocab_list(track: str):
    if "user" not in session:
        return jsonify(error="unauthenticated"), 401
    if track not in SUPPORTED_TRACKS:
        return jsonify(error="invalid_track"), 400

    level = request.args.get("level")
    if level is not None:
        level = level.strip()
        if not level or not VALID_LEVEL_PATTERN.fullmatch(level):
            return jsonify(error="invalid_level"), 400

    query = request.args.get("q")
    if query is not None:
        query = query.strip()
        if len(query) > 100:
            return jsonify(error="invalid_query"), 400
        if not query:
            query = None

    try:
        offset = int(request.args.get("offset", "0"))
        if not 0 <= offset <= 100000:
            raise ValueError()
    except ValueError:
        return jsonify(error="invalid_offset"), 400

    try:
        limit = int(request.args.get("limit", "24"))
        if not 1 <= limit <= 100:
            raise ValueError()
    except ValueError:
        return jsonify(error="invalid_limit"), 400

    return _run_vocab(
        lambda: list_entries(
            track=track,
            level=level,
            query=query,
            offset=offset,
            limit=limit,
        )
    )


@vocab.get("/vocab/<track>/<external_id>")
def vocab_detail(track: str, external_id: str):
    if "user" not in session:
        return jsonify(error="unauthenticated"), 401
    if track not in SUPPORTED_TRACKS:
        return jsonify(error="invalid_track"), 400
    if not VALID_ID_PATTERN.fullmatch(external_id):
        return jsonify(error="invalid_vocab_id"), 400
    return _run_vocab(lambda: get_entry(track, external_id))


@vocab.get("/vocab/<track>/<external_id>/audio/<clip>")
def vocab_audio(track: str, external_id: str, clip: str):
    if "user" not in session:
        return jsonify(error="unauthenticated"), 401
    if track not in SUPPORTED_TRACKS:
        return jsonify(error="invalid_track"), 400
    if not VALID_ID_PATTERN.fullmatch(external_id):
        return jsonify(error="invalid_vocab_id"), 400
    if not VOCAB_CLIP.fullmatch(clip):
        return jsonify(error="invalid_audio_clip"), 400

    try:
        entry = get_entry(track, external_id)
        texts = vocab_audio_texts(entry, clip)
        audio = read_audio(entry["language"], texts) if texts else None
    except VocabNotFound:
        return jsonify(error="vocab_not_found"), 404
    except (VocabUnavailable, LessonsUnavailable):
        return jsonify(error="vocab_unavailable"), 503

    if not audio:
        return jsonify(error="audio_unavailable"), 404
    return Response(audio, mimetype="audio/mpeg")


@vocab.route("/vocab/<track>/<external_id>/study-progress", methods=["GET", "PUT"])
def vocab_entry_study_progress(track: str, external_id: str):
    user = session.get("user")
    if not user:
        return jsonify(error="unauthenticated"), 401
    if track not in SUPPORTED_TRACKS:
        return jsonify(error="invalid_track"), 400
    if not VALID_ID_PATTERN.fullmatch(external_id):
        return jsonify(error="invalid_vocab_id"), 400
    complete = request.method == "PUT"
    return _run_vocab(lambda: vocab_study_status(user["id"], track, external_id, complete))


@vocab.get("/review/vocab")
def vocab_review_list():
    user = session.get("user")
    if not user:
        return jsonify(error="unauthenticated"), 401
    return _run_vocab(lambda: {"items": list_saved_vocab(user["id"])})


@vocab.route("/review/vocab/<track>/<external_id>", methods=["PUT", "DELETE"])
def vocab_review_bookmark(track: str, external_id: str):
    user = session.get("user")
    if not user:
        return jsonify(error="unauthenticated"), 401
    if track not in SUPPORTED_TRACKS:
        return jsonify(error="invalid_track"), 400
    if not VALID_ID_PATTERN.fullmatch(external_id):
        return jsonify(error="invalid_vocab_id"), 400
    saved = request.method == "PUT"
    return _run_vocab(lambda: _update_vocab_bookmark(user["id"], track, external_id, saved))


def _update_vocab_bookmark(account_id: str, track: str, external_id: str, saved: bool) -> dict:
    set_saved_vocab(account_id, track, external_id, saved)
    return {"saved": saved}
