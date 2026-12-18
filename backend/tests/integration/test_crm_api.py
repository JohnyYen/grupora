from __future__ import annotations

from datetime import UTC, datetime

from httpx import AsyncClient

from app.core.config.settings import settings
from tests.helpers import campaign_targets, create_campaign, create_group, create_post


async def _setup(client: AsyncClient, email: str = "owner@example.com") -> dict[str, str]:
    response = await client.post(
        "/api/auth/setup", json={"email": email, "password": "supersecret1"}
    )
    assert response.status_code == 201, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


async def _register(client: AsyncClient, email: str) -> dict[str, str]:
    response = await client.post(
        "/api/auth/register",
        json={"email": email, "password": "supersecret1", "organization_name": "Acme"},
    )
    assert response.status_code == 201, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


async def _contact(client: AsyncClient, auth: dict[str, str], **overrides) -> dict:
    response = await client.post(
        "/api/crm/contacts", json={"name": "Ada Lovelace", **overrides}, headers=auth
    )
    assert response.status_code == 201, response.text
    return response.json()


async def test_contact_crud_with_source_attribution(
    client: AsyncClient, auth: dict[str, str]
) -> None:
    group = await create_group(client, auth, name="Devs")
    post = await create_post(client, auth, title="Launch")
    campaign = await create_campaign(client, auth, post_id=post["id"], group_ids=[group["id"]])
    targets = await campaign_targets(client, auth, campaign["id"])
    target_id = targets[0]["id"]

    contact = await _contact(
        client,
        auth,
        name="Grace Hopper",
        phone="+1 555 0100",
        email="grace@example.com",
        campaign_id=campaign["id"],
        group_id=group["id"],
        post_id=post["id"],
        target_id=target_id,
        source="MANUAL",
        notes="first note",
        tags=["vip", "web"],
    )
    assert contact["status"] == "NEW"
    assert contact["campaign_id"] == campaign["id"]
    snapshot = contact["source_snapshot"]
    assert snapshot["campaign_name"] == "Campaign"
    assert snapshot["group_name"] == "Devs"
    assert snapshot["post_title"] == "Launch"

    fetched = await client.get(f"/api/crm/contacts/{contact['id']}", headers=auth)
    assert fetched.json()["tags"] == ["vip", "web"]

    updated = await client.patch(
        f"/api/crm/contacts/{contact['id']}",
        json={"name": "Grace H.", "status": "CONVERTED"},
        headers=auth,
    )
    assert updated.status_code == 200
    assert updated.json()["name"] == "Grace H."
    assert updated.json()["status"] == "CONVERTED"

    # Explicit nulls clear nullable fields and attribution.
    cleared = await client.patch(
        f"/api/crm/contacts/{contact['id']}",
        json={"notes": None, "campaign_id": None},
        headers=auth,
    )
    assert cleared.status_code == 200
    assert cleared.json()["notes"] is None
    assert cleared.json()["campaign_id"] is None
    assert "campaign_name" not in cleared.json()["source_snapshot"]

    activity = await client.get("/api/history/activity", headers=auth)
    actions = {entry["action"] for entry in activity.json()["items"]}
    assert "contact.created" in actions
    assert "contact.status_changed" in actions

    deleted = await client.delete(f"/api/crm/contacts/{contact['id']}", headers=auth)
    assert deleted.status_code == 204
    assert (await client.get(f"/api/crm/contacts/{contact['id']}", headers=auth)).status_code == 404


async def test_contact_search_filter_and_pagination(
    client: AsyncClient, auth: dict[str, str]
) -> None:
    await _contact(client, auth, name="Python Argentina", status="NEW", source="FORM")
    await _contact(client, auth, name="Rust Users", status="CONVERTED", source="MANUAL")
    await _contact(client, auth, name="Python Brasil", status="QUALIFIED", source="FORM")

    search = await client.get("/api/crm/contacts", params={"q": "python"}, headers=auth)
    assert search.json()["total"] == 2

    by_status = await client.get("/api/crm/contacts", params={"status": "CONVERTED"}, headers=auth)
    assert by_status.json()["total"] == 1

    by_source = await client.get("/api/crm/contacts", params={"source": "FORM"}, headers=auth)
    assert by_source.json()["total"] == 2

    page = await client.get("/api/crm/contacts", params={"page_size": 2}, headers=auth)
    body = page.json()
    assert body["total"] == 3
    assert len(body["items"]) == 2
    assert body["pages"] == 2


