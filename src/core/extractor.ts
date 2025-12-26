import * as jsforce from 'jsforce';
import * as fs from 'fs-extra';
import * as path from 'path';
import * as dotenv from 'dotenv';
import express from 'express';
import open from 'open';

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
        if (this.oauth2) {
            return this.loginWithBrowser();
        }

        console.log('Authenticating with username/password...');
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
                console.log(`\n🚀 Opening browser for Salesforce login...`);
                console.log(`🔗 URL: ${authUrl}\n`);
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
                    console.log('✅ Browser-based OAuth successful.');
                    console.log(`   Instance URL: ${this.conn.instanceUrl}`);

                    server.close();
                    resolve();
                } catch (err) {
                    res.status(500).send('<h1>Authentication Failed</h1>');
                    reject(err);
                }
            });
        });
    }

    async extractMetadata(types: any[]): Promise<void> {
        console.log(`Starting metadata extraction for ${types.length} types...`);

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

    async runTests(testClasses: string[]): Promise<any> {
        console.log(`Running test classes: ${testClasses.join(', ')}`);
        return await (this.conn.tooling as any).runTestsAsynchronous({
            classNames: testClasses.join(','),
            testLevel: 'RunSpecifiedTests'
        });
    }
}
