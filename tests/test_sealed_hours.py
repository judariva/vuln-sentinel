"""Una fila histórica sin `types` conserva los bytes sellados aun con cambios posteriores."""

from hashlib import sha256

from tests.test_feed import T1, T2, T3, make
from vs.store import decode_change

# Referencia 1.0.0 literal: no usa el serializador que se está comprobando.
SEALED = (
    b'{"entries":[{"id":"VS-CVE-2099-1001","level":"C","modified":"2099-03-01T13:05:00Z",'
    b'"sha256":"0000000000000000000000000000000000000000000000000000000000000000","type":"new"}],'
    b'"feed":"all","hour":"2099-03-01T13","kind":"changes","schema_version":"1.0.0","sealed":true}'
)


def test_restored_legacy_hour_keeps_exact_body_and_hash():
    ident = "VS-CVE-2099-1001"
    old = decode_change(ident, T1, "C", "new", None, "0" * 64)
    newer = decode_change(ident, T2, "B", "level_up", ["level_up"], "1" * 64)
    _, pub = make()
    pub.restore([], {"all": [old, newer]})

    page = pub.sealed_page("all", "2099-03-01T13", T3)
    assert page.body == SEALED
    digest = sha256(SEALED).hexdigest()
    assert sha256(page.body).hexdigest() == digest
    assert page.headers["ETag"] == f'"{digest}"'
