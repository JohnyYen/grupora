from __future__ import annotations

from httpx import AsyncClient

from tests.helpers import create_post
from tests.unit.test_media_storage import PNG_1PX


async def test_post_lifecycle(client: AsyncClient, auth: dict[str, str]) -> None:
    post = await create_post(client, auth, text="Original content", title="Launch")
    assert post["content_type"] == "TEXT"
    assert post["status"] == "DRAFT"

    updated = await client.patch(
        f"/api/posts/{post['id']}", json={"content": "Edited", "status": "READY"}, headers=auth
    )
    assert updated.json()["content"] == "Edited"
    assert updated.json()["status"] == "READY"

    duplicate = await client.post(f"/api/posts/{post['id']}/duplicate", headers=auth)
    assert duplicate.status_code == 201
    assert duplicate.json()["title"] == "Launch (copy)"
    assert duplicate.json()["status"] == "DRAFT"
    assert duplicate.json()["id"] != post["id"]

    deleted = await client.delete(f"/api/posts/{post['id']}", headers=auth)
    assert deleted.status_code == 204


async def test_media_upload_validation_and_download(
    client: AsyncClient, auth: dict[str, str]
) -> None:
    post = await create_post(client, auth)

    invalid = await client.post(
        f"/api/posts/{post['id']}/media",
        files={"file": ("notes.txt", b"not an image", "text/plain")},
        headers=auth,
    )
    assert invalid.status_code == 422

    uploaded = await client.post(
        f"/api/posts/{post['id']}/media",
        files={"file": ("pixel.png", PNG_1PX, "image/png")},
        headers=auth,
    )
    assert uploaded.status_code == 201, uploaded.text
    media = uploaded.json()

    detail = await client.get(f"/api/posts/{post['id']}", headers=auth)
    assert detail.json()["content_type"] == "TEXT_IMAGE"
    assert len(detail.json()["media"]) == 1

    download = await client.get(f"/api/posts/{post['id']}/media/{media['id']}/file", headers=auth)
    assert download.status_code == 200
    assert download.content == PNG_1PX

    deleted = await client.delete(f"/api/posts/{post['id']}/media/{media['id']}", headers=auth)
    assert deleted.status_code == 204
    detail = await client.get(f"/api/posts/{post['id']}", headers=auth)
    assert detail.json()["content_type"] == "TEXT"
