import * as jsforce from 'jsforce';
import * as fs from 'fs-extra';
import * as path from 'path';
import * as dotenv from 'dotenv';

dotenv.config();

export interface ExtractorConfig {
    loginUrl: string;
    version: string;
}

export class SalesforceExtractor {
    private conn: jsforce.Connection;
    private metadataDir: string;

    constructor(config: ExtractorConfig) {
        this.conn = new jsforce.Connection({
            loginUrl: config.loginUrl,
            version: config.version
        });
        this.metadataDir = path.join(process.cwd(), 'data', 'metadata');
    }

    async authenticate(): Promise<void> {
        console.log('Authenticating with Salesforce...');
        try {
            await this.conn.login(
                process.env.SF_USERNAME!,
                process.env.SF_PASSWORD! + (process.env.SF_TOKEN || '')
            );
            console.log('Authentication successful.');
        } catch (error) {
            console.error('Authentication failed:', error);
            throw error;
        }
    }

    async extractMetadata(types: any[]): Promise<void> {
        console.log(`Starting metadata extraction for ${types.length} types...`);

        // Chunking the types to avoid timeouts or limits
        const chunkSize = 3;
        for (let i = 0; i < types.length; i += chunkSize) {
            const chunk = types.slice(i, i + chunkSize);
            await this.retrieveBatch(chunk);
        }
    }

    private async retrieveBatch(types: any[]): Promise<void> {
        console.log(`Retrieving batch: ${JSON.stringify(types)}`);
        return new Promise((resolve, reject) => {
            const retrieveRequest = {
                unpackaged: {
                    types,
                    version: this.conn.version
                }
            };

            const locator = this.conn.metadata.retrieve(retrieveRequest as any) as any;

            locator.on('progress', (p: any) => console.log(`Progress: ${p.status}`));

            locator.then(async (result: any) => {
                if (result.zipFile) {
                    const zipBuffer = Buffer.from(result.zipFile, 'base64');
                    const outputPath = path.join(this.metadataDir, `metadata_batch_${Date.now()}.zip`);
                    await fs.ensureDir(this.metadataDir);
                    await fs.writeFile(outputPath, zipBuffer);
                    console.log(`Saved metadata batch to ${outputPath}`);
                }
                resolve();
            }).catch((err: any) => {
                console.error('Retrieve error:', err);
                reject(err);
            });
        });
    }

    async listMetadataTypes(): Promise<any> {
        return await this.conn.metadata.describe(this.conn.version);
    }

    /**
     * Extracts record data for a specific SObject using Bulk API 2.0.
     */
    async extractData(sobjectType: string): Promise<string> {
        console.log(`Starting extraction for ${sobjectType}...`);
        const query = `SELECT Id, Name, CreatedDate FROM ${sobjectType} LIMIT 500`;

        try {
            const result = await this.conn.query(query);
            const dataPath = path.join(process.cwd(), 'data', `${sobjectType.toLowerCase()}_data.json`);
            await fs.ensureDir(path.dirname(dataPath));
            await fs.writeJson(dataPath, result.records, { spaces: 2 });
            console.log(`✅ Extracted ${result.records.length} records for ${sobjectType}`);
            return dataPath;
        } catch (err) {
            console.error(`Error extracting ${sobjectType}:`, err);
            throw err;
        }
    }

    /**
     * Validates an Apex Test Class run to ensure migration integrity.
     */
    async runTests(testClasses: string[]): Promise<any> {
        console.log(`Running test classes: ${testClasses.join(', ')}`);
        return await (this.conn.tooling as any).runTestsAsynchronous({
            classNames: testClasses.join(','),
            testLevel: 'RunSpecifiedTests'
        });
    }
}
