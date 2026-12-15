from __future__ import annotations

from datetime import datetime

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions.errors import AuthenticationError, ConflictError
from app.core.security.passwords import hash_password, verify_password
from app.core.security.tokens import create_access_token
from app.modules.auth.models import User
from app.modules.auth.repository import UserRepository
from app.modules.auth.schemas import LoginRequest, SetupRequest


class AuthService:
    def __init__(self, db: AsyncSession):
        self.users = UserRepository(db)

    async def setup_required(self) -> bool:
        return await self.users.count() == 0

    async def setup(self, data: SetupRequest) -> tuple[User, str, datetime]:
        if not await self.setup_required():
            raise ConflictError("The owner account has already been created")
        user = User(email=str(data.email), password_hash=hash_password(data.password))
        user = await self.users.add(user)
        token, expires_at = create_access_token(str(user.id))
        return user, token, expires_at

    async def login(self, data: LoginRequest) -> tuple[User, str, datetime]:
        user = await self.users.get_by_email(str(data.email))
        if user is None or not verify_password(data.password, user.password_hash):
            raise AuthenticationError("Invalid email or password")
        token, expires_at = create_access_token(str(user.id))
        return user, token, expires_at
