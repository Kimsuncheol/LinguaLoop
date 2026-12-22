from unittest.mock import Mock

import pytest

from app.routes import lessons as lesson_routes
from app import create_app
from app.services import lessons


@pytest.fixture
def use_feed_listing(monkeypatch):
    """Exercise the import feeds through the existing serialization tests."""
    monkeypatch.setattr(lesson_routes, "list_page", lessons.page)


@pytest.fixture
def use_feed_detail(monkeypatch):
    monkeypatch.setattr(lesson_routes, "detail", lessons.detail)


def client():
    return create_app({"TESTING": True, "SECRET_KEY": "test", "SCRAPER_API_URL": "https://scraper.example"}).test_client()


def sign_in(api):
    with api.session_transaction() as session:
        session["user"] = {"id": "kakao:1", "name": "Learner"}


def test_lessons_require_session(monkeypatch):
    get = Mock()
    monkeypatch.setattr(lessons.requests, "get", get)
    response = client().get('/api/lessons')
    assert response.status_code == 401
    assert response.headers['Cache-Control'] == 'no-store'
    get.assert_not_called()


def test_validation_and_missing_configuration():
    api = create_app({"TESTING": True, "SECRET_KEY": "test", "SCRAPER_API_URL": ""}).test_client()
    sign_in(api)
    assert api.get('/api/lessons?offset=-1').status_code == 400
    assert api.get('/api/lessons?offset=no').status_code == 400
    assert api.get('/api/lessons').status_code == 503


@pytest.mark.usefixtures("use_feed_listing")
def test_adapter_serializes_only_lesson_content(monkeypatch):
    def get(url, **kwargs):
        assert url == "https://scraper.example/_dev/test-site/series/saved"
        assert kwargs['timeout'] == (3, 15)
        assert kwargs['allow_redirects'] is False
        return Mock(status_code=200, json=lambda: {"items": [{"id": "abc", "article": {"url": "https://www.chosun.com/lesson/"}, "lesson_image": {"url": "javascript:alert(1)"}, "lesson": {"fields": {"expression": {"text": "Don't sweat it."}}}, "secret": "not-for-browser"}], "next_offset": 1})
    monkeypatch.setattr(lessons.requests, 'get', get)
    api = client(); sign_in(api)
    response = api.get('/api/lessons')
    assert response.status_code == 200
    assert response.json['nextOffset'] == 1
    lesson = response.json['items'][0]
    assert lesson['expression'] == "Don't sweat it."
    assert lesson['meaning'] is None and lesson['imageUrl'] is None
    assert 'not-for-browser' not in response.text


@pytest.mark.usefixtures("use_feed_listing")
def test_upstream_failure_is_sanitized(monkeypatch):
    monkeypatch.setattr(lessons.requests, 'get', Mock(side_effect=lessons.requests.Timeout('private token')))
    api = client(); sign_in(api)
    response = api.get('/api/lessons')
    assert response.status_code == 503
    assert 'private token' not in response.text


def japanese_record(article_id="j1", status="ready"):
    return {"id": article_id, "status": status, "title": "Japanese lesson", "date": "2026-11-10",
            "url": "https://www.chosun.com/national/nie/japanese/test/",
            "images": ["https://cloudfront-ap-northeast-1.images.arcpublishing.com/chosun/image.jpg"],
            "provider_secret": "hidden",
            "lesson": {"expressions": [{"japanese": "なるほど", "reading": "なるほど", "translation": "그렇군요",
                         "examples": [{"japanese": "なるほど。", "translation": "그렇군요."}]}],
                       "vocabulary": [{"japanese": "最後", "reading": "さいご", "translation": "마지막", "explanation": "끝"}],
                       "notes": ["最後 (さいご) — 마지막 — 끝", "Keep this note"], "uncertain_text": ["uncertain"]}}


def japanese_client():
    api = create_app({"TESTING": True, "SECRET_KEY": "test", "JAPANESE_SCRAPER_API_URL": "https://japanese.example",
                      "JAPANESE_SCRAPER_API_TOKEN": "japanese-token", "SCRAPER_API_TOKEN": "english-token"}).test_client()
    sign_in(api)
    return api


def test_all_language_routes_require_session(monkeypatch):
    get = Mock()
    monkeypatch.setattr(lessons.requests, 'get', get)
    api = client()
    for path in ['/api/lessons?language=ja', '/api/lessons?language=zh', '/api/lessons/en/abc', '/api/lessons/ja/j1', '/api/lessons/zh/1']:
        assert api.get(path).status_code == 401
    get.assert_not_called()


def test_languages_and_ids_validated_before_upstream(monkeypatch):
    get = Mock()
    monkeypatch.setattr(lessons.requests, 'get', get)
    api = japanese_client()
    for path in ['/api/lessons?language=de', '/api/lessons/de/j1', '/api/lessons/ja/a.b', '/api/lessons/zh/a.b', '/api/lessons?offset=100001']:
        assert api.get(path).status_code == 400
    get.assert_not_called()


