"""Aislamiento común de los tests."""

from __future__ import annotations

import pytest

from vs.sources import github


@pytest.fixture(autouse=True)
def _fresh_github_quota():
    """La cuota de GitHub se comparte en el proceso: cada test empieza sin nada anotado."""
    github.QUOTAS.clear()
    yield
    github.QUOTAS.clear()
