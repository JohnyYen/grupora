"""facebook oauth sessions

Revision ID: a51f6f7bd229
Revises: 7d3a9c2e1f45
Create Date: 2026-12-16
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "a51f6f7bd229"
down_revision: str | None = "7d3a9c2e1f45"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "facebook_oauth_sessions",
        sa.Column("tenant_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("state_hash", sa.String(length=64), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("state_consumed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("pages_encrypted", sa.Text(), nullable=True),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["tenant_id"],
            ["tenants.id"],
            name=op.f("fk_facebook_oauth_sessions_tenant_id_tenants"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_facebook_oauth_sessions_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_facebook_oauth_sessions")),
    )
    op.create_index(
        op.f("ix_facebook_oauth_sessions_tenant_id"),
        "facebook_oauth_sessions",
        ["tenant_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_facebook_oauth_sessions_user_id"),
        "facebook_oauth_sessions",
        ["user_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_facebook_oauth_sessions_state_hash"),
        "facebook_oauth_sessions",
        ["state_hash"],
        unique=True,
    )
    op.create_index(
        op.f("ix_facebook_oauth_sessions_expires_at"),
        "facebook_oauth_sessions",
        ["expires_at"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(
        op.f("ix_facebook_oauth_sessions_expires_at"), table_name="facebook_oauth_sessions"
    )
    op.drop_index(
        op.f("ix_facebook_oauth_sessions_state_hash"), table_name="facebook_oauth_sessions"
    )
    op.drop_index(op.f("ix_facebook_oauth_sessions_user_id"), table_name="facebook_oauth_sessions")
    op.drop_index(
        op.f("ix_facebook_oauth_sessions_tenant_id"), table_name="facebook_oauth_sessions"
    )
    op.drop_table("facebook_oauth_sessions")