@pytest.mark.usefixtures("use_feed_listing")
def test_japanese_pagination_and_serialization(monkeypatch):
    def get(url, **kwargs):
        assert url == 'https://japanese.example/api/articles'
        assert kwargs['params'] == {'page': 2, 'status': 'ready'}
        assert kwargs['headers'] == {'Authorization': 'Bearer japanese-token'}
        assert kwargs['timeout'] == (3, 15) and kwargs['allow_redirects'] is False
        return Mock(status_code=200, json=lambda: {'articles': [japanese_record('j'+str(i)) for i in range(10)], 'total': 25})
    monkeypatch.setattr(lessons.requests, 'get', get)
    response = japanese_client().get('/api/lessons?language=ja&offset=12')
    assert response.status_code == 200
    assert len(response.json['items']) == 8 and response.json['nextOffset'] == 20
    item = response.json['items'][0]
    assert item['id'] == 'j2' and item['language'] == 'ja'
    assert item['reading'] == 'なるほど'
    assert item['expressions'][0]['examples'][0]['meaning'] == '그렇군요.'
    assert item['notes'] == ['Keep this note'] and item['vocabulary'][0]['text'] == '最後'
    assert item['partial'] is True and item['imageUrl'].endswith('/chosun/image.jpg')
    assert 'provider_secret' not in response.text and 'hidden' not in response.text
    assert response.headers['Cache-Control'] == 'no-store'


@pytest.mark.usefixtures("use_feed_detail")
def test_detail_not_found_pending_mismatch_and_sanitized_errors(monkeypatch):
    api = japanese_client()
    for response, expected in [(Mock(status_code=404), 404),
                               (Mock(status_code=200, json=lambda: japanese_record(status='pending')), 404),
                               (Mock(status_code=200, json=lambda: japanese_record('wrong')), 503),
                               (Mock(status_code=200, json=lambda: {'id': 'j1', 'status': 'ready', 'lesson': {'expressions': [None]}}), 503),
                               (Mock(status_code=500), 503)]:
        monkeypatch.setattr(lessons.requests, 'get', Mock(return_value=response))
        result = api.get('/api/lessons/ja/j1')
        assert result.status_code == expected and result.headers['Cache-Control'] == 'no-store'
    monkeypatch.setattr(lessons.requests, 'get', Mock(return_value=Mock(status_code=200, json=lambda: japanese_record())))
    assert api.get('/api/lessons/ja/j1').json['expressions'][0]['text'] == 'なるほど'


@pytest.mark.usefixtures("use_feed_listing")
@pytest.mark.usefixtures("use_feed_detail")
def test_japanese_final_page_and_missing_configuration(monkeypatch):
    monkeypatch.setattr(lessons.requests, 'get', Mock(return_value=Mock(status_code=200, json=lambda: {'articles': [japanese_record()], 'total': 21})))
    assert japanese_client().get('/api/lessons?language=ja&offset=20').json['nextOffset'] is None
    api = create_app({'TESTING': True, 'SECRET_KEY': 'test', 'JAPANESE_SCRAPER_API_URL': ''}).test_client()
    sign_in(api)
    assert api.get('/api/lessons?language=ja').status_code == 503
    assert api.get('/api/lessons/ja/j1').status_code == 503


@pytest.mark.usefixtures("use_feed_detail")
def test_english_detail_and_independent_tokens(monkeypatch):
    def get(url, **kwargs):
        assert url == 'https://english.example/api/v1/articles/abc'
        assert kwargs['headers'] == {'Authorization': 'Bearer new-english-token'}
        return Mock(status_code=200, json=lambda: {'id': 'abc', 'payload': {'lesson': {'fields': {'expression': {'text': 'Try again.'}, 'korean_meaning': {'text': '다시 해봐.'}}}}})
    monkeypatch.setattr(lessons.requests, 'get', get)
    api = create_app({'TESTING': True, 'SECRET_KEY': 'test', 'ENGLISH_SCRAPER_API_URL': 'https://english.example', 'ENGLISH_SCRAPER_API_TOKEN': 'new-english-token', 'JAPANESE_SCRAPER_API_TOKEN': 'private-japanese'}).test_client()
    sign_in(api)
    result = api.get('/api/lessons/en/abc')
    assert result.status_code == 200 and result.json['expressions'][0]['meaning'] == '다시 해봐.'


def test_image_links_reject_untrusted_hosts():
    for url in ['javascript:alert(1)', 'https://evil.example/image.jpg', 'https://www.chosun.com.evil.example/image.jpg', 'https://user@www.chosun.com/image.jpg', 'https://cloudfront-ap-northeast-1.images.arcpublishing.com/other/image.jpg']:
        assert lessons.safe_image_url(url) is None


