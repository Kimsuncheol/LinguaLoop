from unittest.mock import MagicMock, call

from app import create_app
from app.services import lesson_import


def test_import_continues_other_feeds_after_bad_pagination(monkeypatch):
    app = create_app({"SECRET_KEY": "test-only", "DATABASE_URL": "postgresql://test"})
    connection = MagicMock()
    monkeypatch.setattr(lesson_import, "connect", lambda: connection)
    active = connection.__enter__.return_value
    item = {"id": "example"}

    def page(offset, language):
        if language == "ja":
            return {"items": [item], "nextOffset": offset}
        if offset == 0:
            return {"items": [item], "nextOffset": 1}
        return {"items": [item], "nextOffset": None}

    monkeypatch.setattr(lesson_import, "page", page)
    store = MagicMock()
    monkeypatch.setattr(lesson_import, "store_lesson", store)
    result = app.test_cli_runner().invoke(args=["import-lessons"])
    assert result.exit_code == 1
    assert "Retry failed feeds: ja." in result.output
    assert store.call_args_list == [call(active, "en", item)] * 2 + [call(active, "zh", item)] * 2
    assert active.transaction.call_count == 4
