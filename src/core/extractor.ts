import * as jsforce from 'jsforce';
import fs from 'fs-extra';
import * as path from 'path';
import * as dotenv from 'dotenv';
import express from 'express';
import open from 'open';
import { createWriteStream } from 'fs';
import { pipeline } from 'stream/promises';
import { logger } from '../utils/logger.js';
import axios from 'axios';

dotenv.config();

export interface ExtractorConfig {
    loginUrl: string;
    version: string;
    clientId?: string;
    clientSecret?: string;
    redirectUri?: string;
}

export class SalesforceExtractor {
    private conn: jsforce.Connection;
    private metadataDir: string;
    private oauth2?: jsforce.OAuth2;

    constructor(config: ExtractorConfig) {
        if (config.clientId && config.redirectUri) {
            this.oauth2 = new jsforce.OAuth2({
                loginUrl: config.loginUrl,
                clientId: config.clientId,
                clientSecret: config.clientSecret,
                redirectUri: config.redirectUri
            });
            this.conn = new jsforce.Connection({ oauth2: this.oauth2, version: config.version });
        } else {
            this.conn = new jsforce.Connection({
                loginUrl: config.loginUrl,
                version: config.version
            });
        }
        this.metadataDir = path.join(process.cwd(), 'data', 'metadata');
    }

    async authenticate(): Promise<void> {
        // Check if OAuth credentials are actually configured (not placeholders)
        const hasRealOAuth = this.oauth2 &&
            process.env.SF_CLIENT_ID &&
            process.env.SF_CLIENT_ID !== 'your_oauth_client_id';

        // Try CLI first if OAuth not properly configured
        if (!hasRealOAuth) {
            try {
                await this.loginWithCLI();
                return;
            } catch (err) {
                logger.info('SF CLI auth unavailable, trying username/password...');
            }
        }

        if (hasRealOAuth) {
            return this.loginWithBrowser();
        }

        logger.info('Authenticating with username/password...');
        try {
            await this.conn.login(
                process.env.SF_USERNAME!,
                process.env.SF_PASSWORD! + (process.env.SF_TOKEN || '')
            );
            logger.info('Authentication successful.');
        } catch (error: any) {
            logger.error('Authentication failed', { error: error.message });
            throw error;
        }
    }

    async loginWithCLI(): Promise<void> {
        logger.info('🚀 Attempting to authenticate via Salesforce CLI...');
        const { execSync } = await import('child_process');
        try {
            const result = execSync('sf org display --json', { encoding: 'utf8' });
            const orgInfo = JSON.parse(result).result;

            this.conn = new jsforce.Connection({
                instanceUrl: orgInfo.instanceUrl,
                accessToken: orgInfo.accessToken,
                version: '60.0'
            });

            logger.info(`✅ Authenticated via SF CLI as ${orgInfo.username}`);
        } catch (err) {
            logger.info('No default SF CLI org found. Initiating web login...');
            execSync('sf org login web', { stdio: 'inherit' });

            const result = execSync('sf org display --json', { encoding: 'utf8' });
            const orgInfo = JSON.parse(result).result;

            this.conn = new jsforce.Connection({
                instanceUrl: orgInfo.instanceUrl,
                accessToken: orgInfo.accessToken,
                version: '60.0'
            });
            logger.info(`✅ Authenticated via SF CLI as ${orgInfo.username}`);
        }
    }

    async loginWithBrowser(): Promise<void> {
        if (!this.oauth2 || !this.oauth2.redirectUri) {
            throw new Error('OAuth2 configuration or Redirect URI missing.');
        }

        return new Promise((resolve, reject) => {
            const app = express();
            const url = new URL(this.oauth2!.redirectUri!);
            const port = url.port || 3000;

            const server = app.listen(port, async () => {
                const authUrl = this.oauth2!.getAuthorizationUrl({ scope: 'api id web refresh_token' });
                logger.info(`\n🚀 Opening browser for Salesforce login...`);
                logger.info(`🔗 URL: ${authUrl}\n`);
                await open(authUrl);
            });

            app.get(url.pathname, async (req, res) => {
                const code = req.query.code as string;
                if (!code) {
                    res.send('Authorization failed. No code found.');
                    return reject(new Error('No authorization code returned.'));
                }

                try {
                    await this.conn.authorize(code);
                    res.send('<h1>Authentication Successful!</h1><p>You can close this window now and return to the terminal.</p>');
                    logger.info('✅ Browser-based OAuth successful.');
                    logger.info(`   Instance URL: ${this.conn.instanceUrl}`);

                    server.close();
                    resolve();
                } catch (err: any) {
                    logger.error('OAuth authorization failed', { error: err.message });
                    res.status(500).send('<h1>Authentication Failed</h1>');
                    reject(err);
                }
            });
        });
    }

