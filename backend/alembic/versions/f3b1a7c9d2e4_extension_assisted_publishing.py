"""extension assisted publishing

Revision ID: f3b1a7c9d2e4
Revises: b7c2d9e4f0a1
Create Date: 2026-12-18

Adds the browser-extension tables: paired `extension_devices` (token hashed at
rest), single-use `extension_pairing_codes`, the per-target `extension_claims`
lease with its last report, and per-tenant `extension_settings` (opt-in, caps,
humanized pacing and queue cooldown). Every column is portable between SQLite
and PostgreSQL (native Uuid, no native enums, timezone-aware timestamps).
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "f3b1a7c9d2e4"
down_revision: str | None = "b7c2d9e4f0a1"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "extension_settings",
        sa.Column("tenant_id", sa.Uuid(), nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False),
        sa.Column("max_per_hour", sa.Integer(), nullable=False),
        sa.Column("max_per_day", sa.Integer(), nullable=False),
        sa.Column("min_delay_s", sa.Integer(), nullable=False),
        sa.Column("max_delay_s", sa.Integer(), nullable=False),
        sa.Column("cooldown_until", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["tenant_id"],
            ["tenants.id"],
            name=op.f("fk_extension_settings_tenant_id_tenants"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_extension_settings")),
        sa.UniqueConstraint("tenant_id", name=op.f("uq_extension_settings_tenant_id")),
    )

    op.create_table(
        "extension_devices",
        sa.Column("tenant_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("token_hash", sa.String(length=64), nullable=False),
        sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["tenant_id"],
            ["tenants.id"],
            name=op.f("fk_extension_devices_tenant_id_tenants"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_extension_devices_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_extension_devices")),
    )
    op.create_index(
        op.f("ix_extension_devices_tenant_id"),
        "extension_devices",
        ["tenant_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_extension_devices_user_id"),
        "extension_devices",
        ["user_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_extension_devices_token_hash"),
        "extension_devices",
        ["token_hash"],
        unique=True,
    )

    op.create_table(
        "extension_pairing_codes",
        sa.Column("tenant_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("code_hash", sa.String(length=64), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("consumed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.ForeignKeyConstraint(
            ["tenant_id"],
            ["tenants.id"],
            name=op.f("fk_extension_pairing_codes_tenant_id_tenants"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_extension_pairing_codes_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_extension_pairing_codes")),
    )
    op.create_index(
        op.f("ix_extension_pairing_codes_tenant_id"),
        "extension_pairing_codes",
        ["tenant_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_extension_pairing_codes_user_id"),
        "extension_pairing_codes",
        ["user_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_extension_pairing_codes_code_hash"),
        "extension_pairing_codes",
        ["code_hash"],
        unique=False,
    )
    op.create_index(
        op.f("ix_extension_pairing_codes_expires_at"),
        "extension_pairing_codes",
        ["expires_at"],
        unique=False,
    )

    op.create_table(
        "extension_claims",
        sa.Column("tenant_id", sa.Uuid(), nullable=False),
        sa.Column("target_id", sa.Uuid(), nullable=False),
        sa.Column("device_id", sa.Uuid(), nullable=False),
        sa.Column("lease_expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("report_status", sa.String(length=32), nullable=True),
        sa.Column("report_reason", sa.Text(), nullable=True),
        sa.Column("reported_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["tenant_id"],
            ["tenants.id"],
            name=op.f("fk_extension_claims_tenant_id_tenants"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["target_id"],
            ["campaign_targets.id"],
            name=op.f("fk_extension_claims_target_id_campaign_targets"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["device_id"],
            ["extension_devices.id"],
            name=op.f("fk_extension_claims_device_id_extension_devices"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_extension_claims")),
        sa.UniqueConstraint("target_id", name=op.f("uq_extension_claims_target_id")),
    )
    op.create_index(
        op.f("ix_extension_claims_tenant_id"),
        "extension_claims",
        ["tenant_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_extension_claims_device_id"),
        "extension_claims",
        ["device_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_extension_claims_lease_expires_at"),
        "extension_claims",
        ["lease_expires_at"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_extension_claims_lease_expires_at"), table_name="extension_claims")
    op.drop_index(op.f("ix_extension_claims_device_id"), table_name="extension_claims")
    op.drop_index(op.f("ix_extension_claims_tenant_id"), table_name="extension_claims")
    op.drop_table("extension_claims")

    op.drop_index(
        op.f("ix_extension_pairing_codes_expires_at"), table_name="extension_pairing_codes"
    )
    op.drop_index(
        op.f("ix_extension_pairing_codes_code_hash"), table_name="extension_pairing_codes"
    )
    op.drop_index(op.f("ix_extension_pairing_codes_user_id"), table_name="extension_pairing_codes")
    op.drop_index(
        op.f("ix_extension_pairing_codes_tenant_id"), table_name="extension_pairing_codes"
    )
    op.drop_table("extension_pairing_codes")

    op.drop_index(op.f("ix_extension_devices_token_hash"), table_name="extension_devices")
    op.drop_index(op.f("ix_extension_devices_user_id"), table_name="extension_devices")
    op.drop_index(op.f("ix_extension_devices_tenant_id"), table_name="extension_devices")
    op.drop_table("extension_devices")

    op.drop_table("extension_settings")
