# Latido (G-7, VS-OBS-1): el stream lo nombra la plataforma. El módulo no trae ningún nombre por
# defecto, valida la forma (Custom-<tabla>_CL) y pasa los tres valores a cada job. Proveedor
# simulado, sin nube. Los valores son ficticios: el nombre real llega de la salida de la plataforma.

mock_provider "azurerm" {
  mock_data "azurerm_client_config" {
    defaults = {
      tenant_id = "00000000-0000-0000-0000-000000000000"
    }
  }
}

variables {
  name        = "vulnsentinel"
  environment = "lab"
  location    = "swedencentral"
  resource_group = {
    id   = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg-example-workload"
    name = "rg-example-workload"
  }
  tags = {
    Owner              = "owner@example.com"
    Environment        = "lab"
    Criticality        = "LAB"
    DataClassification = "public"
    ManagedBy          = "terraform-workload"
    Workload           = "vulnsentinel"
  }
  identities = {
    runtime = {
      id           = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg-example-workload/providers/Microsoft.ManagedIdentity/userAssignedIdentities/id-example-runtime"
      principal_id = "11111111-1111-1111-1111-111111111111"
      client_id    = "22222222-2222-2222-2222-222222222222"
      name         = "id-example-runtime"
    }
    publish = {
      id           = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg-example-workload/providers/Microsoft.ManagedIdentity/userAssignedIdentities/id-example-publish"
      principal_id = "33333333-3333-3333-3333-333333333333"
      client_id    = "44444444-4444-4444-4444-444444444444"
      name         = "id-example-publish"
    }
  }
  container_apps_subnet_id   = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg-example-network/providers/Microsoft.Network/virtualNetworks/vnet-example/subnets/snet-example-cae"
  key_vault_id               = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg-example-workload/providers/Microsoft.KeyVault/vaults/kv-example-0000"
  log_analytics_workspace_id = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg-example-monitoring/providers/Microsoft.OperationalInsights/workspaces/law-example"
  signing_key_id             = "https://kv-example-0000.vault.azure.net/keys/feed-signing-es256"
  image_registry             = "acr"
  registry_server            = "acrexample.azurecr.io"
  acr_id                     = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg-example-registry/providers/Microsoft.ContainerRegistry/registries/acrexample"
  image_repository           = "vuln-sentinel"
  image_digest               = "sha256:0000000000000000000000000000000000000000000000000000000000000000"
  cloudflared                = { enabled = false }
  investigate_enabled        = false
  heartbeat = {
    ingestion_endpoint = "https://dcr-example.invalid"
    dcr_id             = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg-example-monitoring/providers/Microsoft.Insights/dataCollectionRules/dcr-example"
    dcr_immutable_id   = "dcr-00000000000000000000000000000001"
    stream_name        = "Custom-ExampleHeartbeat_CL"
  }
}

run "los_jobs_reciben_el_stream_de_la_plataforma" {
  command = plan
  assert {
    condition = alltrue([
      for k in ["ingest", "publish", "daily"] : anytrue([
        for e in azurerm_container_app_job.this[k].template[0].container[0].env :
        e.name == "VS_HEARTBEAT_STREAM" && e.value == "Custom-ExampleHeartbeat_CL"
      ])
    ])
    error_message = "ingest, publish y daily reciben VS_HEARTBEAT_STREAM tal cual"
  }
  assert {
    condition = anytrue([
      for e in azurerm_container_app_job.this["publish"].template[0].container[0].env :
      e.name == "VS_VERSION" && e.value == var.image_digest
    ])
    error_message = "el latido lleva el digest de la imagen como versión"
  }
}

run "sin_latido_no_hay_variables" {
  command = plan
  variables {
    heartbeat = null
  }
  assert {
    condition     = !contains([for e in azurerm_container_app_job.this["ingest"].template[0].container[0].env : e.name], "VS_HEARTBEAT_STREAM")
    error_message = "heartbeat = null: sin variables de latido"
  }
}

run "stream_sin_sufijo_CL" {
  command = plan
  variables {
    heartbeat = {
      ingestion_endpoint = "https://dcr-example.invalid"
      dcr_id             = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg-example-monitoring/providers/Microsoft.Insights/dataCollectionRules/dcr-example"
      dcr_immutable_id   = "dcr-00000000000000000000000000000001"
      stream_name        = "Custom-ExampleHeartbeat"
    }
  }
  expect_failures = [var.heartbeat]
}

run "stream_sin_prefijo_Custom" {
  command = plan
  variables {
    heartbeat = {
      ingestion_endpoint = "https://dcr-example.invalid"
      dcr_id             = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg-example-monitoring/providers/Microsoft.Insights/dataCollectionRules/dcr-example"
      dcr_immutable_id   = "dcr-00000000000000000000000000000001"
      stream_name        = "ExampleHeartbeat_CL"
    }
  }
  expect_failures = [var.heartbeat]
}

run "immutable_id_no_valido" {
  command = plan
  variables {
    heartbeat = {
      ingestion_endpoint = "https://dcr-example.invalid"
      dcr_id             = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg-example-monitoring/providers/Microsoft.Insights/dataCollectionRules/dcr-example"
      dcr_immutable_id   = "dcr-123"
      stream_name        = "Custom-ExampleHeartbeat_CL"
    }
  }
  expect_failures = [var.heartbeat]
}