@pytest.mark.usefixtures("use_feed_listing")
def test_publication_feed_preserves_pagination_and_does_not_fan_out(monkeypatch):
    def get(url, **kwargs):
        assert url.endswith("/_dev/test-site/series/saved")
        assert kwargs["params"]["limit"] == 6
        offset = kwargs["params"]["offset"]
        dates = ["2026-11-12", "2026-11-09"] if offset == 0 else ["2026-11-08"]
        return Mock(status_code=200, json=lambda: {
            "items": [{"id": date, "article": {"published_at": date},
                       "lesson": {"fields": {}}, "processing_status": "partial",
                       "saved_at": "2000-01-01"} for date in dates],
            "next_offset": 6 if offset == 0 else None})
    mocked = Mock(side_effect=get)
    monkeypatch.setattr(lessons.requests, "get", mocked)
    api = client(); sign_in(api)
    first = api.get('/api/lessons?language=en').json
    second = api.get('/api/lessons?language=en&offset=6').json
    assert first['nextOffset'] == 6 and second['nextOffset'] is None
    assert [item['date'] for item in first['items'] + second['items']] == ['2026-11-12', '2026-11-09', '2026-11-08']
    assert first['items'][0]['partial'] is True
    assert mocked.call_count == 2


@pytest.mark.usefixtures("use_feed_listing")
def test_unavailable_date_ordered_feed_fails_without_unsorted_fallback(monkeypatch):
    api = client(); sign_in(api)
    for status in [404, 503]:
        get = Mock(return_value=Mock(status_code=status))
        monkeypatch.setattr(lessons.requests, 'get', get)
        assert api.get('/api/lessons').status_code == 503
        assert get.call_count == 1


def test_english_issue_date_uses_article_day_not_previous_day_timestamp():
    from app.services.lessons import normalize
    record = {"id": "dated", "payload": {"article": {
        "url": "https://www.chosun.com/national/nie/english/2026/11/11/EXAMPLE/",
        "published_at": "2026-11-10T12:00:00Z"}}}
    assert normalize(record)["date"] == "2026-11-11"


def test_english_content_sections_supply_missing_legacy_fields():
    from app.services.lessons import normalize
    record = {"id": "organized", "payload": {"lesson": {"fields": {}},
        "content": {"sections": [{"key": "korean_meaning", "text": "뜻"},
                                 {"key": "english_dialogue", "text": "A Hello."}]}}}
    value = normalize(record)
    assert value["meaning"] == "뜻"
    assert value["dialogue"] == "A Hello."


def test_english_ocr_regions_recover_missing_dialogue_and_noise_symbol():
    from app.services.lesson_audio import example_content
    from app.services.lessons import normalize

    record = {
        "id": "make-peace",
        "payload": {
            "lesson": {
                "fields": {
                    "expression": {"text": "make peace with ~", "region_indices": [0]},
                    "korean_explanation": {"text": "이 표현은 인정하고 받아들이다.", "region_indices": [1]},
                    "korean_dialogue_translation": {
                        "text": (
                            "A 너 아직도 매시간 주식 시장 확인해?그것 때문에 스트레스받는 것 같던데.\n"
                            "B 이젠 안 그래.손실을 인정하고 받아들이게 됐어. 그리고 주식 거래는 완전히 그만뒀고.\n"
                            "A 힘들었겠다.훌훌 털어버릴 수 있었다니 다행이야."
                        ),
                        "region_indices": [12, 13, 14],
                    },
                }
            },
            "ocr": {
                "regions": [
                    {"text": "make peace with ~", "bounding_box": {"x": 128, "y": 126, "width": 388, "height": 52}},
                    {"text": "이 표현은 인정하고 받아들이다.", "bounding_box": {"x": 23, "y": 486, "width": 465, "height": 35}},
                    {"text": "A Are you still checking the stock market", "bounding_box": {"x": 22, "y": 572, "width": 609, "height": 35}},
                    {"text": "every single hour? It seemed to stress", "bounding_box": {"x": 58, "y": 611, "width": 562, "height": 36}},
                    {"text": "you out.", "bounding_box": {"x": 54, "y": 648, "width": 132, "height": 42}},
                    {"text": "B", "bounding_box": {"x": 25, "y": 719, "width": 31, "height": 26}},
                    {"text": "Not anymore. I learned to make", "bounding_box": {"x": 53, "y": 713, "width": 481, "height": 35}},
                    {"text": "−", "bounding_box": {"x": 52, "y": 724, "width": 12, "height": 14}},
                    {"text": "peace with my losses and stopped", "bounding_box": {"x": 58, "y": 753, "width": 531, "height": 37}},
                    {"text": "trading altogether.", "bounding_box": {"x": 59, "y": 793, "width": 271, "height": 36}},
                    {"text": "A That must have been hard. I'm glad", "bounding_box": {"x": 19, "y": 855, "width": 565, "height": 35}},
                    {"text": "you've been able to move on.", "bounding_box": {"x": 59, "y": 896, "width": 439, "height": 33}},
                    {"text": "A 너 아직도 매시간 주식 시장 확인해?", "bounding_box": {"x": 22, "y": 975, "width": 562, "height": 30}},
                    {"text": "B 이젠 안 그래.", "bounding_box": {"x": 22, "y": 1046, "width": 551, "height": 30}},
                    {"text": "A 힘들었겠다.", "bounding_box": {"x": 22, "y": 1118, "width": 566, "height": 30}},
                ]
            },
        },
    }
    item = normalize(record)
    content = example_content(item)
    assert [m["speaker"] for m in content["messages"]] == ["A", "B", "A"]
    assert content["messages"][1]["text"] == (
        "Not anymore. I learned to make peace with my losses and stopped trading altogether."
    )
    assert content["separateTranslation"] is None
    assert all(m["translation"] for m in content["messages"])


