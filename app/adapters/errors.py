"""Shared adapter / input-validation exceptions."""

from __future__ import annotations


class AdapterUnavailable(RuntimeError):
    """A live adapter could not produce a trustworthy observation.

    Raised for a missing key, timeout, HTTP error, malformed payload or an
    exhausted upstream budget/rate limit. Callers map it to a clean API error
    or degrade gracefully where the data is optional.
    """

    def __init__(self, reason: str, detail: str | None = None) -> None:
        self.reason = reason
        self.detail = detail
        super().__init__(f"{reason}: {detail}" if detail else reason)


class UnknownTripInput(ValueError):
    """Trip input validation failure mapped to HTTP 422 ``{field, code, message}``."""

    def __init__(self, field: str | None, code: str, message: str) -> None:
        self.field = field
        self.code = code
        self.message = message
        super().__init__(message)


__all__ = ["AdapterUnavailable", "UnknownTripInput"]
