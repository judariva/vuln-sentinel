# CPU y memoria de los jobs (FIX-VS-2): por defecto las de siempre; se cambian por job, y solo a
# combinaciones que admite el perfil Consumption. Proveedor simulado, sin nube.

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
}

run "por_defecto_025_y_05Gi" {
  command = plan
  assert {
    condition = alltrue([
      for j in values(azurerm_container_app_job.this) :
      j.template[0].container[0].cpu == 0.25 && j.template[0].container[0].memory == "0.5Gi"
    ])
    error_message = "sin var.jobs, todos los jobs siguen con 0.25 vCPU y 0.5Gi"
  }
}

run "solo_cambia_el_job_nombrado" {
  command = plan
  variables {
    jobs = { ingest = { cpu = 0.5, memory = "1Gi" } }
  }
  assert {
    condition     = azurerm_container_app_job.this["ingest"].template[0].container[0].cpu == 0.5 && azurerm_container_app_job.this["ingest"].template[0].container[0].memory == "1Gi"
    error_message = "ingest recibe lo pedido"
  }
  assert {
    condition     = azurerm_container_app_job.this["publish"].template[0].container[0].memory == "0.5Gi"
    error_message = "publish no cambia"
  }
}

run "combinacion_no_admitida" {
  command = plan
  variables {
    jobs = { ingest = { cpu = 0.25, memory = "1Gi" } }
  }
  expect_failures = [var.jobs]
}

run "job_desconocido" {
  command = plan
  variables {
    jobs = { ingesta = { cpu = 0.5, memory = "1Gi" } }
  }
  expect_failures = [var.jobs]
}
