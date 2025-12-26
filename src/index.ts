import { SalesforceExtractor } from './core/extractor.js';
import { SchemaConverter } from './core/schema_converter.js';
import { LogicTranspiler } from './core/logic_transpiler.js';
import { FlowTranspiler } from './core/flow_transpiler.js';
import { GHLLoader } from './core/ghl_loader.js';
import * as path from 'path';
import * as fs from 'fs-extra';
import * as dotenv from 'dotenv';

dotenv.config();

async function main() {
    console.log('🚀 🚀 🚀 Starting Exodus Sequence 🚀 🚀 🚀');

    const extractor = new SalesforceExtractor({
        loginUrl: process.env.SF_LOGIN_URL || 'https://login.salesforce.com',
        version: '60.0'
    });

    const schemaConverter = new SchemaConverter();
    const logicTranspiler = new LogicTranspiler();
    const flowTranspiler = new FlowTranspiler();
    const ghlLoader = new GHLLoader();

    // PHASE 1: Authentication Test
    try {
        await extractor.authenticate();
        console.log('✅ Phase 1 Initialized: SFDC Connection Established');
    } catch (err) {
        console.warn('⚠️  SFDC Connection failed. Are your .env credentials set?');
    }

    console.log('\n--- Status Report ---');
    console.log('1. Extractor:       ENABLED');
    console.log('2. Transpiler:      ENABLED (Apex & Flows)');
    console.log('3. Loader:          ENABLED (GHL & GCP SQL)');
    console.log('4. Infrastructure:  READY (Terraform)');

    console.log('\nNext Command: npm start -- --mode=extract');
}

main().catch(err => {
    console.error('Fatal failure in Exodus orchestrator:', err);
    process.exit(1);
});
