"""Official Meta Graph API adapter.

Only supports what Meta officially supports here: publishing to Facebook
Pages with a Page access token. Groups are not supported and never will be
routed here by mistake (supports() checks the destination kind).
"""

from __future__ import annotations

import httpx

from app.core.config.settings import settings
from app.core.security.crypto import decrypt_secret
from app.infrastructure.publishers.base import (
    PublishOutcome,
    PublishRequest,
    PublishResult,
)
from app.infrastructure.storage.media import MediaStorage
from app.modules.accounts.models import ConnectionType
from app.modules.groups.domain import TargetKind


class OfficialGraphAdapter:
    name = "official_graph"

    def supports(self, request: PublishRequest) -> bool:
        account = request.account
        return (
            request.group.target_kind is TargetKind.PAGE
            and account is not None
            and account.connection_type is ConnectionType.PAGE_TOKEN
            and bool(account.access_token_encrypted)
            and bool(request.group.external_id or account.external_account_id)
        )

    def validate(self, request: PublishRequest) -> list[str]:
        errors: list[str] = []
        if not request.snapshot_text().strip() and not request.snapshot_media():
            errors.append("The approved content is empty")
        if len(request.snapshot_media()) > 10:
            errors.append("Facebook accepts at most 10 images per post")
        return errors

    async def publish(self, request: PublishRequest) -> PublishResult:
        errors = self.validate(request)
        if errors:
            return PublishResult(
                outcome=PublishOutcome.FAILED, message="; ".join(errors), retryable=False
            )
        assert request.account is not None and request.account.access_token_encrypted
        token = decrypt_secret(request.account.access_token_encrypted)
        # The token belongs to a concrete page: its id is authoritative.
        page_id = request.account.external_account_id or request.group.external_id
        if not page_id:
            return PublishResult(
                outcome=PublishOutcome.FAILED,
                message="No page id configured for this destination",
                retryable=False,
            )

        base = settings.facebook_graph_url.rstrip("/")
        storage = MediaStorage(settings.media_root)

        try:
            async with httpx.AsyncClient(timeout=60) as client:
                attached: list[dict[str, str]] = []
                for item in request.snapshot_media():
                    path = item.get("path")
                    if not path or not storage.verify(path, item.get("checksum", "")):
                        return PublishResult(
                            outcome=PublishOutcome.FAILED,
                            message=f"Media integrity check failed for {item.get('file_name')}",
                            retryable=False,
                        )
                    data = storage.read(path)
                    response = await client.post(
                        f"{base}/{page_id}/photos",
                        data={"published": "false", "access_token": token},
                        files={
                            "source": (
                                item.get("file_name", "image"),
                                data,
                                item.get("mime_type", "application/octet-stream"),
                            )
                        },
                    )
                    if response.status_code >= 500:
                        return PublishResult(
                            outcome=PublishOutcome.UNKNOWN,
                            message="Graph API failed while uploading media; outcome unknown",
                        )
                    if response.status_code >= 400:
                        return PublishResult(
                            outcome=PublishOutcome.FAILED,
                            message=self._error_message(response),
                            retryable=response.status_code == 429,
                        )
                    attached.append({"media_fbid": str(response.json()["id"])})

                payload: dict[str, str] = {"message": request.snapshot_text()}
                if attached:
                    import json

                    payload["attached_media"] = json.dumps(attached)
                response = await client.post(
                    f"{base}/{page_id}/feed",
                    data={**payload, "access_token": token},
                )
        except httpx.ConnectError:
            return PublishResult(
                outcome=PublishOutcome.FAILED,
                message="Could not connect to the Facebook Graph API",
                retryable=True,
            )
        except httpx.TimeoutException:
            return PublishResult(
                outcome=PublishOutcome.UNKNOWN,
                message="Graph API timed out; the post may or may not have been created",
            )
        except httpx.HTTPError:
            return PublishResult(
                outcome=PublishOutcome.UNKNOWN,
                message="Facebook Graph API transport error; outcome unknown",
            )

        if response.status_code >= 500:
            return PublishResult(
                outcome=PublishOutcome.UNKNOWN,
                message="Graph API server error; outcome unknown",
            )
        if response.status_code >= 400:
            return PublishResult(
                outcome=PublishOutcome.FAILED,
                message=self._error_message(response),
                retryable=response.status_code in (429,),
            )
        return PublishResult(
            outcome=PublishOutcome.PUBLISHED,
            message="Published through the official Graph API",
            external_reference=str(response.json().get("id", "")),
        )

    @staticmethod
    def _error_message(response: httpx.Response) -> str:
        try:
            payload = response.json()
        except ValueError:
            payload = {}
        error = payload.get("error", {}) if isinstance(payload, dict) else {}
        if not isinstance(error, dict):
            error = {}
        if str(error.get("code")) == "190":
            return "The Facebook Page access token is expired or invalid. Reconnect this Page."
        return f"Facebook Graph API returned HTTP {response.status_code}"
