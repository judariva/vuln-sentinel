# Marca explícita (VS-BRAND-1): la API y todos los jobs reciben VS_BRAND. En producción el código no
# arranca sin ella ni con la de ejemplo, así que el módulo nunca deja que se elija esa. Proveedor
# simulado, sin nube. Valores ficticios.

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

run "la_api_y_todos_los_jobs_reciben_vs_brand" {
  command = plan
  assert {
    condition = alltrue([
      for k, job in azurerm_container_app_job.this : anytrue([
        for e in job.template[0].container[0].env : e.name == "VS_BRAND" && e.value == "brand.yaml"
      ])
    ])
    error_message = "cada job recibe VS_BRAND=brand.yaml por defecto"
  }
  assert {
    condition = anytrue([
      for e in azurerm_container_app.api.template[0].container[0].env :
      e.name == "VS_BRAND" && e.value == "brand.yaml"
    ])
    error_message = "la API recibe VS_BRAND=brand.yaml por defecto"
  }
}

run "otra_marca_explicita" {
  command = plan
  variables {
    brand_file = "/mnt/brand/brand.yaml"
  }
  assert {
    condition = anytrue([
      for e in azurerm_container_app_job.this["publish"].template[0].container[0].env :
      e.name == "VS_BRAND" && e.value == "/mnt/brand/brand.yaml"
    ])
    error_message = "brand_file llega tal cual"
  }
}

run "la_marca_de_ejemplo_no_vale" {
  command = plan
  variables {
    brand_file = "brand.example.yaml"
  }
  expect_failures = [var.brand_file]
}

run "sin_escapar_de_config" {
  command = plan
  variables {
    brand_file = "../etc/brand.yaml"
  }
  expect_failures = [var.brand_file]
}
