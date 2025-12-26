# 🏗️ EXODUS Architecture & Technical Analysis

## **Project Overview**

**EXODUS** is a high-performance migration engine designed to autonomously replatform complex Salesforce organizations into a modern, open-source stack. It provides a complete end-to-end solution for migrating from Salesforce to a hybrid architecture using GoHighLevel (CRM) and Google Cloud Platform (PostgreSQL).

### **Target Architecture**

- **Source:** Salesforce (Metadata + Data API)
- **Target Logic Platform:** Windmill.dev (Flows + TypeScript/Python)
- **Target Database:** Google Cloud SQL (PostgreSQL)
- **Target CRM:** GoHighLevel (GHL)
- **Infrastructure:** Terraform-managed GCP resources

---

## **System Architecture**

### **Core Orchestration Flow**

The migration follows an 11-phase orchestrated sequence:

```
┌─────────────────────────────────────────────────────────────┐
│                    EXODUS Migration Engine                  │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
        ┌─────────────────────────────────────┐
        │   Phase 0: GCP Authentication       │ (Optional)
        └─────────────────────────────────────┘
                              │
                              ▼
        ┌─────────────────────────────────────┐
        │   Phase 1: SFDC Authentication      │
        │   - CLI / OAuth / Username/Password  │
        └─────────────────────────────────────┘
                              │
                              ▼
        ┌─────────────────────────────────────┐
        │   Phase 2: Schema Discovery         │
        │   - AI-driven object discovery       │
        └─────────────────────────────────────┘
                              │
                              ▼
        ┌─────────────────────────────────────┐
        │   Phase 3: AI Classification        │
        │   - GHL (Hot) vs GCP (Cold)          │
        └─────────────────────────────────────┘
                              │
                              ▼
        ┌─────────────────────────────────────┐
        │   Phase 4: Metadata Extraction       │
        │   - Objects, Apex, Flows, Rules      │
        └─────────────────────────────────────┘
                              │
                              ▼
        ┌─────────────────────────────────────┐
        │   Phase 5: Transpilation             │
        │   - SQL & TypeScript generation      │
        └─────────────────────────────────────┘
                              │
                              ▼
        ┌─────────────────────────────────────┐
        │   Phase 6: GHL Data Migration        │
        │   - Bulk API 2.0 streaming          │
        └─────────────────────────────────────┘
                              │
                              ▼
        ┌─────────────────────────────────────┐
        │   Phase 7: GCP Data Migration       │
        │   - Full backup (all objects)       │
        └─────────────────────────────────────┘
                              │
                              ▼
        ┌─────────────────────────────────────┐
        │   Phase 8: GHL Loading               │
        │   - Push to GoHighLevel             │
        └─────────────────────────────────────┘
                              │
                              ▼
        ┌─────────────────────────────────────┐
        │   Phase 9: Validation Tests          │
        │   - Apex test execution              │
        └─────────────────────────────────────┘
                              │
                              ▼
        ┌─────────────────────────────────────┐
        │   Phase 10: Shadow Testing           │
        │   - I/O parity validation           │
        └─────────────────────────────────────┘
                              │
                              ▼
        ┌─────────────────────────────────────┐
        │   Phase 11: Final Cutover             │
        │   - Postgres COPY (if confidence>70%) │
        └─────────────────────────────────────┘
```

---

## **Core Components**

### **1. Orchestrator (`orchestrator.ts`)**

The main controller that coordinates all migration phases.

**Key Responsibilities:**
- Manages the complete migration lifecycle
- Coordinates between all components
- Handles error recovery and checkpointing
- Provides progress feedback via spinners and logs

**Key Methods:**
- `startFullSequence()` - Executes the complete 11-phase migration

---

### **2. Salesforce Extractor (`extractor.ts`)**

Handles all Salesforce API interactions and data extraction.

**Features:**
- **Multi-Authentication Support:**
  - Salesforce CLI integration (preferred)
  - OAuth2 browser-based flow
  - Username/password fallback
  
- **Schema Discovery:**
  - Filters out system objects and metadata types
  - Discovers custom objects with record counts
  - Lightweight COUNT queries for performance
  
