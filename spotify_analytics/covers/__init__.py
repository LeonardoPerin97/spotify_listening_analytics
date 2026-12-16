"""Copertine offline. sync gestisce i lotti facoltativi, embedded legge i file locali."""

from .images import embedded
from .manager import sync

__all__ = ["embedded", "sync"]
