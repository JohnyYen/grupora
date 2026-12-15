"""Group domain rules: Facebook URL normalization, identity and validation.

Pure functions with no persistence or framework dependencies.
"""

from __future__ import annotations

import re
from enum import StrEnum
from urllib.parse import parse_qs, urlsplit, urlunsplit

from app.core.exceptions.errors import ValidationError

FACEBOOK_HOSTS = {
    "facebook.com",
    "m.facebook.com",
    "web.facebook.com",
    "mbasic.facebook.com",
    "fb.com",
    "m.fb.com",
}

_GROUP_ID_RE = re.compile(r"^/groups/(\d+)(?:/|$)")
_PROFILE_ID_RE = re.compile(r"^/profile\.php$")


class GroupStatus(StrEnum):
    ACTIVE = "ACTIVE"
    INACTIVE = "INACTIVE"


class TargetKind(StrEnum):
    GROUP = "GROUP"
    PAGE = "PAGE"


def _canonical_host(raw_host: str) -> str:
    host = raw_host.lower().split(":")[0]
    host = host.removeprefix("www.")
    if host.endswith(".fb.com") or host == "fb.com":
        return "facebook.com"
    return host


def normalize_facebook_url(raw: str) -> str:
    """Return a canonical URL used as the unique identity of a destination.

    Rules: https scheme, canonical host, tracking query parameters dropped,
    `/groups/?id=N` rewritten to `/groups/N`, trailing slash removed.
    """
    text = (raw or "").strip()
    if not text:
        raise ValidationError("Group URL is required")
    if not text.startswith(("http://", "https://")):
        text = f"https://{text}"

    parts = urlsplit(text)
    host = _canonical_host(parts.netloc)
    if host not in FACEBOOK_HOSTS and host != "facebook.com":
        raise ValidationError("Only Facebook URLs are supported")

    path = re.sub(r"/{2,}", "/", parts.path or "/")
    query = parse_qs(parts.query)
    kept_query = ""

    if path.rstrip("/") in ("/groups", "") and "id" in query:
        group_id = query["id"][0]
        path = f"/groups/{group_id}"
    elif _PROFILE_ID_RE.match(path) and "id" in query:
        kept_query = f"id={query['id'][0]}"

    path = path.rstrip("/") or "/"
    return urlunsplit(("https", "facebook.com", path, kept_query, ""))


def validate_target_url(normalized_url: str, kind: TargetKind) -> None:
    path = urlsplit(normalized_url).path
    is_group_url = path == "/groups" or path.startswith("/groups/")
    if kind is TargetKind.GROUP and not is_group_url:
        raise ValidationError("A GROUP destination must use a /groups/ Facebook URL")
    if kind is TargetKind.PAGE and is_group_url:
        raise ValidationError("A PAGE destination cannot use a /groups/ Facebook URL")


def extract_external_id(normalized_url: str, kind: TargetKind) -> str | None:
    parts = urlsplit(normalized_url)
    if kind is TargetKind.GROUP:
        match = _GROUP_ID_RE.match(parts.path + "/")
        if match:
            return match.group(1)
        query_id = parse_qs(parts.query).get("id")
        return query_id[0] if query_id else None
    if _PROFILE_ID_RE.match(parts.path):
        query_id = parse_qs(parts.query).get("id")
        return query_id[0] if query_id else None
    slug = parts.path.strip("/").split("/")[0] if parts.path.strip("/") else None
    return slug
