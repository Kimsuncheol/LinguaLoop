import hashlib
import os
import re
import secrets
import time
from base64 import urlsafe_b64encode
from functools import partial
from urllib.parse import urlencode
import requests
from flask import Blueprint, current_app, jsonify, redirect, request, session
from google.auth.exceptions import GoogleAuthError, TransportError
from google.auth.transport.requests import Request as GoogleRequest
from google.oauth2.id_token import verify_oauth2_token
from psycopg import Error as PostgresError
from ..services import postgres
from ..services.firebase import save_user as save_firestore_user

auth = Blueprint("auth", __name__)


def save_user(user):
    if current_app.config["DATABASE_URL"]:
        postgres.save_user(user)
    else:
        save_firestore_user(user)


@auth.get("/kakao/login")
def login():
    key = os.getenv("KAKAO_REST_API_KEY")
    uri = os.getenv("KAKAO_REDIRECT_URI")
    if not key or not uri:
        return jsonify(error="kakao_not_configured"), 503
    state = secrets.token_urlsafe(32)
    session["oauth_state"] = state
    session["oauth_started"] = time.time()
    return redirect("https://kauth.kakao.com/oauth/authorize?" + urlencode({
        "client_id": key, "redirect_uri": uri, "response_type": "code", "state": state,
    }))

@auth.get("/kakao/callback")
def callback():
    expected = session.pop("oauth_state", None)
    started = session.pop("oauth_started", 0)
    state = request.args.get("state", "")
    if not expected or not secrets.compare_digest(expected, state) or time.time() - started > 600:
        return jsonify(error="invalid_oauth_state"), 400
    if request.args.get("error") or not request.args.get("code"):
        return jsonify(error="kakao_login_cancelled"), 400
    payload = {
        "grant_type": "authorization_code", "client_id": os.environ["KAKAO_REST_API_KEY"],
        "redirect_uri": os.environ["KAKAO_REDIRECT_URI"], "code": request.args["code"],
    }
    if os.getenv("KAKAO_CLIENT_SECRET"):
        payload["client_secret"] = os.environ["KAKAO_CLIENT_SECRET"]
    token_response = requests.post("https://kauth.kakao.com/oauth/token", data=payload, timeout=10)
    token_response.raise_for_status()
    profile_response = requests.get("https://kapi.kakao.com/v2/user/me", headers={
        "Authorization": f"Bearer {token_response.json()['access_token']}"
    }, timeout=10)
    profile_response.raise_for_status()
    profile = profile_response.json()
    user = {"id": f"kakao:{profile['id']}", "name": profile.get("properties", {}).get("nickname", "Learner")}
    return sign_in(user)


def sign_in(user):
    try:
        save_user(user)
    except PostgresError as error:
        current_app.logger.warning("Account persistence failed: %s", type(error).__name__)
        return jsonify(error="account_storage_unavailable"), 503
    session.clear()
    session.permanent = True
    session["user"] = user
    return redirect(current_app.config["FRONTEND_URL"])


def google_config():
    return tuple(current_app.config[key] for key in (
        "GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET", "GOOGLE_OAUTH_REDIRECT_URI",
    ))


@auth.get("/google/login")
def google_login():
    client_id, client_secret, redirect_uri = google_config()
    if not all((client_id, client_secret, redirect_uri)):
        return jsonify(error="google_not_configured"), 503
    state = secrets.token_urlsafe(32)
    nonce = secrets.token_urlsafe(32)
    verifier = secrets.token_urlsafe(48)
    session["google_oauth"] = {
        "state": state, "nonce": nonce, "verifier": verifier, "started": time.time(),
    }
    challenge = urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    return redirect("https://accounts.google.com/o/oauth2/v2/auth?" + urlencode({
        "client_id": client_id, "redirect_uri": redirect_uri, "response_type": "code",
        "scope": "openid profile", "state": state, "nonce": nonce,
        "code_challenge": challenge, "code_challenge_method": "S256",
    }))


@auth.get("/google/callback")
def google_callback():
    pending = session.pop("google_oauth", None)
    state = request.args.get("state", "")
    if (
        not pending
        or not secrets.compare_digest(pending["state"].encode(), state.encode())
        or time.time() - pending["started"] > 600
    ):
        return jsonify(error="invalid_oauth_state"), 400
    code = request.args.get("code")
    if request.args.get("error") or not code:
        return jsonify(error="google_login_cancelled"), 400
    client_id, client_secret, redirect_uri = google_config()
    if not all((client_id, client_secret, redirect_uri)):
        return jsonify(error="google_not_configured"), 503
    try:
        response = requests.post("https://oauth2.googleapis.com/token", data={
            "grant_type": "authorization_code", "client_id": client_id,
            "client_secret": client_secret, "redirect_uri": redirect_uri,
            "code": code, "code_verifier": pending["verifier"],
        }, timeout=10, allow_redirects=False)
        if response.status_code != 200:
            return jsonify(error="google_login_failed"), 502
        payload = response.json()
        token = payload.get("id_token") if isinstance(payload, dict) else None
        if not isinstance(token, str) or not token:
            return jsonify(error="google_login_failed"), 502
        with requests.Session() as transport:
            claims = verify_oauth2_token(
                token, partial(GoogleRequest(session=transport), timeout=10), audience=client_id,
            )
    except (requests.RequestException, TransportError):
        return jsonify(error="google_login_failed"), 502
    except (GoogleAuthError, ValueError):
        return jsonify(error="google_identity_invalid"), 401
    subject = claims.get("sub")
    if (
        claims.get("nonce") != pending["nonce"]
        or not isinstance(subject, str)
        or not re.fullmatch(r"[A-Za-z0-9_-]{1,255}", subject)
    ):
        return jsonify(error="google_identity_invalid"), 401
    name = claims.get("name")
    display_name = name.strip()[:200] if isinstance(name, str) else ""
    return sign_in({"id": f"google:{subject}", "name": display_name or "Learner"})


@auth.get("/me")
def me():
    if "user" not in session:
        response = jsonify(error="unauthenticated")
        response.status_code = 401
    else:
        response = jsonify(session["user"])
    if all(google_config()):
        response.headers["X-LinguaLoop-Google-Sign-In"] = "available"
    return response

@auth.post("/logout")
def logout():
    session.clear()
    return "", 204
