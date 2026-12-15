from __future__ import annotations

import uuid
from pathlib import Path

import pytest

from app.core.exceptions.errors import ValidationError
from app.infrastructure.storage.media import MediaStorage, detect_image_mime, sha256_bytes

PNG_1PX = bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4"
    "890000000d49444154789c626001000000ffff03000006000557bfabd4000000"
    "0049454e44ae426082"
)


def test_detect_image_mime() -> None:
    assert detect_image_mime(PNG_1PX) == "image/png"
    assert detect_image_mime(b"\xff\xd8\xffrest") == "image/jpeg"
    assert detect_image_mime(b"GIF89a...") == "image/gif"
    assert detect_image_mime(b"RIFF1234WEBP") == "image/webp"
    assert detect_image_mime(b"not an image") is None


def test_save_and_verify(tmp_path: Path) -> None:
    storage = MediaStorage(tmp_path)
    post_id = uuid.uuid4()
    stored = storage.save(post_id, "../../evil.png", PNG_1PX, "image/png")
    assert stored.mime_type == "image/png"
    assert stored.file_name == "evil.png"
    assert stored.checksum == sha256_bytes(PNG_1PX)
    assert storage.verify(stored.relative_path, stored.checksum)
    assert storage.read(stored.relative_path) == PNG_1PX


def test_save_rejects_unsupported_content(tmp_path: Path) -> None:
    storage = MediaStorage(tmp_path)
    with pytest.raises(ValidationError):
        storage.save(uuid.uuid4(), "file.txt", b"plain text", "text/plain")


def test_save_rejects_mime_mismatch(tmp_path: Path) -> None:
    storage = MediaStorage(tmp_path)
    with pytest.raises(ValidationError):
        storage.save(uuid.uuid4(), "fake.jpg", PNG_1PX, "image/jpeg")


def test_path_traversal_is_blocked(tmp_path: Path) -> None:
    storage = MediaStorage(tmp_path / "media")
    with pytest.raises(ValidationError):
        storage.path_for("../../etc/passwd")


def test_verify_detects_corruption(tmp_path: Path) -> None:
    storage = MediaStorage(tmp_path)
    stored = storage.save(uuid.uuid4(), "ok.png", PNG_1PX, None)
    path = storage.path_for(stored.relative_path)
    path.write_bytes(PNG_1PX + b"tampered")
    assert not storage.verify(stored.relative_path, stored.checksum)
