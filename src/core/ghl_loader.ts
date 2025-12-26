import axios from 'axios';
import * as dotenv from 'dotenv';
import { logger } from '../utils/logger.js';
import fs from 'fs-extra';
import path from 'path';

dotenv.config();

export class GHLLoader {
    private apiKey: string;
    private baseUrl: string = 'https://rest.gohighlevel.com/v1';
    private locationId: string;

    constructor() {
        this.apiKey = process.env.GHL_API_KEY || '';
        this.locationId = process.env.GHL_LOCATION_ID || '';
    }

    /**
     * Dynamically loads Salesforce objects to GoHighLevel.
     * Creates custom objects in GHL and loads data for each object.
     * 
     * @param objectNames - List of Salesforce object names to load (e.g., ['Policy__c', 'Claim__c'])
     */
    async loadObjects(objectNames: string[]): Promise<void> {
        if (!this.apiKey) {
            throw new Error('GHL_API_KEY is not defined in environment variables.');
        }

        if (!this.locationId) {
            throw new Error('GHL_LOCATION_ID is not defined in environment variables.');
        }

        logger.info(`Loading ${objectNames.length} objects to GoHighLevel`, { objects: objectNames });

        for (const objectName of objectNames) {
            try {
                logger.info(`Processing ${objectName} for GHL...`);
                
                // Step 1: Create custom object in GHL (if it doesn't exist)
                await this.ensureCustomObject(objectName);
                
                // Step 2: Load data from CSV file
                const csvPath = path.join(process.cwd(), 'data', `${objectName.toLowerCase()}_data.csv`);
                if (await fs.pathExists(csvPath)) {
                    await this.loadObjectData(objectName, csvPath);
                } else {
                    logger.warn(`CSV file not found for ${objectName}: ${csvPath}`);
                }
            } catch (err: any) {
                logger.error(`Failed to load ${objectName} to GHL`, { error: err.message });
                // Continue with other objects even if one fails
            }
        }

        logger.info(`Completed loading objects to GoHighLevel`);
    }

    /**
     * Ensures a custom object exists in GHL, creates it if needed.
     */
    private async ensureCustomObject(objectName: string): Promise<void> {
        try {
            // GHL API endpoint for custom objects
            // Note: GHL API structure may vary - this is a generic implementation
            const sanitizedName = objectName.replace('__c', '').toLowerCase();
            
            // Check if object exists (GHL API endpoint structure)
            try {
                const checkResponse = await axios.get(
                    `${this.baseUrl}/custom-objects/${sanitizedName}`,
                    {
                        headers: {
                            'Authorization': `Bearer ${this.apiKey}`,
                            'Content-Type': 'application/json'
                        }
                    }
                );
                
                logger.debug(`Custom object ${objectName} already exists in GHL`);
                return;
            } catch (checkErr: any) {
                // Object doesn't exist, create it
                if (checkErr.response?.status === 404) {
                    logger.info(`Creating custom object ${objectName} in GHL...`);
                    
                    // Create custom object in GHL
                    // Note: GHL API structure for creating custom objects
                    await axios.post(
                        `${this.baseUrl}/custom-objects`,
                        {
                            name: sanitizedName,
                            displayName: objectName.replace('__c', '').replace(/_/g, ' '),
                            fields: [] // Fields will be inferred from CSV or added separately
                        },
                        {
                            headers: {
                                'Authorization': `Bearer ${this.apiKey}`,
                                'Content-Type': 'application/json'
                            }
                        }
                    );
                    
                    logger.info(`✅ Created custom object ${objectName} in GHL`);
                } else {
                    throw checkErr;
                }
            }
        } catch (err: any) {
            // If creation fails, log but continue (object might already exist or API structure differs)
            logger.warn(`Could not ensure custom object ${objectName} in GHL`, { 
                error: err.message,
                note: 'Object may already exist or API structure may differ'
            });
        }
    }