@pytest.mark.usefixtures("use_feed_listing")
def test_english_ocr_regions_recover_dropped_speaker_badge_across_turn_gap(monkeypatch):
    from app.services.lesson_audio import example_content

    saved_item = {
        "id": "put-up-a-front",
        "issue_date": "2026-12-18",
        "article": {"url": "https://www.chosun.com/national/nie/english/2026/12/18/TEST/"},
        "lesson": {
            "fields": {
                "expression": {"text": "put up a front", "region_indices": [0]},
                "english_dialogue": {
                    "text": (
                        "A You look totally wiped out. Is it from\n"
                        "staying overnight at the hospital with\n"
                        "your mother?\n"
                        "I'm all right, just a bit sore from the\n"
                        "hospital cot. Anyway, it's my duty as\n"
                        "her daughter.\n"
                        "A You don't have to put up a front with\n"
                        "me. It's okay to admit it if you're\n"
                        "struggling."
                    ),
                    "region_indices": [1, 2, 3, 4, 5, 6, 7, 8, 9],
                },
                "korean_dialogue_translation": {
                    "text": (
                        "A너 완전 지쳐 보여.밤새 어머니랑 병원에 있어서 그런 거야?\n"
                        "B괜찮아.병원간이침대 때문에몸이 좀근한 거야. 딸로서 해야 할 일인데 뭐.\n"
                        "A 나한테 괜찮은 척 할 필요 없어.힘들면 힘들다 해도 괜찮아."
                    ),
                    "region_indices": [10, 11, 12],
                },
            }
        },
        "ocr": {
            "regions": [
                {"text": "put up a front", "bounding_box": {"x": 178, "y": 123, "width": 291, "height": 59}},
                {"text": "A You look totally wiped out. Is it from", "bounding_box": {"x": 22, "y": 570, "width": 566, "height": 36}},
                {"text": "staying overnight at the hospital with", "bounding_box": {"x": 61, "y": 611, "width": 540, "height": 36}},
                {"text": "your mother?", "bounding_box": {"x": 58, "y": 647, "width": 203, "height": 41}},
                {"text": "I'm all right, just a bit sore from the", "bounding_box": {"x": 46, "y": 711, "width": 527, "height": 37}},
                {"text": "hospital cot. Anyway, it's my duty as", "bounding_box": {"x": 57, "y": 749, "width": 541, "height": 42}},
                {"text": "her daughter.", "bounding_box": {"x": 59, "y": 788, "width": 199, "height": 41}},
                {"text": "A You don't have to put up a front with", "bounding_box": {"x": 20, "y": 853, "width": 589, "height": 36}},
                {"text": "me. It's okay to admit it if you're", "bounding_box": {"x": 59, "y": 892, "width": 472, "height": 36}},
                {"text": "struggling.", "bounding_box": {"x": 56, "y": 929, "width": 165, "height": 46}},
                {"text": "A너 완전 지쳐 보여.", "bounding_box": {"x": 20, "y": 1011, "width": 557, "height": 36}},
                {"text": "B괜찮아.병원간이침대 때문에몸이 좀근한 거야.", "bounding_box": {"x": 19, "y": 1081, "width": 585, "height": 35}},
                {"text": "A 나한테 괜찮은 척 할 필요 없어.", "bounding_box": {"x": 19, "y": 1155, "width": 590, "height": 35}},
            ]
        },
    }
    monkeypatch.setattr(
        lessons.requests,
        "get",
        Mock(return_value=Mock(status_code=200, json=lambda: {"items": [saved_item], "next_offset": None})),
    )
    api = client()
    sign_in(api)
    item = api.get("/api/lessons?language=en").json["items"][0]
    content = example_content(item)
    assert [m["speaker"] for m in content["messages"]] == ["A", "B", "A"]
    assert content["messages"][0]["text"] == (
        "You look totally wiped out. Is it from staying overnight at the hospital with your mother?"
    )
    assert content["messages"][1]["text"] == (
        "I'm all right, just a bit sore from the hospital cot. Anyway, it's my duty as her daughter."
    )
    assert content["messages"][2]["text"] == (
        "You don't have to put up a front with me. It's okay to admit it if you're struggling."
    )
    assert content["separateTranslation"] is None


