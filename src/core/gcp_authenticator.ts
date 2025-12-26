import { authenticate } from '@google-cloud/local-auth';
import { google } from 'googleapis';
import * as path from 'path';
import * as fs from 'fs-extra';
import type { OAuth2Client } from 'google-auth-library';

export class GCPAuthenticator {
    private SCOPES = [
        'https://www.googleapis.com/auth/cloud-platform',
        'https://www.googleapis.com/auth/sqlservice.admin'
    ];
    private TOKEN_PATH = path.join(process.cwd(), 'gcp-token.json');
    private CREDENTIALS_PATH = path.join(process.cwd(), 'gcp-credentials.json');

    async authenticate(): Promise<any> {
        console.log('🚀 Initiating GCP OAuth Flow...');

        if (!await fs.pathExists(this.CREDENTIALS_PATH)) {
            throw new Error(`GCP credentials file missing at ${this.CREDENTIALS_PATH}. Please download your OAuth 2.0 Client IDs JSON from GCP Console.`);
        }

        const client = await authenticate({
            scopes: this.SCOPES,
            keyfilePath: this.CREDENTIALS_PATH,
        });

        if (client.credentials) {
            await fs.writeJson(this.TOKEN_PATH, client.credentials);
            console.log('✅ GCP Authentication successful. Token saved to gcp-token.json');
        }

        return client;
    }

    async getAuthenticatedClient(): Promise<any> {
        if (await fs.pathExists(this.TOKEN_PATH)) {
            const token = await fs.readJson(this.TOKEN_PATH);
            const credentials = await fs.readJson(this.CREDENTIALS_PATH);
            const { client_secret, client_id, redirect_uris } = credentials.installed || credentials.web;
            const oAuth2Client = new google.auth.OAuth2(client_id, client_secret, redirect_uris[0]);
            oAuth2Client.setCredentials(token);
            return oAuth2Client;
        }
        return this.authenticate();
    }
}