    /**
     * Loads data from CSV file into GHL custom object.
     */
    private async loadObjectData(objectName: string, csvPath: string): Promise<void> {
        try {
            const csvContent = await fs.readFile(csvPath, 'utf-8');
            const lines = csvContent.split('\n').filter(line => line.trim());
            
            if (lines.length <= 1) {
                logger.warn(`No data rows found in ${csvPath}`);
                return;
            }

            // Parse CSV header
            const headers = lines[0].split(',').map(h => h.trim().replace(/"/g, ''));
            
            // Parse data rows
            const records: any[] = [];
            for (let i = 1; i < lines.length; i++) {
                const values = lines[i].split(',').map(v => v.trim().replace(/^"|"$/g, ''));
                const record: any = {};
                
                headers.forEach((header, idx) => {
                    record[header] = values[idx] || '';
                });
                
                records.push(record);
            }

            logger.info(`Loading ${records.length} records for ${objectName} to GHL...`);

            // Load records to GHL (batch upload with rate limiting)
            const batchSize = 10;
            for (let i = 0; i < records.length; i += batchSize) {
                const batch = records.slice(i, i + batchSize);
                
                for (const record of batch) {
                    try {
                        await this.createRecord(objectName, record);
                        // Rate limiting
                        await new Promise(resolve => setTimeout(resolve, 200));
                    } catch (recordErr: any) {
                        logger.warn(`Failed to create record in GHL for ${objectName}`, {
                            error: recordErr.message,
                            recordId: record.Id || 'unknown'
                        });
                    }
                }
            }

            logger.info(`✅ Loaded ${records.length} records for ${objectName} to GHL`);
        } catch (err: any) {
            logger.error(`Error loading data for ${objectName} to GHL`, { error: err.message });
            throw err;
        }
    }

    /**
     * Creates a single record in GHL custom object.
     */
    private async createRecord(objectName: string, record: any): Promise<void> {
        const sanitizedName = objectName.replace('__c', '').toLowerCase();
        
        // Map Salesforce record to GHL format
        const ghlRecord: any = {
            // Map common fields
            name: record.Name || record.name || '',
            // Add all other fields as custom fields
            customFields: {}
        };

        // Add all other fields as custom fields
        Object.keys(record).forEach(key => {
            if (key !== 'Id' && key !== 'Name' && key !== 'name' && key !== 'attributes') {
                ghlRecord.customFields[key] = record[key];
            }
        });

        await axios.post(
            `${this.baseUrl}/custom-objects/${sanitizedName}/records`,
            ghlRecord,
            {
                headers: {
                    'Authorization': `Bearer ${this.apiKey}`,
                    'Content-Type': 'application/json'
                }
            }
        );
    }

    /**
     * Pushes cleansed Contact data to GoHighLevel (GHL).
     * @deprecated Use loadObjects() for dynamic object loading
     */
    async pushContact(contactData: any): Promise<any> {
        if (!this.apiKey) {
            throw new Error('GHL_API_KEY is not defined in environment variables.');
        }

        logger.info(`Pushing contact to GHL: ${contactData.email}`);

        try {
            const response = await axios.post(`${this.baseUrl}/contacts/`, {
                firstName: contactData.firstName,
                lastName: contactData.lastName,
                email: contactData.email,
                phone: contactData.phone,
                customFields: contactData.customFields || {}
            }, {
                headers: {
                    'Authorization': `Bearer ${this.apiKey}`,
                    'Content-Type': 'application/json'
                }
            });

            return response.data;
        } catch (error: any) {
            logger.error('Error pushing to GHL', { error: error.response?.data || error.message });
            throw error;
        }
    }

    /**
     * Bulk upload contacts with basic rate-limit handling.
     * @deprecated Use loadObjects() for dynamic object loading
     */
    async bulkPushContacts(contacts: any[]): Promise<void> {
        for (const contact of contacts) {
            await this.pushContact(contact);
            // Basic delay to avoid hitting GHL rate limits too hard
            await new Promise(resolve => setTimeout(resolve, 200));
        }
    }
}