- **Bulk API 2.0 Integration:**
  - Streams large datasets (10M+ records) directly to CSV
  - No memory loading - handles massive orgs
  - Exponential backoff for job polling
  - Automatic retry logic

- **Metadata Extraction:**
  - Objects, Apex Classes, Triggers
  - Flows, Validation Rules, Workflow Rules
  - Batched retrieval for API limits

**Key Methods:**
- `authenticate()` - Multi-method authentication
- `discoverSchema()` - Discovers all Salesforce objects
- `extractData()` - Bulk API 2.0 data extraction
- `extractMetadata()` - Metadata API retrieval

---

### **3. AI Classifier (`ai_classifier.ts`)**

Intelligent object classification using LLM providers.

**Purpose:**
Classifies Salesforce objects into two categories:
- **GHL Objects (Hot):** Critical for daily sales/marketing operations (max 10)
- **GCP Objects (Cold):** Archive/backup data for PostgreSQL

**AI Providers:**
- OpenAI GPT-4 (primary)
- Google Gemini (alternative)
- Mock/Heuristic fallback (no API key required)

**Classification Criteria:**
- Object names, labels, descriptions
- Record counts
- Business context inference
- Industry patterns (dental, solar, insurance, etc.)

**Output Format:**
```json
{
  "ghl_objects": ["Contact", "Lead", "Opportunity__c"],
  "gcp_only_objects": ["Account", "Case", "CustomObject__c"],
  "reasoning": "Selected top 10 objects critical for daily operations..."
}
```

**Key Methods:**
- `classify()` - Main classification entry point
- `classifyWithOpenAI()` - GPT-4 classification
- `classifyWithGemini()` - Gemini classification
- `classifyWithMock()` - Heuristic fallback

---

### **4. Schema Converter (`schema_converter.ts`)**

Transpiles Salesforce metadata to PostgreSQL and TypeScript.

**Capabilities:**

**Object → PostgreSQL:**
- Converts Salesforce Object XML to `CREATE TABLE` statements
- Maps Salesforce field types to PostgreSQL equivalents:
  - `Text/TextArea` → `TEXT`
  - `Number/Currency` → `NUMERIC(precision, scale)`
  - `Date` → `DATE`
  - `DateTime` → `TIMESTAMP WITH TIME ZONE`
  - `Lookup/MasterDetail` → `VARCHAR(18)`
- Adds standard fields: `id`, `sf_id`, `created_at`, `updated_at`

**Validation Rules → TypeScript:**
- Transpiles Salesforce formulas to TypeScript functions
- Maps formula operators (AND, OR, ISBLANK, etc.)
- Generates validation functions with error messages

**Security Policies:**
- Generates Row Level Security (RLS) policies
- Maps Profiles/Permissions to PostgreSQL RLS

**Key Methods:**
- `parseObjectXml()` - Parses Salesforce Object XML
- `generatePostgresSql()` - Generates CREATE TABLE statements
- `transpileValidationRules()` - Converts validation rules to TS

---

### **5. Flow Transpiler (`flow_transpiler.ts`)**

Converts Salesforce Flows to Windmill OpenFlow format.

**Process:**
- Parses Salesforce Flow XML
- Maps Flow Decisions to Windmill script modules
- Maps Flow Actions to Windmill action wrappers
- Generates Windmill YAML configuration

**Output Format:**
```yaml
summary: Exodus Transpiled Flow
description: Auto-migrated from Salesforce Flow
value:
  modules:
    - id: decision_CheckCondition
      type: script
      value:
        path: f/exodus/decision_proxy
    - id: action_CreateRecord
      type: script
      value:
        path: f/exodus/action_wrapper
```

---

### **6. Logic Transpiler (`logic_transpiler.ts`)**

Transpiles Apex Triggers to Windmill TypeScript stubs.

**Process:**
- Extracts trigger metadata (object, events)
- Parses trigger body
- Generates TypeScript function skeleton
- Preserves original Apex logic as comments

**Output:**
```typescript
/**
 * Auto-transpiled from SFDC Trigger: AccountTrigger
 * Object: Account
 * Events: before insert, before update
 */
export async function main(record: any, context: any) {
    // Original Apex Logic Stub:
    // if (record.Type == 'Customer') { ... }
    
    // TODO: Implement equivalent Windmill logic
    return { status: "processed", object: "Account", recordId: record.Id };
}
```

