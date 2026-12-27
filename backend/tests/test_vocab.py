from contextlib import nullcontext
from datetime import datetime, timezone
from unittest.mock import Mock

import pytest

from app import create_app
from app.routes import vocab as vocab_routes
from app.services import vocab as vocab_service


def client(database_url="postgresql://test"):
    return create_app(
        {"TESTING": True, "SECRET_KEY": "test", "DATABASE_URL": database_url}
    ).test_client()


def sign_in(api, account_id="kakao:1"):
    with api.session_transaction() as session:
        session["user"] = {"id": account_id, "name": "Learner"}


def test_all_vocab_endpoints_require_session(monkeypatch):
    db = Mock(side_effect=AssertionError("must not query db when signed out"))
    monkeypatch.setattr(vocab_service, "connect", db)
    api = client()
    headers = {"X-Requested-With": "LinguaLoop"}

    for path in [
        "/api/vocab/tracks",
        "/api/vocab/csat",
        "/api/vocab/csat/en-ko-core-000001",
        "/api/vocab/csat/en-ko-core-000001/audio/headword",
        "/api/vocab/csat/en-ko-core-000001/study-progress",
        "/api/review/vocab",
    ]:
        res = api.get(path)
        assert res.status_code == 401
        assert res.headers["Cache-Control"] == "no-store"

    assert api.put("/api/vocab/csat/en-ko-core-000001/study-progress", headers=headers).status_code == 401
    assert api.put("/api/review/vocab/csat/en-ko-core-000001", headers=headers).status_code == 401
    assert api.delete("/api/review/vocab/csat/en-ko-core-000001", headers=headers).status_code == 401
    db.assert_not_called()


def test_vocab_parameter_validation_and_csrf():
    api = client()
    sign_in(api)
    headers = {"X-Requested-With": "LinguaLoop"}

    assert api.get("/api/vocab/unknown").status_code == 400
    assert api.get("/api/vocab/csat?level=").status_code == 400
    assert api.get("/api/vocab/csat?level=bad$level").status_code == 400
    assert api.get(f"/api/vocab/csat?q={'a' * 101}").status_code == 400
    assert api.get("/api/vocab/csat?offset=-1").status_code == 400
    assert api.get("/api/vocab/csat?offset=abc").status_code == 400
    assert api.get("/api/vocab/csat?limit=0").status_code == 400
    assert api.get("/api/vocab/csat?limit=101").status_code == 400
    assert api.get("/api/vocab/csat/bad$id").status_code == 400
    assert api.get("/api/vocab/csat/word-1/audio/invalid").status_code == 400

    # CSRF check required on mutations
    assert api.put("/api/vocab/csat/word-1/study-progress").status_code == 403
    assert api.put("/api/review/vocab/csat/word-1").status_code == 403
    assert api.delete("/api/review/vocab/csat/word-1").status_code == 403
    assert api.put("/api/review/vocab/unknown/word-1", headers=headers).status_code == 400
    assert api.put("/api/review/vocab/csat/bad$id", headers=headers).status_code == 400


def test_vocab_database_unconfigured_or_error_is_sanitized(monkeypatch):
    api_no_db = client(database_url="")
    sign_in(api_no_db)
    res = api_no_db.get("/api/vocab/csat")
    assert res.status_code == 503
    assert res.json == {"error": "vocab_unavailable"}

    monkeypatch.setattr(
        vocab_service,
        "connect",
        Mock(side_effect=vocab_service.Error("secret connection host")),
    )
    api = client()
    sign_in(api)
    res_err = api.get("/api/vocab/tracks")
    assert res_err.status_code == 503
    assert res_err.json == {"error": "vocab_unavailable"}
    assert "secret" not in res_err.text


