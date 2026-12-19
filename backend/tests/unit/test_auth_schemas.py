from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.modules.auth.schemas import LoginRequest, RegisterRequest, SetupRequest

AccountSchema = type[SetupRequest] | type[RegisterRequest]
ACCOUNT_SCHEMAS = [SetupRequest, RegisterRequest]


@pytest.mark.parametrize("schema", ACCOUNT_SCHEMAS)
def test_valid_password_is_accepted(schema: AccountSchema) -> None:
    request = schema(email="owner@example.com", password="supersecret1")
    assert request.password == "supersecret1"


@pytest.mark.parametrize("schema", ACCOUNT_SCHEMAS)
@pytest.mark.parametrize("password", [" " * 8, "\t" * 8, "   \n   \t "])
def test_whitespace_only_password_is_rejected(schema: AccountSchema, password: str) -> None:
    with pytest.raises(ValidationError):
        schema(email="owner@example.com", password=password)


@pytest.mark.parametrize("schema", ACCOUNT_SCHEMAS)
@pytest.mark.parametrize("password", ["owner@example.com", "OWNER@EXAMPLE.COM"])
def test_password_equal_to_email_is_rejected(schema: AccountSchema, password: str) -> None:
    with pytest.raises(ValidationError):
        schema(email="owner@example.com", password=password)


@pytest.mark.parametrize("schema", ACCOUNT_SCHEMAS)
@pytest.mark.parametrize("password", ["password", "12345678", "qwerty123", "PASSWORD"])
def test_common_password_is_rejected(schema: AccountSchema, password: str) -> None:
    with pytest.raises(ValidationError):
        schema(email="owner@example.com", password=password)


def test_login_request_does_not_enforce_password_policy() -> None:
    request = LoginRequest(email="owner@example.com", password="short")
    assert request.password == "short"
