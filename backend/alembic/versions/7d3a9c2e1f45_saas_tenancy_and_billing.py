"""saas tenancy and billing

Revision ID: 7d3a9c2e1f45
Revises: cfb08becfefd
Create Date: 2026-12-16

Adds tenants, memberships, plans, subscriptions and the billing event ledger.
Existing installations keep working: every existing user gets one owner tenant,
all domain rows are backfilled to it, and the tenant gets a free self-hosted
subscription.
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "7d3a9c2e1f45"
down_revision: str | None = "cfb08becfefd"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


SCOPED_TABLES = [
    "facebook_groups",
    "posts",
    "campaigns",
    "campaign_targets",
    "publishing_executions",
    "facebook_accounts",
    "app_settings",
    "activity_logs",
]

_PLANS = [
    (
        "self_hosted",
        "Self-hosted",
        "Free plan for installations that run on your own server.",
        0,
        0,
        '["Unlimited local use", "Bring your own database"]',
    ),
    (
        "starter",
        "Starter",
        "For a single community manager.",
        1900,
        10,
        '["1 workspace", "50 destinations", "Email support"]',
    ),
    (
        "pro",
        "Pro",
        "For small teams publishing every day.",
        4900,
        20,
        '["Team members", "Unlimited destinations", "Priority support"]',
    ),
    (
        "scale",
        "Scale",
        "For agencies managing several brands.",
        9900,
        30,
        '["Multiple workspaces", "Audit export", "Dedicated support"]',
    ),
]


def _sqlite() -> bool:
    """SQLite is supported for local development; PostgreSQL remains the production target."""

    return op.get_bind().dialect.name == "sqlite"


def _backfill_tenant_from_user(table: str) -> None:
    op.execute(
        f"""
        UPDATE {table} AS row
        SET tenant_id = membership.tenant_id
        FROM memberships AS membership
        WHERE membership.user_id = row.user_id AND row.tenant_id IS NULL
        """
    )


def upgrade() -> None:
    # ---------------------------------------------------------------- users
    op.add_column("users", sa.Column("display_name", sa.String(length=255), nullable=True))
    op.add_column(
        "users",
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
    )

    # ------------------------------------------------------------ tenancy
    op.create_table(
        "tenants",
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("slug", sa.String(length=120), nullable=False),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_tenants")),
    )
    op.create_index(op.f("ix_tenants_slug"), "tenants", ["slug"], unique=True)

    op.create_table(
        "memberships",
        sa.Column("tenant_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column(
            "role",
            sa.Enum("OWNER", "ADMIN", "MEMBER", name="membershiprole", native_enum=False, length=32),
            nullable=False,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.ForeignKeyConstraint(
            ["tenant_id"], ["tenants.id"], name=op.f("fk_memberships_tenant_id_tenants"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_memberships_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_memberships")),
        sa.UniqueConstraint("tenant_id", "user_id", name="uq_memberships_tenant_user"),
    )
    op.create_index(op.f("ix_memberships_tenant_id"), "memberships", ["tenant_id"], unique=False)
    op.create_index(op.f("ix_memberships_user_id"), "memberships", ["user_id"], unique=False)

    # One tenant per existing user, with an OWNER membership.
    if _sqlite():
        # Uuid columns are stored as 32-char hex on SQLite, matching hex(randomblob(16)).
        op.execute(
            """
            INSERT INTO tenants (id, name, slug, created_at, updated_at)
            SELECT lower(hex(randomblob(16))), u.email,
                   'tenant-' || replace(u.id, '-', ''),
                   CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
            FROM users AS u
            """
        )
        op.execute(
            """
            INSERT INTO memberships (id, tenant_id, user_id, role, created_at)
            SELECT lower(hex(randomblob(16))), t.id, u.id, 'OWNER', CURRENT_TIMESTAMP
            FROM users AS u
            JOIN tenants AS t ON t.slug = 'tenant-' || replace(u.id, '-', '')
            """
        )
    else:
        op.execute(
            """
            INSERT INTO tenants (id, name, slug, created_at, updated_at)
            SELECT gen_random_uuid(), u.email, 'tenant-' || replace(u.id::text, '-', ''),
                   now(), now()
            FROM users AS u
            """
        )
        op.execute(
            """
            INSERT INTO memberships (id, tenant_id, user_id, role, created_at)
            SELECT gen_random_uuid(), t.id, u.id, 'OWNER', now()
            FROM users AS u
            JOIN tenants AS t ON t.slug = 'tenant-' || replace(u.id::text, '-', '')
            """
        )

    # ------------------------------------------------------- tenant scoping
    for table in SCOPED_TABLES:
        op.add_column(table, sa.Column("tenant_id", sa.Uuid(), nullable=True))

    for table in [
        "facebook_groups",
        "posts",
        "campaigns",
        "facebook_accounts",
        "app_settings",
        "activity_logs",
    ]:
        _backfill_tenant_from_user(table)

    op.execute(
        """
        UPDATE campaign_targets AS target
        SET tenant_id = campaign.tenant_id
        FROM campaigns AS campaign
        WHERE campaign.id = target.campaign_id AND target.tenant_id IS NULL
        """
    )
    op.execute(
        """
        UPDATE publishing_executions AS execution
        SET tenant_id = campaign.tenant_id
        FROM campaign_targets AS target
        JOIN campaigns AS campaign ON campaign.id = target.campaign_id
        WHERE target.id = execution.campaign_target_id AND execution.tenant_id IS NULL
        """
    )

    for table in SCOPED_TABLES:
        if _sqlite():
            # SQLite cannot ALTER columns or add FKs in place: recreate the table.
            with op.batch_alter_table(table) as batch:
                batch.alter_column("tenant_id", existing_type=sa.Uuid(), nullable=False)
                batch.create_foreign_key(
                    f"fk_{table}_tenant_id_tenants",
                    "tenants",
                    ["tenant_id"],
                    ["id"],
                    ondelete="CASCADE",
                )
        else:
            op.alter_column(table, "tenant_id", nullable=False)
            op.create_foreign_key(
                f"fk_{table}_tenant_id_tenants",
                table,
                "tenants",
                ["tenant_id"],
                ["id"],
                ondelete="CASCADE",
            )
        op.create_index(f"ix_{table}_tenant_id", table, ["tenant_id"], unique=False)

    if _sqlite():
        with op.batch_alter_table("facebook_groups") as batch:
            batch.drop_constraint("uq_facebook_groups_user_url", type_="unique")
            batch.create_unique_constraint(
                "uq_facebook_groups_tenant_url", ["tenant_id", "normalized_url"]
            )
        with op.batch_alter_table("app_settings") as batch:
            batch.drop_constraint("uq_app_settings_user_key", type_="unique")
            batch.create_unique_constraint("uq_app_settings_tenant_key", ["tenant_id", "key"])
    else:
        op.drop_constraint("uq_facebook_groups_user_url", "facebook_groups", type_="unique")
        op.create_unique_constraint(
            "uq_facebook_groups_tenant_url", "facebook_groups", ["tenant_id", "normalized_url"]
        )
        op.drop_constraint("uq_app_settings_user_key", "app_settings", type_="unique")
        op.create_unique_constraint(
            "uq_app_settings_tenant_key", "app_settings", ["tenant_id", "key"]
        )

    # ------------------------------------------------------------ billing
    op.create_table(
        "plans",
        sa.Column("code", sa.String(length=64), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("price_cents", sa.Integer(), nullable=False),
        sa.Column("currency", sa.String(length=3), nullable=False),
        sa.Column("interval", sa.String(length=16), nullable=False),
        sa.Column("features", sa.JSON(), nullable=False),
        sa.Column("provider_price_ids", sa.JSON(), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("sort_order", sa.Integer(), nullable=False),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_plans")),
    )
    op.create_index(op.f("ix_plans_code"), "plans", ["code"], unique=True)

    op.create_table(
        "subscriptions",
        sa.Column("tenant_id", sa.Uuid(), nullable=False),
        sa.Column("plan_id", sa.Uuid(), nullable=False),
        sa.Column(
            "status",
            sa.Enum(
                "TRIALING", "ACTIVE", "PAST_DUE", "CANCELED", "INCOMPLETE", "PAUSED",
                name="subscriptionstatus", native_enum=False, length=32,
            ),
            nullable=False,
        ),
        sa.Column("provider", sa.String(length=32), nullable=False),
        sa.Column("provider_customer_id", sa.String(length=255), nullable=True),
        sa.Column("provider_subscription_id", sa.String(length=255), nullable=True),
        sa.Column("current_period_start", sa.DateTime(timezone=True), nullable=True),
        sa.Column("current_period_end", sa.DateTime(timezone=True), nullable=True),
        sa.Column("trial_end", sa.DateTime(timezone=True), nullable=True),
        sa.Column("cancel_at_period_end", sa.Boolean(), nullable=False),
        sa.Column("canceled_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["plan_id"], ["plans.id"], name=op.f("fk_subscriptions_plan_id_plans"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id"], ["tenants.id"], name=op.f("fk_subscriptions_tenant_id_tenants"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_subscriptions")),
        sa.UniqueConstraint(
            "provider_subscription_id", name="uq_subscriptions_provider_subscription_id"
        ),
    )
    op.create_index(
        op.f("ix_subscriptions_tenant_id"), "subscriptions", ["tenant_id"], unique=True
    )
    op.create_index(op.f("ix_subscriptions_plan_id"), "subscriptions", ["plan_id"], unique=False)

    op.create_table(
        "billing_events",
        sa.Column("provider", sa.String(length=32), nullable=False),
        sa.Column("external_id", sa.String(length=255), nullable=False),
        sa.Column("event_type", sa.String(length=128), nullable=False),
        sa.Column("payload", sa.JSON(), nullable=False),
        sa.Column("processed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_billing_events")),
        sa.UniqueConstraint(
            "provider", "external_id", name="uq_billing_events_provider_external"
        ),
    )

    # Seed plans and give every migrated tenant a free self-hosted subscription.
    for code, name, description, price, order, features in _PLANS:
        if _sqlite():
            op.execute(
                sa.text(
                    """
                    INSERT INTO plans (id, code, name, description, price_cents, currency,
                                       interval, features, provider_price_ids, is_active,
                                       sort_order, created_at, updated_at)
                    VALUES (:id, :code, :name, :description, :price, 'usd',
                            'month', :features, '{}', 1,
                            :sort_order, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                    """
                ).bindparams(
                    id=uuid.uuid4().hex,
                    code=code,
                    name=name,
                    description=description,
                    price=price,
                    features=features,
                    sort_order=order,
                )
            )
        else:
            op.execute(
                sa.text(
                    """
                    INSERT INTO plans (id, code, name, description, price_cents, currency,
                                       interval, features, provider_price_ids, is_active,
                                       sort_order, created_at, updated_at)
                    VALUES (gen_random_uuid(), :code, :name, :description, :price, 'usd',
                            'month', CAST(:features AS json), '{}'::json, true,
                            :sort_order, now(), now())
                    """
                ).bindparams(
                    code=code,
                    name=name,
                    description=description,
                    price=price,
                    features=features,
                    sort_order=order,
                )
            )
    if _sqlite():
        op.execute(
            """
            INSERT INTO subscriptions (id, tenant_id, plan_id, status, provider,
                                       provider_customer_id, provider_subscription_id,
                                       current_period_start, current_period_end, trial_end,
                                       cancel_at_period_end, canceled_at, created_at, updated_at)
            SELECT lower(hex(randomblob(16))), tenant.id, plan.id, 'ACTIVE', 'self_hosted',
                   NULL, NULL, CURRENT_TIMESTAMP, NULL, NULL, 0, NULL,
                   CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
            FROM tenants AS tenant
            JOIN plans AS plan ON plan.code = 'self_hosted'
            """
        )
    else:
        op.execute(
            """
            INSERT INTO subscriptions (id, tenant_id, plan_id, status, provider,
                                       provider_customer_id, provider_subscription_id,
                                       current_period_start, current_period_end, trial_end,
                                       cancel_at_period_end, canceled_at, created_at, updated_at)
            SELECT gen_random_uuid(), tenant.id, plan.id, 'ACTIVE', 'self_hosted',
                   NULL, NULL, now(), NULL, NULL, false, NULL, now(), now()
            FROM tenants AS tenant
            JOIN plans AS plan ON plan.code = 'self_hosted'
            """
        )


def downgrade() -> None:
    op.drop_table("billing_events")
    op.drop_index(op.f("ix_subscriptions_plan_id"), table_name="subscriptions")
    op.drop_index(op.f("ix_subscriptions_tenant_id"), table_name="subscriptions")
    op.drop_table("subscriptions")
    op.drop_index(op.f("ix_plans_code"), table_name="plans")
    op.drop_table("plans")

    if _sqlite():
        with op.batch_alter_table("app_settings") as batch:
            batch.drop_constraint("uq_app_settings_tenant_key", type_="unique")
            batch.create_unique_constraint("uq_app_settings_user_key", ["user_id", "key"])
        with op.batch_alter_table("facebook_groups") as batch:
            batch.drop_constraint("uq_facebook_groups_tenant_url", type_="unique")
            batch.create_unique_constraint(
                "uq_facebook_groups_user_url", ["user_id", "normalized_url"]
            )
    else:
        op.drop_constraint("uq_app_settings_tenant_key", "app_settings", type_="unique")
        op.create_unique_constraint(
            "uq_app_settings_user_key", "app_settings", ["user_id", "key"]
        )
        op.drop_constraint("uq_facebook_groups_tenant_url", "facebook_groups", type_="unique")
        op.create_unique_constraint(
            "uq_facebook_groups_user_url", "facebook_groups", ["user_id", "normalized_url"]
        )

    for table in reversed(SCOPED_TABLES):
        op.drop_index(f"ix_{table}_tenant_id", table_name=table)
        if _sqlite():
            # Dropping the column recreates the table without its tenant FK.
            with op.batch_alter_table(table) as batch:
                batch.drop_column("tenant_id")
        else:
            op.drop_constraint(f"fk_{table}_tenant_id_tenants", table, type_="foreignkey")
            op.drop_column(table, "tenant_id")

    op.drop_index(op.f("ix_memberships_user_id"), table_name="memberships")
    op.drop_index(op.f("ix_memberships_tenant_id"), table_name="memberships")
    op.drop_table("memberships")
    op.drop_index(op.f("ix_tenants_slug"), table_name="tenants")
    op.drop_table("tenants")

    if _sqlite():
        with op.batch_alter_table("users") as batch:
            batch.drop_column("is_active")
            batch.drop_column("display_name")
    else:
        op.drop_column("users", "is_active")
        op.drop_column("users", "display_name")