def chinese_record(record_id=1, article_id="DGQRPKYZCFCBLEA4EF3EVPL4FQ"):
    return {
        "id": record_id,
        "url": "https://www.chosun.com/national/nie/chinese/2026/11/13/DGQRPKYZCFCBLEA4EF3EVPL4FQ/",
        "article_id": article_id,
        "title": "[매일매일 중국어 한마디] 플러스 요인, 가산점 요소",
        "image_url": "https://cloudfront-ap-northeast-1.images.arcpublishing.com/chosun/5DU5IBH6OJDNRCJVRLKIWW3LJE.jpg",
        "episode_number": 5042,
        "published_at": "2026-11-12T15:00:00Z",
        "raw_ocr_text": "internal ocr dump",
        "expression": {
            "id": 10,
            "simplified": "加分项",
            "traditional": "加分項",
            "pinyin": "jiāfēn xiàng",
            "episode_number": 5042,
            "explanation": "'加分项(jiāfēn xiàng)'은 유리한 요소를 뜻한다.",
        },
        "meanings": [
            {"id": 1, "korean_meaning": "플러스 요인", "order": 0},
            {"id": 2, "korean_meaning": "가산점 요소", "order": 1},
        ],
        "conversations": [
            {
                "id": 1,
                "turn_order": 0,
                "speaker": "A",
                "chinese": "这房子带个朝南的小阳台。",
                "pinyin": "Zhè fángzi dài ge cháo nán de xiǎo yángtái.",
                "korean_pronunciation": "저 팡 쯔 따이 거 차오 난 더 샤오 양 타이",
                "translation": "이 집은 남향의 작은 베란다가 딸려 있어요.",
            },
            {
                "id": 2,
                "turn_order": 1,
                "speaker": "B",
                "chinese": "是啊，这绝对是个加分项。",
                "pinyin": "Shì a, zhè juéduì shì ge jiāfēn xiàng.",
                "korean_pronunciation": "스 아 저 쥐에뚜이 스 거 지아 펀 시앙",
                "translation": "맞아요, 이건 확실히 플러스 요인이에요.",
            },
        ],
        "vocabulary": [
            {"id": 1, "order": 0, "word": "朝南", "pinyin": "cháo nán", "meaning": "남향"},
            {"id": 2, "order": 1, "word": "阳台", "pinyin": "yángtái", "meaning": "발코니, 베란다"},
        ],
    }


def chinese_client():
    api = create_app({
        "TESTING": True,
        "SECRET_KEY": "test",
        "CHINESE_SCRAPER_API_URL": "https://chinese.example",
        "CHINESE_SCRAPER_API_TOKEN": "chinese-token",
        "SCRAPER_API_TOKEN": "english-token",
    }).test_client()
    sign_in(api)
    return api


@pytest.mark.usefixtures("use_feed_listing")
def test_chinese_pagination_and_serialization(monkeypatch):
    def get(url, **kwargs):
        assert url == "https://chinese.example/api/articles"
        assert kwargs["params"] == {"page": 2, "per_page": 10}
        assert kwargs["headers"] == {"Authorization": "Bearer chinese-token"}
        assert kwargs["timeout"] == (3, 15) and kwargs["allow_redirects"] is False
        return Mock(
            status_code=200,
            json=lambda: {
                "items": [chinese_record(i, f"CHOSUN_{i}") for i in range(10)],
                "page": 2,
                "per_page": 10,
                "total": 25,
                "pages": 3,
            },
        )
    monkeypatch.setattr(lessons.requests, "get", get)
    response = chinese_client().get("/api/lessons?language=zh&offset=12")
    assert response.status_code == 200
    assert len(response.json["items"]) == 8 and response.json["nextOffset"] == 20
    item = response.json["items"][0]
    assert item["id"] == "2" and item["language"] == "zh"
    assert item["date"] == "2026-11-13"
    assert item["expression"] == "加分项"
    assert item["reading"] == "jiāfēn xiàng (加分項)"
    assert item["meaning"] == "플러스 요인, 가산점 요소"
    assert item["explanation"] == "'加分项(jiāfēn xiàng)'은 유리한 요소를 뜻한다."
    assert "A: 这房子带个朝南的小阳台。" in item["dialogue"]
    assert "(Zhè fángzi dài ge cháo nán de xiǎo yángtái.)" in item["dialogue"]
    assert "[저 팡 쯔 따이 거 차오 난 더 샤오 양 타이]" in item["dialogue"]
    assert item["translation"] == "A: 이 집은 남향의 작은 베란다가 딸려 있어요.\nB: 맞아요, 이건 확실히 플러스 요인이에요."
    assert item["vocabulary"][0] == {
        "text": "朝南",
        "reading": "cháo nán",
        "meaning": "남향",
        "explanation": None,
        "examples": [],
    }
    assert item["expressions"][0]["examples"][1]["meaning"] == "맞아요, 이건 확실히 플러스 요인이에요."
    assert item["partial"] is False
    assert item["imageUrl"].endswith("/chosun/5DU5IBH6OJDNRCJVRLKIWW3LJE.jpg")
    assert "internal ocr dump" not in response.text
    assert response.headers["Cache-Control"] == "no-store"