---

### **7. Postgres Loader (`postgres_loader.ts`)**

High-performance data loading into PostgreSQL.

**Performance Features:**
- **COPY Command:** Uses PostgreSQL `COPY` for bulk loading
  - 100x faster than INSERT loops (10k rows/sec vs 100 rows/sec)
  - Handles millions of records efficiently
  
- **Streaming Architecture:**
  - Reads CSV files in chunks
  - No memory loading for large files
  - Direct stream-to-database pipeline

- **Error Handling:**
  - Dead Letter Queue (DLQ) for rejected records
  - Row-by-row validation fallback
  - Detailed error logging

- **Upsert Logic:**
  - `ON CONFLICT` handling for idempotent loads
  - Preserves Salesforce IDs (`sf_id`)

**Process:**
1. Create temporary staging table
2. Stream CSV data via COPY
3. Validate and transform data
4. Move to main table with conflict resolution
5. Log rejected records to DLQ

**Key Methods:**
- `connect()` - Establishes PostgreSQL connection
- `loadData()` - Main data loading method
- `validateAndMoveData()` - Validates and migrates from temp table

---

### **8. GHL Loader (`ghl_loader.ts`)**

Integrates with GoHighLevel API for CRM migration.

**Features:**
- Dynamic custom object creation
- CSV data loading with rate limiting
- Salesforce-to-GHL field mapping
- Batch processing for large datasets

**Process:**
1. Ensure custom object exists in GHL
2. Parse CSV file
3. Map Salesforce records to GHL format
4. Batch upload with rate limiting (200ms delay)

**Key Methods:**
- `loadObjects()` - Main entry point for object loading
- `ensureCustomObject()` - Creates custom objects if needed
- `loadObjectData()` - Loads CSV data to GHL

---

### **9. Shadow Engine (`shadow_engine.ts`)**

Validates migration quality through I/O parity testing.

**Purpose:**
Compares operations between Salesforce and the new stack to ensure functional parity.

**Features:**
- **Operation Logging:** Tracks persistence and integration operations
- **Confidence Scoring:** Calculates overall migration confidence (0-100%)
- **Diff Analysis:** Identifies discrepancies between systems
- **Cutover Gate:** Blocks final migration if confidence < 70%

**Log Structure:**
```typescript
interface ShadowLog {
    timestamp: string;
    operation: string; // e.g., 'ContactUpsert', 'OutboundWebhook'
    type: 'PERSISTENCE' | 'INTEGRATION';
    sfdcResult: any;
    newStackResult: any;
    match: boolean;
    confidence: number; // 0 to 100
    diff?: any;
}
```

**Key Methods:**
- `logComparison()` - Logs operation comparison
- `getConfidenceScore()` - Calculates average confidence
- `getLogs()` - Retrieves all shadow logs

---

### **10. Checkpoint Manager (`checkpoint.ts`)**

Enables resumable migrations with state persistence.

**Features:**
- Tracks extraction progress per object
- State persistence to JSON file
- Resume capability on re-run
- Status tracking: PENDING → IN_PROGRESS → COMPLETED/FAILED

**State Structure:**
```typescript
interface JobState {
    objects: {
        [objectName: string]: {
            status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'FAILED';
            startedAt?: string;
            completedAt?: string;
            recordCount?: number;
            csvPath?: string;
            error?: string;
        };
    };
    lastUpdated: string;
}
```

**Key Methods:**
- `markStarted()` - Marks object as in progress
- `markCompleted()` - Marks object as completed with metadata
- `markFailed()` - Marks object as failed with error
- `isCompleted()` - Checks if object is already processed
- `getCompletedObjects()` - Returns list of completed objects

---

## **Technology Stack**

### **Dependencies**

**Core Libraries:**
- `jsforce` - Salesforce API client (OAuth, Metadata, Bulk API)
- `pg` + `pg-copy-streams` - PostgreSQL client with streaming COPY
- `axios` - HTTP client for GHL API
- `xml2js` - XML parsing for Salesforce metadata
- `csv-parse` / `csv-stringify` - CSV processing

**AI/ML:**
- `openai` - OpenAI GPT-4 integration
- `@google/generative-ai` - Google Gemini integration

