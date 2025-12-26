# 🚀 EXODUS: The Elite Salesforce Liberation Engine

**Exodus** is a high-performance migration architect designed to autonomously replatform complex Salesforce organizations into a modern, open-source stack.

## 🛠 Features
- **Phase 1: Extraction** - High-speed metadata and record data extraction using Bulk API 2.0.
- **Phase 2: Transpilation** - Automatic conversion of `Object.xml` to Postgres SQL and Apex/Flows to Windmill TypeScript/OpenFlow.
- **Phase 3: Loader** - Automated data loading into Google Cloud SQL and GoHighLevel.
- **Phase 4: Validation** - Remote execution of Apex test classes to ensure source integrity before migration.

## ⚡ Quick Start

```bash
# 1. Clone/Initialize
mkdir sfdc-exodus && cd sfdc-exodus
# (Assuming files are already populated by the agent)

# 2. Configure environment
cp .env.example .env
# Edit .env with your credentials

# 3. Install dependencies
npm install

# 4. Ignite the sequence
npm start ignite
```

## 🏗 Stack
- **Source:** Salesforce (Metadata + Data API)
- **Logic:** Windmill.dev (Flows + TS/Python)
- **Data:** GCP Cloud SQL (PostgreSQL)
- **CRM/Front:** GoHighLevel (GHL)
- **Infra:** Terraform

---
*Built with Architectural Rigor by the Exodus Principal Engineering Team.*