@pytest.mark.usefixtures("use_feed_listing")
@pytest.mark.usefixtures("use_feed_detail")
def test_chinese_archive_across_many_pages(monkeypatch):
    archive = [chinese_record(i, f"CHOSUN_{i}") for i in range(257, 0, -1)]
    for article in archive[::7]:
        article.update(expression=None, meanings=[], conversations=[], vocabulary=[])
    by_id = {str(article["id"]): article for article in archive}
    origin = "https://chinese.example"

    def get(url, *, params, **kwargs):
        if url == f"{origin}/api/articles":
            assert params["per_page"] == 10
            start = (params["page"] - 1) * 10
            payload = {
                "items": archive[start:start + 10],
                "page": params["page"],
                "per_page": 10,
                "total": len(archive),
                "pages": 26,
            }
        else:
            assert url.startswith(f"{origin}/api/articles/")
            assert params is None
            payload = by_id[url.rsplit("/", 1)[-1]]
        return Mock(status_code=200, json=lambda: payload)

    upstream = Mock(side_effect=get)
    monkeypatch.setattr(lessons.requests, "get", upstream)
    api = chinese_client()
    for page_index, offset in enumerate(range(0, len(archive), 10), start=1):
        response = api.get(f"/api/lessons?language=zh&offset={offset}")
        assert response.status_code == 200
        assert upstream.call_count == page_index + offset
        items = response.json["items"]
        expected = archive[offset:offset + 10]
        assert [item["id"] for item in items] == [str(article["id"]) for article in expected]
        assert response.json["nextOffset"] == (offset + 10 if offset + 10 < len(archive) else None)
        for item, article in zip(items, expected):
            assert item["partial"] == (article["expression"] is None)
            detail = api.get(f"/api/lessons/zh/{item['id']}")
            assert detail.status_code == 200
            assert {key: detail.json[key] for key in item} == item

    assert api.get("/api/lessons?language=zh&offset=257").json == {"items": [], "nextOffset": None}


@pytest.mark.usefixtures("use_feed_detail")
def test_chinese_detail_numeric_and_external_id_and_errors(monkeypatch):
    api = chinese_client()
    calls = []

    def get(url, **kwargs):
        calls.append(url)
        return Mock(status_code=200, json=lambda: chinese_record(42, "DGQRPKYZCFCBLEA4EF3EVPL4FQ"))

    monkeypatch.setattr(lessons.requests, "get", get)
    res_num = api.get("/api/lessons/zh/42")
    assert res_num.status_code == 200 and res_num.json["id"] == "42"
    assert calls[-1] == "https://chinese.example/api/articles/42"

    res_ext = api.get("/api/lessons/zh/DGQRPKYZCFCBLEA4EF3EVPL4FQ")
    assert res_ext.status_code == 200 and res_ext.json["expression"] == "加分项"
    assert calls[-1] == "https://chinese.example/api/articles/by-article-id/DGQRPKYZCFCBLEA4EF3EVPL4FQ"

    for response, expected in [
        (Mock(status_code=404), 404),
        (Mock(status_code=200, json=lambda: chinese_record(99, "WRONG_ID")), 503),
        (Mock(status_code=500), 503),
    ]:
        monkeypatch.setattr(lessons.requests, "get", Mock(return_value=response))
        result = api.get("/api/lessons/zh/42")
        assert result.status_code == expected

    unconfigured = create_app({"TESTING": True, "SECRET_KEY": "test", "CHINESE_SCRAPER_API_URL": ""}).test_client()
    sign_in(unconfigured)
    assert unconfigured.get("/api/lessons?language=zh").status_code == 503
    assert unconfigured.get("/api/lessons/zh/42").status_code == 503



@pytest.mark.parametrize(("language", "size"), [("en", 6), ("ja", 10), ("zh", 10)])
def test_expression_list_reads_postgres_only(monkeypatch, language, size):
    from app.services import lesson_catalog

    connection = Mock()
    database = Mock()
    database.__enter__ = Mock(return_value=connection)
    database.__exit__ = Mock(return_value=False)
    monkeypatch.setattr(lesson_catalog, "connect", lambda: database)
    upstream = Mock(side_effect=AssertionError("list must use PostgreSQL"))
    monkeypatch.setattr(lessons.requests, "get", upstream)
    cards = [{"id": str(i), "language": language, "expression": "Stored"} for i in range(size + 1)]
    connection.execute.return_value.fetchall.side_effect = [
        [(item,) for item in cards],
        [(cards[-1],)],
    ]
    api = create_app({"TESTING": True, "SECRET_KEY": "test", "DATABASE_URL": "postgresql://test"}).test_client()
    sign_in(api)
    path = f"/api/lessons?language={language}"
    first = api.get(path)
    assert first.json == {"items": cards[:-1], "nextOffset": size}
    assert first.headers["Cache-Control"] == "no-store"
    assert api.get(f"{path}&offset={size}").json == {"items": cards[-1:], "nextOffset": None}
    assert [call.args[1] for call in connection.execute.call_args_list] == [
        (language, size + 1, 0), (language, size + 1, size),
    ]
    upstream.assert_not_called()


def test_database_list_failure_is_sanitized(monkeypatch):
    from app.services import lesson_catalog

    monkeypatch.setattr(
        lesson_catalog, "connect", Mock(side_effect=lesson_catalog.Error("private database details"))
    )
    api = create_app({"TESTING": True, "SECRET_KEY": "test", "DATABASE_URL": "postgresql://test"}).test_client()
    sign_in(api)
    response = api.get("/api/lessons?language=zh")
    assert response.status_code == 503
    assert response.json == {"error": "lessons_unavailable"}


