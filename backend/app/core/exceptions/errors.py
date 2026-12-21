from __future__ import annotations

from http import HTTPStatus


class AppError(Exception):
    """Base application error that maps to a structured HTTP response."""

    code = "app_error"
    status_code = HTTPStatus.BAD_REQUEST

    def __init__(self, message: str, *, code: str | None = None, status_code: int | None = None):
        super().__init__(message)
        self.message = message
        if code is not None:
            self.code = code
        if status_code is not None:
            self.status_code = HTTPStatus(status_code)


class NotFoundError(AppError):
    code = "not_found"
    status_code = HTTPStatus.NOT_FOUND


class ConflictError(AppError):
    code = "conflict"
    status_code = HTTPStatus.CONFLICT


class ValidationError(AppError):
    code = "validation_error"
    status_code = HTTPStatus.UNPROCESSABLE_ENTITY


class AuthenticationError(AppError):
    code = "authentication_error"
    status_code = HTTPStatus.UNAUTHORIZED


class PermissionDeniedError(AppError):
    code = "permission_denied"
    status_code = HTTPStatus.FORBIDDEN


class SetupRequiredError(AppError):
    code = "setup_required"
    status_code = HTTPStatus.PRECONDITION_REQUIRED


class StorageError(AppError):
    """The configured media storage backend failed or is unreachable."""

    code = "storage_error"
    status_code = HTTPStatus.BAD_GATEWAY
