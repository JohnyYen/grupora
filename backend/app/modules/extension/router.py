from __future__ import annotations

import uuid

from fastapi import APIRouter, Request, Response, status
from fastapi.responses import Response as RawResponse

from app.core.database.deps import DbSession
from app.core.security.rate_limit import enforce_fixed_window
from app.modules.auth.dependencies import TenantOwner
from app.modules.extension.dependencies import (
    PAIR_RATE_LIMIT_MAX_REQUESTS,
    RATE_LIMIT_WINDOW_SECONDS,
    CurrentDevice,
)
from app.modules.extension.schemas import (
    DeviceRead,
    ExtensionJob,
    ExtensionSettingsRead,
    ExtensionSettingsUpdate,
    HeartbeatRead,
    JobReportRead,
    PairingCodeRead,
    PairRequest,
    PairResponse,
    ReportRequest,
)
from app.modules.extension.service import ExtensionService

router = APIRouter(prefix="/extension", tags=["extension"])
settings_router = APIRouter(prefix="/settings/extension", tags=["extension"])


# --------------------------------------------------------------- owner side


@settings_router.post("/pairing-codes", response_model=PairingCodeRead, status_code=201)
async def create_pairing_code(ctx: TenantOwner, db: DbSession) -> PairingCodeRead:
    return await ExtensionService(db).create_pairing_code(ctx)


@settings_router.get("", response_model=ExtensionSettingsRead)
async def read_extension_settings(ctx: TenantOwner, db: DbSession) -> ExtensionSettingsRead:
    return await ExtensionService(db).read_settings(ctx)


@settings_router.patch("", response_model=ExtensionSettingsRead)
async def update_extension_settings(
    data: ExtensionSettingsUpdate, ctx: TenantOwner, db: DbSession
) -> ExtensionSettingsRead:
    return await ExtensionService(db).update_settings(ctx, data)


@router.get("/devices", response_model=list[DeviceRead])
async def list_devices(ctx: TenantOwner, db: DbSession) -> list[DeviceRead]:
    return await ExtensionService(db).list_devices(ctx)


@router.delete("/devices/{device_id}", status_code=status.HTTP_204_NO_CONTENT)
async def revoke_device(device_id: uuid.UUID, ctx: TenantOwner, db: DbSession) -> Response:
    await ExtensionService(db).revoke_device(ctx, device_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# -------------------------------------------------------------- device side


@router.post("/pair", response_model=PairResponse, status_code=201)
async def pair(data: PairRequest, request: Request, db: DbSession) -> PairResponse:
    client = request.client.host if request.client else "unknown"
    enforce_fixed_window(
        f"pair:{client}",
        max_requests=PAIR_RATE_LIMIT_MAX_REQUESTS,
        window_seconds=RATE_LIMIT_WINDOW_SECONDS,
    )
    return await ExtensionService(db).pair(data)


@router.post("/heartbeat", response_model=HeartbeatRead)
async def heartbeat(device: CurrentDevice, db: DbSession) -> HeartbeatRead:
    return await ExtensionService(db).heartbeat(device.device)


@router.post(
    "/jobs/claim",
    response_model=ExtensionJob,
    responses={204: {"description": "No job is available right now"}},
)
async def claim_job(device: CurrentDevice, db: DbSession) -> ExtensionJob | Response:
    job = await ExtensionService(db).claim(device.device)
    if job is None:
        return Response(status_code=status.HTTP_204_NO_CONTENT)
    return job


@router.get("/jobs/{target_id}/media/{media_id}")
async def job_media(
    target_id: uuid.UUID, media_id: int, device: CurrentDevice, db: DbSession
) -> RawResponse:
    data, mime_type, file_name = await ExtensionService(db).media(
        device.device, target_id, media_id
    )
    return RawResponse(
        content=data,
        media_type=mime_type,
        headers={"Content-Disposition": f'inline; filename="{file_name}"'},
    )


@router.post("/jobs/{target_id}/report", response_model=JobReportRead)
async def report_job(
    target_id: uuid.UUID, data: ReportRequest, device: CurrentDevice, db: DbSession
) -> JobReportRead:
    return await ExtensionService(db).report(device.device, target_id, data)