@pytest.mark.parametrize(("language", "article_id"), [("en", "abc"), ("ja", "abc"), ("zh", "42")])
def test_detail_returns_stored_reader_content(monkeypatch, language, article_id):
    from app.services import lesson_catalog

    item = {
        "id": article_id, "language": language,
        "meaning": "저장된 뜻", "explanation": "The stored meaning explanation.",
        "dialogue": "A: Stored dialogue.", "translation": "A: 저장된 대화.",
        "words": "Stored glossary", "vocabulary": [{"text": "Stored word"}],
    }
    connection = Mock()
    database = Mock()
    database.__enter__ = Mock(return_value=connection)
    database.__exit__ = Mock(return_value=False)
    monkeypatch.setattr(lesson_catalog, "connect", lambda: database)
    upstream = Mock(side_effect=AssertionError("detail must use PostgreSQL"))
    monkeypatch.setattr(lessons.requests, "get", upstream)
    connection.execute.return_value.fetchone.side_effect = [(item,), None]
    api = create_app({"TESTING": True, "SECRET_KEY": "test", "DATABASE_URL": "postgresql://test"}).test_client()
    sign_in(api)
    response = api.get(f"/api/lessons/{language}/{article_id}")
    assert {key: response.json[key] for key in item} == item
    assert response.headers["Cache-Control"] == "no-store"
    assert connection.execute.call_args.args[1] == (language, article_id)
    assert api.get(f"/api/lessons/{language}/0").status_code == 404
    upstream.assert_not_called()


def test_chinese_detail_preserves_source_url_alias(monkeypatch):
    from app.services import lesson_catalog

    connection = Mock()
    database = Mock()
    database.__enter__ = Mock(return_value=connection)
    database.__exit__ = Mock(return_value=False)
    monkeypatch.setattr(lesson_catalog, "connect", lambda: database)
    item = {"id": "42", "language": "zh"}
    connection.execute.return_value.fetchone.side_effect = [None, (item,)]
    api = create_app({"TESTING": True, "SECRET_KEY": "test", "DATABASE_URL": "postgresql://test"}).test_client()
    sign_in(api)
    assert api.get("/api/lessons/zh/CHOSUN_ID").json == item
    assert connection.execute.call_args.args[1] == ("CHOSUN_ID",)


@pytest.mark.parametrize(("language", "expression", "example"), [
    ("en", "Good to see you.", "How have you been?"),
    ("ja", "なるほど", "なるほど、そういうことか。"),
    ("zh", "你好", "你最近好吗？"),
])
def test_audio_only_uses_source_language_text(monkeypatch, language, expression, example):
    lookup = Mock(return_value=b"test mp3")
    payload = {
        "language": language, "expression": expression,
        "words": "check in 체크인하다 / run out 다 떨어지다",
        "vocabulary": [{"text": expression, "meaning": "한국어 뜻"}],
        "meaning": "한국어 뜻", "translation": "한국어 번역", "reading": "한국어 발음",
        "dialogue": f"A: {example}\nB: Second turn.\nA: 한국어 번역",
        "expressions": [{"examples": [
            {"text": "한국어만", "meaning": "Skip"},
            {"text": example, "meaning": "한국어 뜻", "reading": "한국어 발음"},
            {"text": "Second turn.", "meaning": "한국어 뜻"},
        ]}],
    }
    monkeypatch.setattr(lesson_routes, "detail", Mock(return_value=payload))
    monkeypatch.setattr(lesson_routes, "read_audio", lookup)
    api = client()
    path = f"/api/lessons/{language}/sample/audio"
    assert api.get(f"{path}/expression").status_code == 401
    lookup.assert_not_called()
    sign_in(api)
    content = api.get(f"/api/lessons/{language}/sample").json["exampleContent"]
    assert any(message["text"] == example for message in content["messages"])
    if language != "en":
        assert [message["speaker"] for message in content["messages"]] == ["A", "B", "A"]

    for clip, texts in [
        ("expression", [expression.removesuffix(".")]),
        ("vocabulary-0", [expression]),
        ("glossary-1", ["run out"]),
        ("example", [example, "Second turn."]),
        (f"turn-{0 if language == 'en' else 1}", [example]),
    ]:
        response = api.get(f"{path}/{clip}")
        assert response.status_code == 200
        assert response.mimetype == "audio/mpeg"
        assert response.headers["Cache-Control"] == "no-store"
        assert response.data == b"test mp3"
        lookup.assert_called_with(language, texts)

    lookup.reset_mock()
    payload["expression"] = f"{expression} (한국어)"
    assert api.get(f"{path}/expression").status_code == 404
    assert api.get(f"{path}/meaning").status_code == 400
    lookup.assert_not_called()


def test_review_requires_session_and_csrf(monkeypatch):
    save = Mock()
    monkeypatch.setattr(lesson_routes, "set_saved", save)
    api = client()
    headers = {"X-Requested-With": "LinguaLoop"}
    assert api.get("/api/review").status_code == 401
    assert api.put("/api/review/en/lesson", headers=headers).status_code == 401
    sign_in(api)
    assert api.put("/api/review/en/lesson").status_code == 403
    assert api.delete("/api/review/en/lesson").status_code == 403
    assert api.put("/api/review/fr/lesson", headers=headers).status_code == 400
    assert api.put("/api/review/en/invalid.id", headers=headers).status_code == 400
    save.assert_not_called()