async def test_appointment_timezone_and_status_transitions(
    client: AsyncClient, auth: dict[str, str]
) -> None:
    contact = await _contact(client, auth, name="Ada Lovelace")

    created = await client.post(
        f"/api/crm/contacts/{contact['id']}/appointments",
        json={
            "scheduled_at": "2030-01-01T10:00:00",
            "timezone": "America/Argentina/Buenos_Aires",
            "notes": "Demo call",
        },
        headers=auth,
    )
    assert created.status_code == 201, created.text
    appointment = created.json()
    # 10:00 ART (UTC-3) is 13:00 UTC.
    assert datetime.fromisoformat(appointment["scheduled_at"]) == datetime(
        2030, 1, 1, 13, 0, tzinfo=UTC
    )
    assert appointment["timezone"] == "America/Argentina/Buenos_Aires"
    assert appointment["status"] == "SCHEDULED"

    listed = await client.get(f"/api/crm/contacts/{contact['id']}/appointments", headers=auth)
    assert [item["id"] for item in listed.json()] == [appointment["id"]]

    completed = await client.post(
        f"/api/crm/appointments/{appointment['id']}/status",
        json={"status": "COMPLETED"},
        headers=auth,
    )
    assert completed.json()["status"] == "COMPLETED"

    invalid = await client.post(
        f"/api/crm/appointments/{appointment['id']}/status",
        json={"status": "SCHEDULED"},
        headers=auth,
    )
    assert invalid.status_code == 422

    # A cancelled appointment can be rebooked back to scheduled.
    second = await client.post(
        f"/api/crm/contacts/{contact['id']}/appointments",
        json={"scheduled_at": "2030-02-01T09:00:00", "timezone": "UTC"},
        headers=auth,
    )
    assert second.status_code == 201
    second_id = second.json()["id"]
    await client.post(
        f"/api/crm/appointments/{second_id}/status", json={"status": "CANCELLED"}, headers=auth
    )
    rebooked = await client.post(
        f"/api/crm/appointments/{second_id}/status", json={"status": "SCHEDULED"}, headers=auth
    )
    assert rebooked.json()["status"] == "SCHEDULED"


async def test_cross_tenant_isolation(client: AsyncClient, monkeypatch) -> None:
    monkeypatch.setattr(settings, "deployment_mode", "saas")
    tenant_a = await _setup(client, "a@example.com")
    tenant_b = await _register(client, "b@example.com")

    group_a = await create_group(
        client, tenant_a, name="A group", url="https://facebook.com/groups/a1"
    )
    contact_a = await _contact(client, tenant_a, name="Tenant A lead", group_id=group_a["id"])

    assert (await client.get("/api/crm/contacts", headers=tenant_b)).json()["total"] == 0
    assert (
        await client.get(f"/api/crm/contacts/{contact_a['id']}", headers=tenant_b)
    ).status_code == 404
    assert (
        await client.patch(
            f"/api/crm/contacts/{contact_a['id']}", json={"name": "x"}, headers=tenant_b
        )
    ).status_code == 404

    assert (await client.get("/api/crm/appointments", headers=tenant_b)).json()["total"] == 0

    # Cross-tenant attribution is rejected on write.
    cross = await client.post(
        "/api/crm/contacts", json={"name": "cross", "group_id": group_a["id"]}, headers=tenant_b
    )
    assert cross.status_code == 404

    metrics_b = await client.get("/api/crm/metrics", headers=tenant_b)
    assert metrics_b.json()["contacts_total"] == 0


async def test_crm_metrics(client: AsyncClient, auth: dict[str, str]) -> None:
    group = await create_group(client, auth, name="Metrics group")
    post = await create_post(client, auth, title="Metrics post")
    campaign = await create_campaign(client, auth, post_id=post["id"], group_ids=[group["id"]])

    await _contact(client, auth, name="One", source="MANUAL", status="CONVERTED")
    await _contact(
        client, auth, name="Two", source="FORM", status="NEW", campaign_id=campaign["id"]
    )
    await _contact(client, auth, name="Three", source="FORM", status="CONVERTED")

    contact = await _contact(client, auth, name="Four", source="MANUAL", status="NEW")
    await client.post(
        f"/api/crm/contacts/{contact['id']}/appointments",
        json={"scheduled_at": "2030-03-01T12:00:00", "timezone": "UTC"},
        headers=auth,
    )

    metrics = await client.get("/api/crm/metrics", headers=auth)
    body = metrics.json()
    assert body["contacts_total"] == 4
    assert body["contacts_converted"] == 2
    assert body["appointments_scheduled"] == 1
    assert body["conversion_rate"] == 0.5

    by_source = {item["source"]: item for item in body["by_source"]}
    assert by_source["MANUAL"]["converted"] == 1
    assert by_source["FORM"]["converted"] == 1

    campaigns = [item for item in body["by_campaign"] if item["campaign_id"] == campaign["id"]]
    assert len(campaigns) == 1
    assert campaigns[0]["campaign_name"] == "Campaign"
    assert campaigns[0]["total"] == 1


async def test_contacts_and_appointments_export(client: AsyncClient, auth: dict[str, str]) -> None:
    contact = await _contact(client, auth, name="Exportable Lead", email="lead@example.com")
    await client.post(
        f"/api/crm/contacts/{contact['id']}/appointments",
        json={"scheduled_at": "2030-04-01T10:00:00", "timezone": "UTC", "notes": "note"},
        headers=auth,
    )

    contacts_csv = await client.get(
        "/api/crm/contacts/export", params={"format": "csv"}, headers=auth
    )
    assert contacts_csv.status_code == 200
    assert "Exportable Lead" in contacts_csv.text
    assert contacts_csv.headers["content-type"].startswith("text/csv")

    contacts_json = await client.get(
        "/api/crm/contacts/export", params={"format": "json"}, headers=auth
    )
    assert contacts_json.json()[0]["name"] == "Exportable Lead"

    appointments_csv = await client.get(
        "/api/crm/appointments/export", params={"format": "csv"}, headers=auth
    )
    assert "Exportable Lead" in appointments_csv.text

    appointments_json = await client.get(
        "/api/crm/appointments/export", params={"format": "json"}, headers=auth
    )
    assert appointments_json.json()[0]["contact_name"] == "Exportable Lead"


async def test_crm_requires_auth(client: AsyncClient) -> None:
    assert (await client.get("/api/crm/contacts")).status_code == 401
    assert (await client.get("/api/crm/metrics")).status_code == 401
