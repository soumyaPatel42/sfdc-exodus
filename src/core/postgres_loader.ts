import pkg from 'pg';
const { Client } = pkg;
import * as fs from 'fs-extra';
import path from 'path';

export class PostgresLoader {
    private client: any;

    constructor() {
        this.client = new Client({
            host: process.env.DB_HOST || 'localhost',
            port: parseInt(process.env.DB_PORT || '5432'),
            user: process.env.DB_USER,
            password: process.env.DB_PASSWORD,
            database: process.env.DB_NAME || 'sfdc_exodus',
            ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false
        });
    }

    async connect(): Promise<void> {
        await this.client.connect();
        console.log('✅ Connected to Postgres database.');
    }

    async disconnect(): Promise<void> {
        await this.client.end();
    }

    /**
     * Loads JSON data into a Postgres table.
     */
    async loadData(tableName: string, filePath: string): Promise<number> {
        const records = await fs.readJson(filePath);
        console.log(`Loading ${records.length} records into ${tableName}...`);

        let count = 0;
        for (const record of records) {
            const keys = Object.keys(record).filter(k => k !== 'attributes');
            const columns = keys.map(k => k.toLowerCase().replace('__c', '')).join(', ');
            const placeholders = keys.map((_, i) => `$${i + 1}`).join(', ');
            const values = keys.map(k => record[k]);

            const query = `
                INSERT INTO ${tableName} (${columns}, sf_id) 
                VALUES (${placeholders}, $${keys.length + 1}) 
                ON CONFLICT (sf_id) DO UPDATE 
                SET ${keys.map((k, i) => `${k.toLowerCase().replace('__c', '')} = $${i + 1}`).join(', ')}
            `;

            try {
                // We add sf_id mapping manually if not in record
                const finalValues = [...values, record.Id];
                await this.client.query(query, finalValues);
                count++;
            } catch (err) {
                console.error(`Failed to load record ${record.Id}:`, err);
            }
        }
        return count;
    }

    async executeSql(sql: string): Promise<void> {
        await this.client.query(sql);
    }
}