def test_review_uses_session_account_for_reads_and_writes(monkeypatch):
    items = [{"id": "lesson", "language": "en", "expression": "Look it up."}]
    listed, saved = Mock(return_value=items), Mock()
    monkeypatch.setattr(lesson_routes, "list_saved", listed)
    monkeypatch.setattr(lesson_routes, "set_saved", saved)
    api = client()
    sign_in(api)
    path = "/api/review/en/lesson?user_id=google:other"
    headers = {"X-Requested-With": "LinguaLoop"}

    response = api.get("/api/review?user_id=google:other")
    assert response.json == {"items": items}
    assert response.headers["Cache-Control"] == "no-store"
    listed.assert_called_once_with("kakao:1")
    assert api.put(path, json={"user_id": "google:other"}, headers=headers).json == {"saved": True}
    saved.assert_called_with("kakao:1", "en", "lesson", True)
    assert api.delete(path, headers=headers).json == {"saved": False}
    saved.assert_called_with("kakao:1", "en", "lesson", False)


def test_study_progress_is_session_scoped_and_requires_csrf(monkeypatch):
    progress = Mock(side_effect=[{"studied": False}, {"studied": True, "showStudied": True}, {"studied": True}])
    monkeypatch.setattr(lesson_routes, "study_status", progress)
    api = client()
    path = "/api/lessons/ja/lesson/study-progress?user_id=google:other"
    headers = {"X-Requested-With": "LinguaLoop"}

    assert api.get(path).status_code == 401
    assert api.put(path, headers=headers).status_code == 401
    sign_in(api)
    assert api.put(path).status_code == 403
    assert api.get("/api/lessons/fr/lesson/study-progress").status_code == 400
    assert api.get(path).json == {"studied": False}
    progress.assert_called_with("kakao:1", "ja", "lesson", False)
    assert api.put(path, json={"user_id": "google:other"}, headers=headers).json == {"studied": True, "showStudied": True}
    progress.assert_called_with("kakao:1", "ja", "lesson", True)
    response = api.get(path)
    assert response.json == {"studied": True}
    assert response.headers["Cache-Control"] == "no-store"


def test_uncached_lesson_audio_is_synthesized_and_reused(monkeypatch):
    from contextlib import nullcontext
    from app.services import lesson_audio

    connection = Mock()
    connection.execute.return_value.fetchall.return_value = []
    connection.execute.return_value.fetchone.side_effect = [None, (b"generated",)]
    monkeypatch.setattr(lesson_audio, "read_connection", lambda: nullcontext(connection))
    synthesize = Mock(return_value=b"generated")
    monkeypatch.setattr(lesson_audio, "synthesize", synthesize)
    monkeypatch.setattr(lesson_routes, "detail", Mock(return_value={
        "expression": "Ride out the storm.", "date": "2019-01-01",
    }))
    api = client()
    sign_in(api)
    path = "/api/lessons/en/old/audio/expression"

    first = api.get(path)
    assert first.status_code == 200
    assert first.mimetype == "audio/mpeg"
    assert first.data == b"generated"
    cache_insert = connection.execute.call_args
    assert "ON CONFLICT DO NOTHING" in cache_insert.args[0]
    assert cache_insert.args[1][1] == b"generated"
    assert api.get(path).data == first.data
    synthesize.assert_called_once_with("en", ["Ride out the storm"])


def test_expression_audio_speaks_only_words_and_uses_the_same_text_for_generation():
    from app.services.lesson_audio import audio_texts, generation_texts

    lesson = {
        "language": "en",
        "expression": "★ [Don’t panic!] / Stay calm…",
        "expressions": [{"text": "「彻底」〜", "examples": []}, {"text": "✨ ~ /"}],
        "vocabulary": [{"text": "R&D"}],
    }

    assert audio_texts(lesson, "expression") == ["Don’t panic Stay calm"]
    assert audio_texts(lesson, "expression-0") == ["彻底"]
    assert audio_texts(lesson, "expression-1") == []
    assert list(generation_texts(lesson)) == ["Don’t panic Stay calm", "彻底", "R&D"]
    assert audio_texts(lesson, "vocabulary-0") == ["R&D"]


@pytest.mark.parametrize("already_studied", [False, True])
def test_study_completion_adds_missing_review_entry(monkeypatch, already_studied):
    from contextlib import nullcontext
    from app.services import study_progress

    connection = Mock()
    connection.execute.return_value.fetchone.side_effect = [
        ("account", "lesson", already_studied), ("lesson",),
    ]
    monkeypatch.setattr(study_progress, "read_connection", lambda: nullcontext(connection))

    connection.execute.return_value.rowcount = 1
    assert study_progress.study_status("kakao:1", "en", "article", complete=True) == {
        "studied": True, "showStudied": True,
    }
    writes = [call.args for call in connection.execute.call_args_list if "INSERT" in call.args[0]]
    assert len(writes) == (1 if already_studied else 2)
    assert "INSERT INTO review_expressions" in writes[-1][0]
    assert writes[-1][1] == ("account", "en", "article")
