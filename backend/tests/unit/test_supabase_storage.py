from __future__ import annotations

import uuid
from collections.abc import Callable
from pathlib import Path

import httpx
import pytest

from app.core.config.settings import settings
from app.core.exceptions.errors import StorageError, ValidationError
from app.infrastructure.storage import get_media_storage
from app.infrastructure.storage.media import (
    MediaStorage,
    SupabaseMediaStorage,
    sha256_bytes,
)
from tests.unit.test_media_storage import PNG_1PX

BUCKET = "grupora-media"
SECRET = "service-role-secret"


class FakeSupabase:
    """In-memory Storage REST API that records every request."""

    def __init__(self, *, fail_uploads: bool = False):
        self.objects: dict[str, bytes] = {}
        self.requests: list[httpx.Request] = []
        self.fail_uploads = fail_uploads

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        prefix = f"/storage/v1/object/{BUCKET}/"
        authenticated = f"/storage/v1/object/authenticated/{BUCKET}/"
        path = request.url.path

        if request.method == "POST":
            if self.fail_uploads:
                return httpx.Response(500, json={"message": "boom"})
            key = path.removeprefix(prefix)
            self.objects[key] = request.content
            return httpx.Response(200, json={"Key": f"{BUCKET}/{key}"})
        if request.method == "GET":
            key = path.removeprefix(authenticated)
            if key not in self.objects:
                return httpx.Response(404, json={"message": "not found"})
            return httpx.Response(200, content=self.objects[key])
        if request.method == "DELETE":
            key = path.removeprefix(prefix)
            self.objects.pop(key, None)
            return httpx.Response(200, json={"message": "Successfully deleted"})
        return httpx.Response(405)


def make_storage(
    handler: Callable[[httpx.Request], httpx.Response],
) -> SupabaseMediaStorage:
    client = httpx.Client(transport=httpx.MockTransport(handler))
    return SupabaseMediaStorage("https://project.supabase.co", SECRET, BUCKET, http_client=client)


def test_save_uploads_a_validated_object() -> None:
    fake = FakeSupabase()
    storage = make_storage(fake)
    post_id = uuid.uuid4()

    stored = storage.save(post_id, "../../evil.png", PNG_1PX, "image/png")

    assert stored.file_name == "evil.png"
    assert stored.mime_type == "image/png"
    assert stored.checksum == sha256_bytes(PNG_1PX)
    assert stored.relative_path.startswith(f"{post_id}/")
    assert stored.relative_path.endswith(".png")

    upload = fake.requests[0]
    assert upload.method == "POST"
    assert upload.url.path == f"/storage/v1/object/{BUCKET}/{stored.relative_path}"
    assert upload.headers["authorization"] == f"Bearer {SECRET}"
    assert upload.headers["apikey"] == SECRET
    assert upload.headers["content-type"] == "image/png"
    assert upload.content == PNG_1PX


def test_save_rejects_invalid_content_before_any_request() -> None:
    fake = FakeSupabase()
    storage = make_storage(fake)
    post_id = uuid.uuid4()

    with pytest.raises(ValidationError):
        storage.save(post_id, "notes.txt", b"plain text", "text/plain")
    with pytest.raises(ValidationError):
        storage.save(post_id, "fake.jpg", PNG_1PX, "image/jpeg")
    assert fake.requests == []


def test_read_verify_and_delete_roundtrip() -> None:
    fake = FakeSupabase()
    storage = make_storage(fake)
    stored = storage.save(uuid.uuid4(), "pixel.png", PNG_1PX, None)

    assert storage.read(stored.relative_path) == PNG_1PX
    assert storage.verify(stored.relative_path, stored.checksum)
    assert not storage.verify(stored.relative_path, "0" * 64)

    storage.delete(stored.relative_path)

    assert not storage.verify(stored.relative_path, stored.checksum)
    with pytest.raises(FileNotFoundError):
        storage.read(stored.relative_path)


def test_copy_keeps_bytes_under_a_namespace() -> None:
    fake = FakeSupabase()
    storage = make_storage(fake)
    stored = storage.save(uuid.uuid4(), "pixel.png", PNG_1PX, None)

    copied = storage.copy(stored.relative_path, "campaigns/abc")

    assert copied.startswith("campaigns/abc/")
    assert copied.endswith(".png")
    assert storage.read(copied) == PNG_1PX


def test_object_keys_reject_traversal() -> None:
    fake = FakeSupabase()
    storage = make_storage(fake)

    with pytest.raises(ValidationError):
        storage.read("../../etc/passwd")
    assert fake.requests == []


def test_backend_failures_surface_as_storage_errors() -> None:
    storage = make_storage(FakeSupabase(fail_uploads=True))

    with pytest.raises(StorageError):
        storage.save(uuid.uuid4(), "pixel.png", PNG_1PX, None)


def test_factory_selects_the_configured_provider(monkeypatch, tmp_path: Path) -> None:
    monkeypatch.setattr(settings, "storage_provider", "local")
    monkeypatch.setattr(settings, "media_root", tmp_path)
    local = get_media_storage()
    assert isinstance(local, MediaStorage)
    assert local.describe() == str(tmp_path)

    monkeypatch.setattr(settings, "storage_provider", "supabase")
    monkeypatch.setattr(settings, "supabase_url", "https://project.supabase.co")
    monkeypatch.setattr(settings, "supabase_service_role_key", SECRET)
    monkeypatch.setattr(settings, "supabase_storage_bucket", BUCKET)
    remote = get_media_storage()
    assert isinstance(remote, SupabaseMediaStorage)
    assert remote.describe() == f"supabase://{BUCKET}"
