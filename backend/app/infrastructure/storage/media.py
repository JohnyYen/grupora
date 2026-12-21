"""Media storage providers with binary signature validation and checksums.

Both providers implement the same contract. The local provider keeps the
existing filesystem layout; the Supabase provider stores the same object keys
in a Storage bucket so the API never depends on a persistent local disk.
"""

from __future__ import annotations

import hashlib
import re
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol, runtime_checkable
from urllib.parse import quote

import httpx

from app.core.exceptions.errors import StorageError, ValidationError

ALLOWED_TYPES: dict[str, str] = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/gif": ".gif",
    "image/webp": ".webp",
}

_SAFE_NAME_RE = re.compile(r"[^A-Za-z0-9._-]+")


@dataclass(frozen=True)
class StoredMedia:
    file_name: str
    relative_path: str
    mime_type: str
    file_size: int
    checksum: str


@dataclass(frozen=True)
class ValidatedUpload:
    file_name: str
    mime_type: str
    extension: str
    file_size: int
    checksum: str


def detect_image_mime(data: bytes) -> str | None:
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith((b"GIF87a", b"GIF89a")):
        return "image/gif"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def safe_file_name(filename: str) -> str:
    name = Path(filename or "image").name
    cleaned = _SAFE_NAME_RE.sub("-", name).strip("-.") or "image"
    return cleaned[:120]


def validate_upload(filename: str, data: bytes, declared_mime: str | None) -> ValidatedUpload:
    """Validate the binary signature and declared type, then checksum the bytes."""

    mime = detect_image_mime(data)
    if mime is None:
        raise ValidationError("Unsupported file type. Allowed: PNG, JPEG, GIF, WEBP")
    if declared_mime and declared_mime.split(";")[0] != mime:
        raise ValidationError(
            f"Declared content type {declared_mime!r} does not match the file contents ({mime})"
        )
    return ValidatedUpload(
        file_name=safe_file_name(filename),
        mime_type=mime,
        extension=ALLOWED_TYPES[mime],
        file_size=len(data),
        checksum=sha256_bytes(data),
    )


@runtime_checkable
class MediaStorageProvider(Protocol):
    """Contract shared by every media backend.

    Paths are opaque object keys returned by ``save``/``copy`` and are stored in
    the database. ``read`` raises ``FileNotFoundError`` for a missing object and
    ``verify`` returns ``False`` instead.
    """

    def save(
        self, post_id: uuid.UUID, filename: str, data: bytes, declared_mime: str | None
    ) -> StoredMedia: ...

    def read(self, relative_path: str) -> bytes: ...

    def verify(self, relative_path: str, checksum: str) -> bool: ...

    def delete(self, relative_path: str) -> None: ...

    def copy(self, source_relative: str, namespace: str) -> str: ...

    def describe(self) -> str: ...


class MediaStorage:
    """Local filesystem provider (development, Docker and self-hosted)."""

    def __init__(self, root: Path):
        self.root = root

    def describe(self) -> str:
        return str(self.root)

    def save(
        self, post_id: uuid.UUID, filename: str, data: bytes, declared_mime: str | None
    ) -> StoredMedia:
        upload = validate_upload(filename, data, declared_mime)
        directory = self.root / str(post_id)
        directory.mkdir(parents=True, exist_ok=True)
        stored_name = f"{uuid.uuid4().hex}{upload.extension}"
        path = directory / stored_name
        path.write_bytes(data)
        relative = path.relative_to(self.root).as_posix()
        return StoredMedia(
            file_name=upload.file_name,
            relative_path=relative,
            mime_type=upload.mime_type,
            file_size=upload.file_size,
            checksum=upload.checksum,
        )

    def path_for(self, relative_path: str) -> Path:
        root = self.root.resolve()
        path = (self.root / relative_path).resolve()
        if not path.is_relative_to(root):
            raise ValidationError("Invalid media path")
        return path

    def read(self, relative_path: str) -> bytes:
        path = self.path_for(relative_path)
        if not path.is_file():
            raise FileNotFoundError(relative_path)
        return path.read_bytes()

    def verify(self, relative_path: str, checksum: str) -> bool:
        try:
            return sha256_bytes(self.read(relative_path)) == checksum
        except FileNotFoundError:
            return False

    def delete(self, relative_path: str) -> None:
        path = self.path_for(relative_path)
        path.unlink(missing_ok=True)

    def copy(self, source_relative: str, namespace: str) -> str:
        data = self.read(source_relative)
        directory = self.root / namespace
        directory.mkdir(parents=True, exist_ok=True)
        suffix = Path(source_relative).suffix
        destination = directory / f"{uuid.uuid4().hex}{suffix}"
        destination.write_bytes(data)
        return destination.relative_to(self.root).as_posix()