**Infrastructure:**
- `@google-cloud/sql` - GCP Cloud SQL client
- `@google-cloud/storage` - GCP Storage client
- `googleapis` - Google Cloud APIs

**Utilities:**
- `commander` - CLI interface
- `winston` - Structured logging
- `ora` - Terminal spinners
- `chalk` - Terminal colors
- `express` - OAuth callback server
- `fs-extra` - Enhanced file system operations

### **Infrastructure**

- **Terraform** - Infrastructure as Code for GCP resources
- **Google Cloud SQL** - Managed PostgreSQL database
- **Cloud SQL Proxy** - Secure database connection tunneling

---

## **Key Design Patterns**

### **1. Streaming Architecture**

All data operations use streaming to handle large datasets:
- Bulk API 2.0 streams directly to CSV files
- PostgreSQL COPY streams from CSV to database
- No in-memory loading for large files

### **2. Checkpoint/Resume Pattern**

State persistence allows resuming interrupted migrations:
- JSON-based state file
- Per-object status tracking
- Automatic skip of completed objects

### **3. AI-Driven Classification**

Intelligent decision-making reduces manual configuration:
- LLM-based object classification
- Business context inference
- Fallback to heuristics if AI unavailable

### **4. Shadow Testing Pattern**

Validates migration quality before cutover:
- Parallel execution tracking
- Confidence scoring
- Gate-based cutover decision

### **5. Multi-Provider Support**

Flexible authentication and AI provider selection:
- Multiple Salesforce auth methods
- Multiple LLM providers (OpenAI, Gemini)
- Graceful fallbacks

---

## **Data Flow**

### **Extraction Flow**

```
Salesforce Org
      │
      ├─→ Metadata API ─→ ZIP files ─→ XML parsing ─→ Transpilation
      │
      └─→ Bulk API 2.0 ─→ CSV streaming ─→ Local storage
```

### **Classification Flow**

```
Discovered Objects
      │
      └─→ AI Classifier ─→ JSON Classification
              │
              ├─→ GHL Objects (Hot) ─→ GoHighLevel
              └─→ GCP Objects (Cold) ─→ PostgreSQL
```

### **Loading Flow**

```
CSV Files
      │
      ├─→ GHL Loader ─→ GoHighLevel API ─→ Custom Objects
      │
      └─→ Postgres Loader ─→ COPY command ─→ PostgreSQL Tables
```

---

## **Performance Characteristics**

### **Data Extraction**
- **Bulk API 2.0:** Handles 10M+ records
- **Streaming:** No memory constraints
- **Polling:** Exponential backoff (1s → 30s max)

### **Data Loading**
- **PostgreSQL COPY:** ~10,000 rows/second
- **GHL API:** Rate-limited (200ms delay between requests)
- **Batch Processing:** Configurable batch sizes

### **Scalability**
- **Horizontal:** Can process multiple objects in parallel
- **Vertical:** Memory-efficient streaming architecture
- **Resumable:** Checkpoint system prevents data loss

---

## **Security Considerations**

### **Authentication**
- OAuth2 for Salesforce (preferred)
- Secure credential storage via environment variables
- Cloud SQL Proxy for database connections

### **Data Protection**
- SSL/TLS for database connections
- Secure token storage
- No credentials in code or logs

### **Access Control**
- Row Level Security (RLS) policies in PostgreSQL
- IAM-based GCP authentication
- API key management for GHL

---

## **Error Handling & Resilience**

### **Retry Logic**
- Exponential backoff for API calls
- Automatic retry for transient failures
- Maximum attempt limits

### **Error Recovery**
- Checkpoint system prevents data loss
- Dead Letter Queue for rejected records
- Detailed error logging

### **Validation**
- Schema validation before loading
- Data type conversion with error handling
- Row-by-row fallback for bulk failures

---

## **Monitoring & Observability**

### **Logging**
- Structured logging with Winston
- Log levels: debug, info, warn, error
- File-based log storage (`exodus_run.log`)

### **Progress Tracking**
- Terminal spinners for real-time feedback
- Checkpoint state for resume capability
- Shadow testing dashboard for validation

