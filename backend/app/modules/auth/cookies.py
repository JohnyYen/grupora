from __future__ import annotations

from datetime import UTC, datetime

from fastapi import Request, Response

from app.core.config.settings import settings

SESSION_COOKIE_NAME = "grupora_session"


def set_session_cookie(
    response: Response,
    request: Request,
    token: str,
    expires_at: datetime,
) -> None:
    # CSRF mitigation: SameSite=Lax keeps the cookie off cross-site form posts,
    # and the API only accepts JSON bodies, which a plain HTML form cannot send.
    secure = request.url.scheme == "https" or settings.environment == "production"
    max_age = max(0, int((expires_at - datetime.now(UTC)).total_seconds()))
    response.set_cookie(
        SESSION_COOKIE_NAME,
        token,
        max_age=max_age,
        path="/",
        httponly=True,
        samesite="lax",
        secure=secure,
    )


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(SESSION_COOKIE_NAME, path="/")
