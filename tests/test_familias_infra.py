"""Distingue la infraestructura local del servicio gestionado y de sus clientes."""

from pathlib import Path

import pytest

from vs.feed.devices import load_device_types

TABLA = load_device_types(Path(__file__).resolve().parents[1] / "config/device-types.yaml")


@pytest.mark.parametrize(
    ("vendor", "product", "tipo"),
    [
        ("QNAP", "Network Attached Storage (NAS)", "server"),
        ("QNAP", "TVS-h9988X", "server"),
        ("Synology", "DiskStation Manager 8.1", "server"),
        ("Synology", "DS2999+", "server"),
        ("Dell", "PowerStore 9200T", "server"),
        ("Broadcom", "VMware vCenter Server Appliance 9", "server"),
        ("VMware", "VMware Cloud Foundation 9", "server"),
        ("Apache Software Foundation", "Apache Tomcat 12.1", "server"),
        ("Apache", "ActiveMQ Artemis 3", "server"),
        ("Oracle", "WebLogic Server 15", "server"),
        ("Veeam", "Backup & Replication 15", "server"),
        ("OpenBSD", "OpenSMTPD 8", "server"),
        ("Microsoft", "SQL Server 2028 Enterprise", "database"),
        ("Microsoft", "JDBC Driver for SQL Server 2028", "library"),
        ("Oracle Corporation", "MySQL Server 9.2", "database"),
        ("Oracle Corporation", "MySQL Connector/J 9.2", "library"),
        ("PostgreSQL", "PostgreSQL Server 19", "database"),
        ("PostgreSQL", "psqlODBC 19", "library"),
        ("Oracle", "Oracle Autonomous Database 23ai", "cloud"),
        ("Oracle", "Oracle Database 23ai", "database"),
        ("Amazon Web Services", "Amazon RDS for PostgreSQL", "cloud"),
        ("Google", "Cloud SQL for MySQL", "cloud"),
        ("MongoDB", "MongoDB Atlas Database", "cloud"),
        ("MongoDB", "MongoDB Enterprise Server 9", "database"),
        ("Microsoft", "Azure Managed Instance for Apache Cassandra", "cloud"),
        ("Apache", "Apache Cassandra 6", "database"),
        ("Canonical", "LXD 6", "cloud"),
    ],
)
def test_tipo_y_motivo_de_la_familia(vendor, product, tipo):
    obtenido, motivo = TABLA.classify(vendors=[vendor], products=[product], explain=True)
    assert obtenido == tipo
    assert motivo.startswith(f"family:{vendor.lower()}/")


@pytest.mark.parametrize(
    ("vendor", "product", "tipo"),
    [
        ("QNAP", "VioStor NVR", "iot_ot"),
        ("VMware", "VMware Workstation Pro", "endpoint"),
        ("Synology", "Multiple Products", "unknown"),
        ("Otro", "TVS-h9988X", "unknown"),
        ("Amazon Web Services", "Multiple Products", "unknown"),
    ],
)
def test_ni_el_fabricante_ni_un_modelo_ajeno_bastan(vendor, product, tipo):
    assert TABLA.classify(vendors=[vendor], products=[product]) == tipo
