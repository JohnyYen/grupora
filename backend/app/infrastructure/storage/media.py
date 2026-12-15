"""Local media storage with binary signature validation and checksums."""

from __future__ import annotations

import hashlib
import re
import uuid
from dataclasses import dataclass
from pathlib import Path

from app.core.exceptions.errors import ValidationError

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


class MediaStorage:
    def __init__(self, root: Path):
        self.root = root

    def _safe_name(self, filename: str) -> str:
        name = Path(filename or "image").name
        cleaned = _SAFE_NAME_RE.sub("-", name).strip("-.") or "image"
        return cleaned[:120]

    def save(
        self, post_id: uuid.UUID, filename: str, data: bytes, declared_mime: str | None
    ) -> StoredMedia:
        mime = detect_image_mime(data)
        if mime is None:
            raise ValidationError("Unsupported file type. Allowed: PNG, JPEG, GIF, WEBP")
        if declared_mime and declared_mime.split(";")[0] != mime:
            raise ValidationError(
                f"Declared content type {declared_mime!r} does not match the file contents ({mime})"
            )
        directory = self.root / str(post_id)
        directory.mkdir(parents=True, exist_ok=True)
        stored_name = f"{uuid.uuid4().hex}{ALLOWED_TYPES[mime]}"
        path = directory / stored_name
        path.write_bytes(data)
        relative = path.relative_to(self.root).as_posix()
        return StoredMedia(
            file_name=self._safe_name(filename),
            relative_path=relative,
            mime_type=mime,
            file_size=len(data),
            checksum=sha256_bytes(data),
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
