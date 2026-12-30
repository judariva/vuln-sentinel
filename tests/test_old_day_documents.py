"""El documento 1.1.0 archivado se verifica sin volver a publicarlo ni firmarlo."""

import hashlib
import json
from pathlib import Path

import pytest

from vs.feed.sign import SignatureError, verify_detached

ARCHIVE = Path(__file__).parent / "fixtures" / "alerts-1.1.0"


def test_archived_alert_verifies_over_its_original_bytes():
    body = (ARCHIVE / "latest.json").read_bytes()
    jws = (ARCHIVE / "latest.json.jws").read_text("ascii")
    keys = json.loads((ARCHIVE / "jwks.json").read_bytes())

    assert hashlib.sha256(body).hexdigest() == (
        "0e8dc9ab4c2694041d0fc1b41a1d7e130b002aa135c2821d56dd5c974148ffb0"
    )
    assert verify_detached(jws, body, keys) == "example-2026-01"
    # Un espacio conserva el significado del JSON, pero no los bytes firmados.
    with pytest.raises(SignatureError):
        verify_detached(jws, body + b" ", keys)
