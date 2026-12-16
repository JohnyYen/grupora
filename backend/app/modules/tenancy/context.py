from __future__ import annotations

import uuid
from dataclasses import dataclass

from app.modules.auth.models import User
from app.modules.tenancy.models import Membership, MembershipRole, Tenant


@dataclass(frozen=True)
class TenantContext:
    """Everything a tenant-scoped request needs: who acts, for which tenant, with what role."""

    user: User
    tenant: Tenant
    membership: Membership

    @property
    def user_id(self) -> uuid.UUID:
        return self.user.id

    @property
    def tenant_id(self) -> uuid.UUID:
        return self.tenant.id

    @property
    def role(self) -> MembershipRole:
        return self.membership.role