    async extractMetadata(types: any[]): Promise<void> {
        logger.info(`Starting metadata extraction for ${types.length} types...`);

        const chunkSize = 3;
        for (let i = 0; i < types.length; i += chunkSize) {
            const chunk = types.slice(i, i + chunkSize);
            await this.retrieveBatch(chunk);
        }
    }

    private async retrieveBatch(types: any[]): Promise<void> {
        logger.info(`Retrieving batch: ${JSON.stringify(types)}`);
        return new Promise((resolve, reject) => {
            const retrieveRequest = {
                apiVersion: this.conn.version,
                unpackaged: {
                    types: types.map(t => ({
                        name: t.type,
                        members: Array.isArray(t.members) ? t.members : [t.members]
                    })),
                    version: this.conn.version
                }
            };

            const locator = this.conn.metadata.retrieve(retrieveRequest as any) as any;

            locator.on('progress', (p: any) => logger.debug(`Metadata retrieval progress: ${p.status}`));

            locator.then(async (result: any) => {
                if (result.zipFile) {
                    const zipBuffer = Buffer.from(result.zipFile, 'base64');
                    const outputPath = path.join(this.metadataDir, `metadata_batch_${Date.now()}.zip`);
                    await fs.ensureDir(this.metadataDir);
                    await fs.writeFile(outputPath, zipBuffer);
                    logger.info(`Saved metadata batch to ${outputPath}`);
                }
                resolve();
            }).catch((err: any) => {
                logger.error('Metadata retrieve error', { error: err.message, stack: err.stack });
                reject(err);
            });
        });
    }

    async listMetadataTypes(): Promise<any> {
        return await this.conn.metadata.describe(this.conn.version);
    }