def normalize_object_key(relative_path: str) -> str:
    """Reject traversal and empty keys before they reach an object store."""

    path = relative_path.replace("\\", "/").strip("/")
    parts = [part for part in path.split("/") if part not in ("", ".")]
    if not parts or any(part == ".." for part in parts):
        raise ValidationError("Invalid media path")
    return "/".join(parts)


class SupabaseMediaStorage:
    """Supabase Storage provider using the server-side secret key.

    The secret key bypasses Storage RLS policies and must never be exposed to
    the frontend. Object keys mirror the local layout (``<post_id>/<hex>.<ext>``
    and ``campaigns/<id>/<hex>.<ext>``) so switching providers keeps the same
    database values meaningful.
    """

    def __init__(
        self,
        base_url: str,
        secret_key: str,
        bucket: str,
        *,
        timeout: float = 30.0,
        http_client: httpx.Client | None = None,
    ):
        self.base_url = base_url.rstrip("/")
        self.secret_key = secret_key
        self.bucket = bucket
        self.timeout = timeout
        self._http_client = http_client

    def describe(self) -> str:
        return f"supabase://{self.bucket}"

    # ----------------------------------------------------------- transport

    def _request(self, method: str, url: str, **kwargs) -> httpx.Response:
        if self._http_client is not None:
            return self._http_client.request(method, url, **kwargs)
        with httpx.Client(timeout=self.timeout) as client:
            return client.request(method, url, **kwargs)

    def _headers(self, extra: dict[str, str] | None = None) -> dict[str, str]:
        headers = {
            "apikey": self.secret_key,
            "Authorization": f"Bearer {self.secret_key}",
        }
        if extra:
            headers.update(extra)
        return headers

    def _object_url(self, path: str) -> str:
        return f"{self.base_url}/storage/v1/object/{self.bucket}/{quote(path, safe='/')}"

    def _authenticated_url(self, path: str) -> str:
        return (
            f"{self.base_url}/storage/v1/object/authenticated/{self.bucket}/{quote(path, safe='/')}"
        )

    @staticmethod
    def _failure(action: str, path: str, response: httpx.Response) -> StorageError:
        return StorageError(
            f"Supabase Storage could not {action} {path!r} (HTTP {response.status_code})"
        )

    def _upload(self, path: str, data: bytes, mime_type: str) -> None:
        response = self._request(
            "POST",
            self._object_url(path),
            content=data,
            headers=self._headers({"Content-Type": mime_type, "x-upsert": "true"}),
        )
        if response.status_code >= 400:
            raise self._failure("upload", path, response)

    # -------------------------------------------------------------- contract

    def save(
        self, post_id: uuid.UUID, filename: str, data: bytes, declared_mime: str | None
    ) -> StoredMedia:
        upload = validate_upload(filename, data, declared_mime)
        path = f"{post_id}/{uuid.uuid4().hex}{upload.extension}"
        self._upload(path, data, upload.mime_type)
        return StoredMedia(
            file_name=upload.file_name,
            relative_path=path,
            mime_type=upload.mime_type,
            file_size=upload.file_size,
            checksum=upload.checksum,
        )

    def read(self, relative_path: str) -> bytes:
        path = normalize_object_key(relative_path)
        response = self._request("GET", self._authenticated_url(path), headers=self._headers())
        if response.status_code == 404:
            raise FileNotFoundError(relative_path)
        if response.status_code >= 400:
            raise self._failure("download", path, response)
        return response.content

    def verify(self, relative_path: str, checksum: str) -> bool:
        try:
            return sha256_bytes(self.read(relative_path)) == checksum
        except FileNotFoundError:
            return False

    def delete(self, relative_path: str) -> None:
        path = normalize_object_key(relative_path)
        response = self._request("DELETE", self._object_url(path), headers=self._headers())
        if response.status_code == 404:
            return
        if response.status_code >= 400:
            raise self._failure("delete", path, response)

    def copy(self, source_relative: str, namespace: str) -> str:
        data = self.read(source_relative)
        mime = detect_image_mime(data) or "application/octet-stream"
        directory = normalize_object_key(namespace)
        suffix = Path(source_relative).suffix
        destination = f"{directory}/{uuid.uuid4().hex}{suffix}"
        self._upload(destination, data, mime)
        return destination