def test_tracks_list_entries_search_and_detail(monkeypatch):
    connection = Mock()
    monkeypatch.setattr(vocab_service, "read_vocab_connection", lambda: nullcontext(connection))

    ts = datetime(2026, 12, 27, 1, 47, 40, tzinfo=timezone.utc)
    connection.execute.return_value.fetchall.side_effect = [
        [("csat", "수능 영단어", "en", 8591, [{"level": "1", "count": 916}], ts)],
        [
            ("w1", "en", "1", "motivate", None, "ˈmoʊtɪveɪt", "v.", "동기를 부여하다", None, {"id": "w1"}),
            ("w2", "en", "1", "motion", None, "ˈmoʊʃn", "n.", "움직임", None, {"id": "w2"}),
            ("w3", "en", "1", "motor", None, "ˈmoʊtər", "n.", "모터", None, {"id": "w3"}),
        ],
    ]
    connection.execute.return_value.fetchone.side_effect = [
        ("jlpt-n5-0001", "ja", "N5", "する", "する", None, None, "하다", "to do", {"word": "する"}),
        None,
    ]

    api = client()
    sign_in(api)

    tracks = api.get("/api/vocab/tracks")
    assert tracks.status_code == 200
    assert tracks.json["tracks"][0]["track"] == "csat"
    assert tracks.json["tracks"][0]["count"] == 8591

    page = api.get("/api/vocab/csat?level=1&q=100%25_mot&offset=0&limit=2")
    assert page.status_code == 200
    assert len(page.json["items"]) == 2
    assert page.json["nextOffset"] == 2
    query_params = connection.execute.call_args_list[1].args[1]
    assert query_params == ("csat", "1", "%100\\%\\_mot%", "%100\\%\\_mot%", "%100\\%\\_mot%", "%100\\%\\_mot%", 3, 0)

    detail = api.get("/api/vocab/jlpt/jlpt-n5-0001")
    assert detail.status_code == 200
    assert detail.json["headword"] == "する"
    assert api.get("/api/vocab/jlpt/missing").status_code == 404


@pytest.mark.parametrize(
    ("entry", "expected_headword", "expected_example"),
    [
        (
            {
                "track": "csat",
                "language": "en",
                "headword": "quick",
                "detail": {"senses": [{"examples": [{"target": "Be quick.", "source": "서둘러."}]}]},
            },
            ["quick"],
            ["Be quick."],
        ),
        (
            {
                "track": "csat-idioms",
                "language": "en",
                "headword": "because of",
                "detail": {"example_en": "Stopped because of rain.", "example_ko": "비 때문에 멈췄다."},
            },
            ["because of"],
            ["Stopped because of rain."],
        ),
        (
            {
                "track": "ielts",
                "language": "en",
                "headword": "motivate",
                "detail": {"examples_ko": [{"en": "Good coaches motivate players.", "ko": "좋은 코치는 동기를 부여한다."}]},
            },
            ["motivate"],
            ["Good coaches motivate players."],
        ),
        (
            {
                "track": "jlpt",
                "language": "ja",
                "headword": "する",
                "detail": {"example_ja": "バラはいいにおいがする。", "example_ko": "장미는 좋은 냄새가 나죠."},
            },
            ["する"],
            ["バラはいいにおいがする。"],
        ),
    ],
)
def test_vocab_audio_uses_source_language_text(monkeypatch, entry, expected_headword, expected_example):
    lookup = Mock(return_value=b"vocab-mp3")
    monkeypatch.setattr(vocab_routes, "get_entry", Mock(return_value=entry))
    monkeypatch.setattr(vocab_routes, "read_audio", lookup)

    api = client()
    sign_in(api)
    track = entry["track"]

    head_res = api.get(f"/api/vocab/{track}/sample/audio/headword")
    assert head_res.status_code == 200
    assert head_res.mimetype == "audio/mpeg"
    lookup.assert_called_with(entry["language"], expected_headword)

    ex_res = api.get(f"/api/vocab/{track}/sample/audio/example-0")
    assert ex_res.status_code == 200
    lookup.assert_called_with(entry["language"], expected_example)

    assert api.get(f"/api/vocab/{track}/sample/audio/example-9").status_code == 404


def test_vocab_study_progress_and_review_are_session_scoped(monkeypatch):
    connection = Mock()
    monkeypatch.setattr(vocab_service, "read_vocab_connection", lambda: nullcontext(connection))
    monkeypatch.setattr(vocab_service, "_user_vocab_tables_ready", True)

    connection.execute.return_value.fetchone.return_value = ("user-uuid", False)
    connection.execute.return_value.rowcount = 1
    connection.execute.return_value.fetchall.return_value = [
        ("ielts", "motivate", "en", "B2", "motivate", None, "/ˈmoʊtɪveɪt/", "v.", "동기를 부여하다", "to make eager")
    ]

    api = client()
    sign_in(api, account_id="kakao:77")
    headers = {"X-Requested-With": "LinguaLoop"}

    prog = api.put(
        "/api/vocab/ielts/motivate/study-progress?user_id=attacker",
        json={"user_id": "attacker"},
        headers=headers,
    )
    assert prog.status_code == 200
    assert prog.json == {"studied": True, "showStudied": True}
    select_call = connection.execute.call_args_list[0]
    assert select_call.args[1] == ("ielts", "motivate", "kakao:77")

    saved = api.get("/api/review/vocab?user_id=attacker")
    assert saved.status_code == 200
    assert saved.json["items"][0]["headword"] == "motivate"
    assert saved.json["items"][0]["track"] == "ielts"