    /**
     * Discovers all Salesforce objects in the org and returns a lightweight summary.
     * Filters out system noise (ApexClass, StaticResource, etc.) and focuses on data objects.
     */
    async discoverSchema(): Promise<Array<{ name: string; label: string; description?: string; recordCount: number; isCustom: boolean }>> {
        logger.info('Discovering Salesforce schema...');
        
        try {
            // Get global describe to see all objects
            const globalDescribe = await this.conn.describeGlobal();
            
            // Filter out system objects and metadata types
            const systemObjectPrefixes = [
                'Apex', 'StaticResource', 'Document', 'EmailTemplate', 
                'Report', 'Dashboard', 'Folder', 'Profile', 'PermissionSet',
                'Workflow', 'Flow', 'Process', 'Approval', 'Queue', 'Group',
                'User', 'Role', 'Territory', 'Pricebook', 'Contract', 'Order',
                'Content', 'Feed', 'Collaboration', 'Idea', 'Solution', 'Knowledge',
                'Platform', 'Package', 'Installed', 'Setup', 'CustomMetadata',
                'CustomSetting', 'Remote', 'Named', 'External', 'PlatformEvent',
                'EventBus', 'Streaming', 'ChangeEvent', 'Async', 'Batch', 'Scheduled'
            ];

            const systemObjects = new Set([
                'ApexClass', 'ApexTrigger', 'ApexComponent', 'ApexPage',
                'StaticResource', 'EmailTemplate', 'Document', 'Folder',
                'Report', 'Dashboard', 'Profile', 'PermissionSet', 'User',
                'Group', 'Queue', 'Role', 'Territory', 'Pricebook2',
                'Contract', 'Order', 'OrderItem', 'ContentVersion', 'ContentDocument',
                'FeedItem', 'FeedComment', 'CollaborationGroup', 'Idea', 'Solution',
                'KnowledgeArticle', 'PlatformEvent', 'EventBus', 'ChangeEvent',
                'AsyncApexJob', 'BatchApexJob', 'ScheduledJob', 'CronTrigger'
            ]);

            const discoveredObjects: Array<{ name: string; label: string; description?: string; recordCount: number; isCustom: boolean }> = [];

            // Process each sobject
            for (const sobject of globalDescribe.sobjects) {
                const name = sobject.name;
                
                // Skip system objects
                if (systemObjects.has(name)) {
                    continue;
                }

                // Skip objects with system prefixes
                if (systemObjectPrefixes.some(prefix => name.startsWith(prefix))) {
                    continue;
                }

                // Skip objects that are clearly metadata, not data
                if (name.endsWith('__mdt') || name.endsWith('__e') || name.includes('__Share') || name.includes('__History')) {
                    continue;
                }

                try {
                    // Get detailed describe for record count and metadata
                    const describe = await this.conn.sobject(name).describe();
                    
                    const isCustom = describe.custom || name.endsWith('__c');
                    
                    // Get approximate record count (this is a lightweight operation)
                    let recordCount = 0;
                    try {
                        // Use a COUNT query - lightweight and fast
                        const countResult = await this.conn.query(`SELECT COUNT() FROM ${name} LIMIT 1`);
                        recordCount = countResult.totalSize || 0;
                    } catch (countErr: any) {
                        // If count fails, object might not be queryable (e.g., some system objects)
                        logger.debug(`Could not get record count for ${name}`, { error: countErr.message });
                        recordCount = 0;
                    }

                    discoveredObjects.push({
                        name: name,
                        label: describe.label || name,
                        description: describe.label || undefined,
                        recordCount: recordCount,
                        isCustom: isCustom
                    });

                    logger.debug(`Discovered object: ${name} (${recordCount} records, custom: ${isCustom})`);
                } catch (describeErr: any) {
                    // Skip objects we can't describe (likely permissions issue)
                    logger.debug(`Could not describe object ${name}`, { error: describeErr.message });
                    continue;
                }
            }

            logger.info(`Schema discovery complete: ${discoveredObjects.length} objects found`);
            return discoveredObjects;
        } catch (err: any) {
            logger.error('Schema discovery failed', { error: err.message, stack: err.stack });
            throw err;
        }
    }

    /**
     * Extracts data using Bulk API 2.0 with streaming to CSV file.
     * This method handles 10M+ records without loading into memory.
     */
    async extractData(sobjectType: string, query?: string): Promise<string> {
        logger.info(`Starting Bulk API 2.0 extraction for ${sobjectType}...`);
        
        // Build query - get all fields if not provided
        let soqlQuery = query;
        if (!soqlQuery) {
            try {
                const describeResult = await this.conn.sobject(sobjectType).describe();
                const fieldNames = describeResult.fields
                    .map((f: any) => f.name)
                    .filter((name: string) => !name.includes('.')) // Exclude relationship fields for now
                    .join(', ');
                soqlQuery = `SELECT ${fieldNames} FROM ${sobjectType}`;
                logger.info(`Generated query with ${describeResult.fields.length} fields for ${sobjectType}`);
        } catch (err) {
                logger.warn(`Failed to describe ${sobjectType}, using default fields`, { error: err });
                soqlQuery = `SELECT Id, Name, CreatedDate FROM ${sobjectType}`;
            }
        }

        const csvPath = path.join(process.cwd(), 'data', `${sobjectType.toLowerCase()}_data.csv`);
        await fs.ensureDir(path.dirname(csvPath));

        try {
            // Step 1: Create Bulk API 2.0 job
            logger.info(`Submitting Bulk API 2.0 job for ${sobjectType}...`);
            const job = await this.conn.bulk2.createJob({
                object: sobjectType,
                operation: 'query',
                contentType: 'CSV'
            });

            logger.info(`Job created: ${job.id}`, { jobId: job.id, sobjectType });

            // Step 2: Submit query
            const queryJob = await this.conn.bulk2.query(job.id, soqlQuery);
            logger.info(`Query submitted to job ${job.id}`);

            // Step 3: Poll for job completion with exponential backoff
            const jobInfo = await this.pollJobStatus(job.id, sobjectType);
            
            if (jobInfo.state === 'JobComplete') {
                logger.info(`Job ${job.id} completed successfully`, { 
                    totalRecords: jobInfo.numberRecordsProcessed 
                });

                // Step 4: Stream CSV results to file
                await this.streamJobResults(job.id, csvPath, sobjectType);
                
                logger.info(`✅ Extracted data for ${sobjectType} to ${csvPath}`);
                return csvPath;
            } else if (jobInfo.state === 'Failed' || jobInfo.state === 'Aborted') {
                throw new Error(`Bulk API job ${job.id} failed: ${jobInfo.errorMessage || 'Unknown error'}`);
            } else {
                throw new Error(`Bulk API job ${job.id} ended in unexpected state: ${jobInfo.state}`);
            }
        } catch (err: any) {
            logger.error(`Error extracting ${sobjectType}`, { error: err.message, stack: err.stack });
            throw err;
        }
    }