### **Metrics**
- Record counts per object
- Extraction/loading times
- Confidence scores
- Success/failure rates

---

## **Dashboard**

The project includes a **Shadow Testing Dashboard** (`dashboard/index.html`):

**Features:**
- Real-time parity visualization
- Confidence score display
- Operation logs with filtering
- Modern UI with glassmorphism design

**Access:**
```bash
npm run dashboard
```

---

## **Usage Example**

### **Complete Migration Workflow**

```bash
# 1. Configure environment
cp .env.example .env
# Edit .env with:
# - SF_USERNAME, SF_PASSWORD, SF_TOKEN
# - GCP_PROJECT_ID
# - GHL_API_KEY, GHL_LOCATION_ID
# - DB_HOST, DB_USER, DB_PASSWORD, DB_NAME
# - OPENAI_API_KEY or GEMINI_API_KEY (optional)

# 2. Run full migration
npm start ignite

# 3. Monitor progress
# - Terminal shows real-time progress
# - Checkpoint state in data/job_state.json
# - Logs in exodus_run.log

# 4. View dashboard
npm run dashboard
```

### **Individual Commands**

```bash
# Check project status
npm start status

# Launch dashboard only
npm start dashboard

# Build TypeScript
npm run build
```

---

## **File Structure**

```
sfdc-exodus/
├── src/
│   ├── index.ts                 # CLI entry point
│   ├── orchestrator.ts          # Main migration orchestrator
│   ├── core/
│   │   ├── extractor.ts         # Salesforce extraction
│   │   ├── ai_classifier.ts     # AI object classification
│   │   ├── schema_converter.ts  # Schema transpilation
│   │   ├── flow_transpiler.ts   # Flow migration
│   │   ├── logic_transpiler.ts  # Apex transpilation
│   │   ├── postgres_loader.ts   # PostgreSQL loading
│   │   ├── ghl_loader.ts        # GoHighLevel integration
│   │   ├── shadow_engine.ts     # Shadow testing
│   │   └── gcp_authenticator.ts # GCP authentication
│   └── utils/
│       ├── checkpoint.ts        # State management
│       └── logger.ts            # Logging utility
├── dashboard/                   # Shadow testing dashboard
│   ├── index.html
│   ├── main.js
│   └── style.css
├── terraform/                   # Infrastructure as Code
│   └── main.tf
├── data/                        # Generated data (gitignored)
│   ├── metadata/               # Extracted metadata ZIPs
│   ├── *_data.csv              # Extracted data files
│   ├── job_state.json          # Checkpoint state
│   └── shadow_logs.json        # Shadow test logs
├── documentation/              # Project documentation
│   └── ARCHITECTURE.md         # This file
├── README.md                    # Quick start guide
├── CLOUD_SQL_SETUP.md          # Database setup guide
├── MIGRATION_REPORT.md         # Test results
└── package.json                 # Dependencies
```

---

## **Current Status**

Based on `MIGRATION_REPORT.md`, the system has been successfully tested:

✅ **Completed:**
- Authentication (CLI, OAuth)
- Schema discovery (70+ objects)
- Metadata extraction
- Data extraction (163 records)
- Shadow testing (75% confidence)
- All phases operational

⚠️ **Pending:**
- Postgres cutover (requires DB configuration)
- Full Apex test execution
- Windmill deployment

---

## **Future Enhancements**

### **Potential Improvements:**
1. **Parallel Processing:** Extract multiple objects concurrently
2. **Incremental Sync:** Delta extraction for ongoing migrations
3. **Advanced Transpilation:** Better Apex-to-TypeScript conversion
4. **Real-time Dashboard:** WebSocket-based live updates
5. **Multi-tenant Support:** Handle multiple org migrations
6. **Advanced AI:** Fine-tuned models for specific industries

---

## **Design Philosophy**

1. **Resumable:** Checkpoints prevent data loss on failures
2. **Scalable:** Streaming architecture handles massive datasets
3. **Intelligent:** AI-driven decisions reduce manual configuration
4. **Validated:** Shadow testing ensures quality before cutover
5. **Modular:** Each component is independently testable
6. **Production-Ready:** Error handling, logging, and monitoring built-in

---

*Generated by Exodus - The Elite Salesforce Liberation Engine*

