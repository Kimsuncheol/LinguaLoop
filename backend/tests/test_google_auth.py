import hashlib
from base64 import urlsafe_b64encode
from urllib.parse import parse_qs, urlsplit
from unittest.mock import Mock

import pytest

from app import create_app
from app.routes import auth


@pytest.fixture
def client():
    return create_app({
        "TESTING": True,
        "SECRET_KEY": "test-only",
        "GOOGLE_OAUTH_CLIENT_ID": "web-client",
        "GOOGLE_OAUTH_CLIENT_SECRET": "private-client-secret",
        "GOOGLE_OAUTH_REDIRECT_URI": "https://example.web.app/api/auth/google/callback",
    }).test_client()


@pytest.fixture
def provider(monkeypatch):
    token = Mock(status_code=200)
    token.json.return_value = {"id_token": "private-id-token", "access_token": "private-access-token"}
    post = Mock(return_value=token)
    verify = Mock()
    save = Mock()
    monkeypatch.setattr(auth.requests, "post", post)
    monkeypatch.setattr(auth, "verify_oauth2_token", verify)
    monkeypatch.setattr(auth, "save_user", save)
    return post, verify, save


def start(client):
    response = client.get("/api/auth/google/login", base_url="https://example.web.app")
    assert response.status_code == 302
    target = urlsplit(response.location)
    assert (target.scheme, target.netloc, target.path) == ("https", "accounts.google.com", "/o/oauth2/v2/auth")
    return {key: values[0] for key, values in parse_qs(target.query).items()}


def callback(client, **params):
    return client.get("/api/auth/google/callback", base_url="https://example.web.app", query_string=params)


def test_google_login_uses_session_and_pkce(client, provider):
    post, verify, save = provider
    params = start(client)
    assert params["client_id"] == "web-client"
    assert params["scope"] == "openid profile"
    assert params["code_challenge_method"] == "S256"
    assert "client_secret" not in params and "code_verifier" not in params
    verify.return_value = {"sub": "123", "name": " Google Learner ", "nonce": params["nonce"]}
    response = callback(client, state=params["state"], code="authorization-code")
    assert response.status_code == 302
    assert response.location == client.application.config["FRONTEND_URL"]
    assert response.headers["Cache-Control"] == "no-store"
    cookie = response.headers["Set-Cookie"]
    assert cookie.startswith("__session=")
    assert "HttpOnly" in cookie and "Secure" in cookie and "SameSite=Lax" in cookie
    assert post.call_args.args == ("https://oauth2.googleapis.com/token",)
    exchange = post.call_args.kwargs
    assert exchange["timeout"] == 10 and exchange["allow_redirects"] is False
    assert exchange["data"]["code"] == "authorization-code"
    assert exchange["data"]["redirect_uri"] == params["redirect_uri"]
    verifier = exchange["data"]["code_verifier"]
    assert urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=") == params["code_challenge"]
    assert verify.call_args.args[0] == "private-id-token"
    assert verify.call_args.kwargs["audience"] == "web-client"
    user = {"id": "google:123", "name": "Google Learner"}
    save.assert_called_once_with(user)
    with client.session_transaction(base_url="https://example.web.app") as session:
        assert dict(session) == {"_permanent": True, "user": user}
    response = client.get("/api/auth/me", base_url="https://example.web.app")
    assert response.json == user
    assert response.headers["X-LinguaLoop-Google-Sign-In"] == "available"
    assert callback(client, state=params["state"], code="authorization-code").status_code == 400
    post.assert_called_once()


@pytest.mark.parametrize("failure", ["missing", "mismatch", "expired", "cancelled"])
def test_google_callback_rejects_invalid_attempts_before_exchange(client, provider, failure):
    post, verify, save = provider
    params = {"code": "authorization-code"}
    if failure != "missing":
        params["state"] = start(client)["state"]
    if failure == "mismatch":
        params["state"] = "different"
    if failure == "expired":
        with client.session_transaction(base_url="https://example.web.app") as session:
            session["google_oauth"] = {**session["google_oauth"], "started": 0}
    if failure == "cancelled":
        params = {"state": params["state"], "error": "access_denied"}
    expected = "google_login_cancelled" if failure == "cancelled" else "invalid_oauth_state"
    assert callback(client, **params).json == {"error": expected}
    post.assert_not_called()
    verify.assert_not_called()
    save.assert_not_called()


@pytest.mark.parametrize("failure", ["token endpoint", "signature", "nonce", "subject"])
def test_google_callback_rejects_provider_failures_without_creating_user(client, provider, failure):
    post, verify, save = provider
    params = start(client)
    verify.return_value = {"sub": "123", "nonce": params["nonce"]}
    if failure == "token endpoint":
        post.return_value.status_code = 400
    elif failure == "signature":
        verify.side_effect = ValueError("private provider detail")
    elif failure == "nonce":
        verify.return_value["nonce"] = "different"
    else:
        verify.return_value["sub"] = "../invalid"
    response = callback(client, state=params["state"], code="authorization-code")
    status, error = (502, "google_login_failed") if failure == "token endpoint" else (401, "google_identity_invalid")
    assert response.status_code == status
    assert response.json == {"error": error}
    save.assert_not_called()
    assert client.get("/api/auth/me", base_url="https://example.web.app").status_code == 401


def test_google_is_advertised_only_when_configured(client):
    assert client.get("/api/auth/me").headers["X-LinguaLoop-Google-Sign-In"] == "available"
    client.application.config["GOOGLE_OAUTH_CLIENT_SECRET"] = None
    assert "X-LinguaLoop-Google-Sign-In" not in client.get("/api/auth/me").headers
    assert client.get("/api/auth/google/login").status_code == 503