    /**
     * Polls Bulk API 2.0 job status with exponential backoff.
     */
    private async pollJobStatus(jobId: string, sobjectType: string): Promise<any> {
        let attempt = 0;
        let delay = 1000; // Start with 1 second
        const maxDelay = 30000; // Max 30 seconds
        const maxAttempts = 300; // 5 minutes max wait time

        while (attempt < maxAttempts) {
            try {
                const jobInfo = await this.conn.bulk2.job(jobId);
                
                logger.debug(`Job ${jobId} status: ${jobInfo.state}`, { 
                    state: jobInfo.state,
                    attempt: attempt + 1,
                    recordsProcessed: jobInfo.numberRecordsProcessed
                });

                if (jobInfo.state === 'JobComplete' || 
                    jobInfo.state === 'Failed' || 
                    jobInfo.state === 'Aborted') {
                    return jobInfo;
                }

                // Exponential backoff
                await new Promise(resolve => setTimeout(resolve, delay));
                delay = Math.min(delay * 1.5, maxDelay);
                attempt++;
            } catch (err: any) {
                logger.warn(`Error polling job ${jobId}`, { error: err.message, attempt: attempt + 1 });
                await new Promise(resolve => setTimeout(resolve, delay));
                delay = Math.min(delay * 1.5, maxDelay);
                attempt++;
            }
        }

        throw new Error(`Job ${jobId} did not complete within timeout period`);
    }

    /**
     * Streams CSV results from Bulk API 2.0 job directly to file.
     * This avoids loading the entire dataset into memory.
     */
    private async streamJobResults(jobId: string, csvPath: string, sobjectType: string): Promise<void> {
        try {
            // Get successful results
            const results = await this.conn.bulk2.queryResults(jobId);
            
            if (!results || results.length === 0) {
                logger.warn(`No results found for job ${jobId}`);
                // Create empty CSV with header
                await fs.writeFile(csvPath, '');
                return;
            }

            // Create write stream
            const writeStream = createWriteStream(csvPath);
            
            // Stream each result batch
            for (const resultId of results) {
                const resultUrl = `${this.conn.instanceUrl}/services/data/v${this.conn.version}/jobs/query/${jobId}/results/${resultId}`;
                
                logger.debug(`Streaming result batch ${resultId} for job ${jobId}`);
                
                // Download and stream CSV chunk
                const response = await axios({
                    method: 'GET',
                    url: resultUrl,
                    headers: {
                        'Authorization': `Bearer ${this.conn.accessToken}`,
                        'Accept': 'text/csv'
                    },
                    responseType: 'stream'
                });

                // Pipe response to file (append mode for subsequent batches)
                await new Promise((resolve, reject) => {
                    response.data.pipe(writeStream, { end: false });
                    response.data.on('end', resolve);
                    response.data.on('error', reject);
                });
            }

            writeStream.end();
            await new Promise((resolve, reject) => {
                writeStream.on('finish', resolve);
                writeStream.on('error', reject);
            });

            logger.info(`Streamed all results for job ${jobId} to ${csvPath}`);
        } catch (err: any) {
            logger.error(`Error streaming results for job ${jobId}`, { error: err.message });
            throw err;
        }
    }

    async runTests(testClasses: string[]): Promise<any> {
        logger.info(`Running test classes: ${testClasses.join(', ')}`);
        return await (this.conn.tooling as any).runTestsAsynchronous({
            classNames: testClasses.join(','),
            testLevel: 'RunSpecifiedTests'
        });
    }
}
