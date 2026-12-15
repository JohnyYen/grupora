from __future__ import annotations

import pytest

from app.core.exceptions.errors import ValidationError
from app.modules.groups.domain import (
    TargetKind,
    extract_external_id,
    normalize_facebook_url,
    validate_target_url,
)


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("https://www.facebook.com/groups/12345/", "https://facebook.com/groups/12345"),
        ("facebook.com/groups/my.group", "https://facebook.com/groups/my.group"),
        ("http://m.facebook.com/groups/12345?ref=share", "https://facebook.com/groups/12345"),
        ("https://facebook.com/groups/?id=999", "https://facebook.com/groups/999"),
        (
            "https://www.facebook.com/groups/12345/posts/678",
            "https://facebook.com/groups/12345/posts/678",
        ),
        ("https://www.facebook.com/MyPage/", "https://facebook.com/MyPage"),
        ("https://www.facebook.com/profile.php?id=42", "https://facebook.com/profile.php?id=42"),
        ("https://www.fb.com/groups/1", "https://facebook.com/groups/1"),
    ],
)
def test_normalize_facebook_url(raw: str, expected: str) -> None:
    assert normalize_facebook_url(raw) == expected


def test_normalize_rejects_empty() -> None:
    with pytest.raises(ValidationError):
        normalize_facebook_url("   ")


def test_normalize_rejects_non_facebook_hosts() -> None:
    with pytest.raises(ValidationError):
        normalize_facebook_url("https://example.com/groups/1")


def test_validate_target_url_group_requires_groups_path() -> None:
    with pytest.raises(ValidationError):
        validate_target_url("https://facebook.com/MyPage", TargetKind.GROUP)
    validate_target_url("https://facebook.com/groups/1", TargetKind.GROUP)


def test_validate_target_url_page_rejects_groups_path() -> None:
    with pytest.raises(ValidationError):
        validate_target_url("https://facebook.com/groups/1", TargetKind.PAGE)
    validate_target_url("https://facebook.com/MyPage", TargetKind.PAGE)


def test_extract_external_id() -> None:
    assert extract_external_id("https://facebook.com/groups/12345", TargetKind.GROUP) == "12345"
    assert extract_external_id("https://facebook.com/groups/slug", TargetKind.GROUP) is None
    assert extract_external_id("https://facebook.com/MyPage", TargetKind.PAGE) == "MyPage"
    assert extract_external_id("https://facebook.com/profile.php?id=42", TargetKind.PAGE) == "42"
