"""Import every ORM model so Base.metadata is complete for Alembic and tests."""

from app.modules.accounts.models import FacebookAccount, FacebookOAuthSession  # noqa: F401
from app.modules.auth.models import User  # noqa: F401
from app.modules.billing.models import BillingEvent, Plan, Subscription  # noqa: F401
from app.modules.campaigns.models import Campaign, CampaignTarget  # noqa: F401
from app.modules.content.models import MediaAsset, Post  # noqa: F401
from app.modules.crm.models import Appointment, Contact  # noqa: F401
from app.modules.executions.models import PublishingExecution  # noqa: F401
from app.modules.extension.models import (  # noqa: F401
    ExtensionClaim,
    ExtensionDevice,
    ExtensionPairingCode,
    ExtensionSettings,
)
from app.modules.groups.models import FacebookGroup  # noqa: F401
from app.modules.history.models import ActivityLog  # noqa: F401
from app.modules.settings.models import AppSetting  # noqa: F401
from app.modules.tenancy.models import Membership, Tenant  # noqa: F401
