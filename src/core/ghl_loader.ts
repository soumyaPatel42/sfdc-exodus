import axios from 'axios';
import * as dotenv from 'dotenv';

dotenv.config();

export class GHLLoader {
    private apiKey: string;
    private baseUrl: string = 'https://rest.gohighlevel.com/v1';

    constructor() {
        this.apiKey = process.env.GHL_API_KEY || '';
    }

    /**
     * Pushes cleansed Contact data to GoHighLevel (GHL).
     */
    async pushContact(contactData: any): Promise<any> {
        if (!this.apiKey) {
            throw new Error('GHL_API_KEY is not defined in environment variables.');
        }

        console.log(`Pushing contact to GHL: ${contactData.email}`);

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
            console.error('Error pushing to GHL:', error.response?.data || error.message);
            throw error;
        }
    }

    /**
     * Bulk upload contacts with basic rate-limit handling.
     */
    async bulkPushContacts(contacts: any[]): Promise<void> {
        for (const contact of contacts) {
            await this.pushContact(contact);
            // Basic delay to avoid hitting GHL rate limits too hard
            await new Promise(resolve => setTimeout(resolve, 200));
        }
    }
}
