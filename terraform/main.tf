provider "google" {
  project = var.project_id
  region  = var.region
}

variable "project_id" {
  description = "The GCP project ID"
  type        = string
}

variable "region" {
  default = "us-central1"
}

# Cloud SQL (Postgres)
resource "google_sql_database_instance" "exodus_db" {
  name             = "exodus-postgres"
  database_version = "POSTGRES_15"
  region           = var.region

  settings {
    tier = "db-f1-micro"
  }
}

resource "google_sql_database" "database" {
  name     = "sfdc_exodus"
  instance = google_sql_database_instance.exodus_db.name
}

# Cloud Storage for metadata backups
resource "google_storage_bucket" "metadata_vault" {
  name          = "${var.project_id}-exodus-metadata"
  location      = var.region
  force_destroy = true
}

# Output the connection name
output "db_connection_name" {
  value = google_sql_database_instance.exodus_db.connection_name
}
