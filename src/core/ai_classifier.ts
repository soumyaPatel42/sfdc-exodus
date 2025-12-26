import OpenAI from 'openai';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { logger } from '../utils/logger.js';
import * as dotenv from 'dotenv';

dotenv.config();

export interface SalesforceObjectSummary {
    name: string;
    label: string;
    description?: string;
    recordCount: number;
    isCustom: boolean;
}

export interface ClassificationResult {
    ghl_objects: string[];
    gcp_only_objects: string[];
    reasoning?: string;
}

export class AIClassifier {
    private openaiClient?: OpenAI;
    private geminiClient?: GoogleGenerativeAI;
    private provider: 'openai' | 'gemini' | 'mock';

    constructor() {
        // Determine which LLM provider to use
        if (process.env.OPENAI_API_KEY) {
            this.openaiClient = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
            this.provider = 'openai';
            logger.info('AI Classifier initialized with OpenAI');
        } else if (process.env.GEMINI_API_KEY) {
            this.geminiClient = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
            this.provider = 'gemini';
            logger.info('AI Classifier initialized with Google Gemini');
        } else {
            this.provider = 'mock';
            logger.warn('No LLM API key found. Using mock/simulated AI classifier.');
        }
    }

    /**
     * Classifies Salesforce objects into GHL (hot) vs GCP (cold) based on AI analysis.
     * 
     * @param objects - List of Salesforce object definitions
     * @returns Classification result with ghl_objects and gcp_only_objects
     */
    async classify(objects: SalesforceObjectSummary[]): Promise<ClassificationResult> {
        logger.info(`Classifying ${objects.length} Salesforce objects using AI...`);

        // Filter to only custom objects and standard objects that matter
        const relevantObjects = objects.filter(obj => 
            obj.isCustom || 
            ['Account', 'Contact', 'Lead', 'Opportunity', 'Case'].includes(obj.name)
        );

        if (relevantObjects.length === 0) {
            logger.warn('No relevant objects found for classification');
            return { ghl_objects: [], gcp_only_objects: [] };
        }

        try {
            let result: ClassificationResult;

            switch (this.provider) {
                case 'openai':
                    result = await this.classifyWithOpenAI(relevantObjects);
                    break;
                case 'gemini':
                    result = await this.classifyWithGemini(relevantObjects);
                    break;
                default:
                    result = await this.classifyWithMock(relevantObjects);
            }

            logger.info('AI Classification complete', {
                ghl_count: result.ghl_objects.length,
                gcp_count: result.gcp_only_objects.length,
                reasoning: result.reasoning
            });

            return result;
        } catch (err: any) {
            logger.error('AI classification failed, falling back to mock', { error: err.message });
            return await this.classifyWithMock(relevantObjects);
        }
    }

    /**
     * Classifies using OpenAI GPT-4.
     */
    private async classifyWithOpenAI(objects: SalesforceObjectSummary[]): Promise<ClassificationResult> {
        if (!this.openaiClient) {
            throw new Error('OpenAI client not initialized');
        }

        const systemPrompt = `You are a Solutions Architect analyzing a Salesforce org for migration to GoHighLevel (CRM) and Google Cloud Platform (GCP).

CRITICAL CONSTRAINTS:
- GoHighLevel has a strict limit of 10 Custom Objects
- Only objects critical for "Daily Sales & Marketing Operations" should go to GHL
- All other objects should be archived to GCP (Postgres)

ANALYSIS CRITERIA:
- Prioritize objects that sales/marketing teams interact with daily
- Consider object names, labels, and descriptions to infer business context
- Examples: If you see "Tooth__c" or "Appointment__c", it's likely a Dental practice
- Examples: If you see "Panel__c" or "Installation__c", it's likely a Solar company
- Examples: If you see "Policy__c" or "Claim__c", it's likely Insurance

OUTPUT FORMAT:
Return ONLY valid JSON in this exact structure:
{
  "ghl_objects": ["Object1__c", "Object2__c"],
  "gcp_only_objects": ["Object3__c", "Object4__c"],
  "reasoning": "Brief explanation of your classification"
}`;

        const objectsDescription = objects.map(obj => ({
            name: obj.name,
            label: obj.label,
            description: obj.description || 'No description',
            recordCount: obj.recordCount,
            isCustom: obj.isCustom
        }));

        const userPrompt = `Analyze these Salesforce objects and classify them:

${JSON.stringify(objectsDescription, null, 2)}

Remember: Maximum 10 objects for GHL. Select only the most critical for daily sales/marketing operations.`;

        const response = await this.openaiClient.chat.completions.create({
            model: process.env.OPENAI_MODEL || 'gpt-4-turbo-preview',
            messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: userPrompt }
            ],
            response_format: { type: 'json_object' },
            temperature: 0.3
        });

        const content = response.choices[0]?.message?.content;
        if (!content) {
            throw new Error('No response from OpenAI');
        }

        return this.parseClassificationResult(content);
    }

    /**
     * Classifies using Google Gemini.
     */
    private async classifyWithGemini(objects: SalesforceObjectSummary[]): Promise<ClassificationResult> {
        if (!this.geminiClient) {
            throw new Error('Gemini client not initialized');
        }

        const model = this.geminiClient.getGenerativeModel({ 
            model: process.env.GEMINI_MODEL || 'gemini-pro' 
        });

        const systemPrompt = `You are a Solutions Architect analyzing a Salesforce org for migration to GoHighLevel (CRM) and Google Cloud Platform (GCP).

CRITICAL CONSTRAINTS:
- GoHighLevel has a strict limit of 10 Custom Objects
- Only objects critical for "Daily Sales & Marketing Operations" should go to GHL
- All other objects should be archived to GCP (Postgres)

ANALYSIS CRITERIA:
- Prioritize objects that sales/marketing teams interact with daily
- Consider object names, labels, and descriptions to infer business context
- Examples: If you see "Tooth__c" or "Appointment__c", it's likely a Dental practice
- Examples: If you see "Panel__c" or "Installation__c", it's likely a Solar company
- Examples: If you see "Policy__c" or "Claim__c", it's likely Insurance

OUTPUT FORMAT:
Return ONLY valid JSON in this exact structure:
{
  "ghl_objects": ["Object1__c", "Object2__c"],
  "gcp_only_objects": ["Object3__c", "Object4__c"],
  "reasoning": "Brief explanation of your classification"
}`;

        const objectsDescription = objects.map(obj => ({
            name: obj.name,
            label: obj.label,
            description: obj.description || 'No description',
            recordCount: obj.recordCount,
            isCustom: obj.isCustom
        }));

        const userPrompt = `Analyze these Salesforce objects and classify them:

${JSON.stringify(objectsDescription, null, 2)}

Remember: Maximum 10 objects for GHL. Select only the most critical for daily sales/marketing operations.`;

        const result = await model.generateContent(`${systemPrompt}\n\n${userPrompt}`);
        const response = result.response;
        const content = response.text();

        return this.parseClassificationResult(content);
    }

    /**
     * Mock/simulated classifier for testing without API keys.
     * Uses heuristics based on object names and record counts.
     */
    private async classifyWithMock(objects: SalesforceObjectSummary[]): Promise<ClassificationResult> {
        logger.info('Using mock AI classifier (heuristic-based)');

        // Heuristic: Prioritize objects with high record counts and common sales/marketing patterns
        const salesMarketingKeywords = [
            'contact', 'lead', 'opportunity', 'account', 'case', 'quote', 'order',
            'campaign', 'event', 'task', 'appointment', 'booking', 'customer',
            'client', 'prospect', 'deal', 'proposal', 'contract', 'invoice'
        ];

        // Sort by relevance (custom objects with sales/marketing keywords + high record count)
        const scored = objects.map(obj => {
            const nameLower = obj.name.toLowerCase();
            const labelLower = obj.label.toLowerCase();
            
            let score = obj.recordCount;
            
            // Boost score for sales/marketing keywords
            if (salesMarketingKeywords.some(keyword => 
                nameLower.includes(keyword) || labelLower.includes(keyword)
            )) {
                score *= 2;
            }
            
            // Boost for custom objects (more likely to be business-critical)
            if (obj.isCustom) {
                score *= 1.5;
            }
            
            // Penalize system objects
            if (nameLower.includes('history') || nameLower.includes('log') || 
                nameLower.includes('share') || nameLower.includes('feed')) {
                score *= 0.1;
            }

            return { obj, score };
        });

        // Sort by score and take top 10
        scored.sort((a, b) => b.score - a.score);
        const top10 = scored.slice(0, 10).map(item => item.obj.name);
        const rest = scored.slice(10).map(item => item.obj.name);

        return {
            ghl_objects: top10,
            gcp_only_objects: rest,
            reasoning: 'Mock classifier: Selected top 10 objects by record count and sales/marketing relevance'
        };
    }

    /**
     * Parses LLM response into ClassificationResult.
     */
    private parseClassificationResult(content: string): ClassificationResult {
        try {
            // Extract JSON from response (handle markdown code blocks)
            let jsonStr = content.trim();
            
            // Remove markdown code blocks if present
            if (jsonStr.startsWith('```')) {
                jsonStr = jsonStr.replace(/```json\n?/g, '').replace(/```\n?/g, '');
            }

            const parsed = JSON.parse(jsonStr);
            
            // Validate structure
            if (!parsed.ghl_objects || !Array.isArray(parsed.ghl_objects)) {
                throw new Error('Invalid response: missing ghl_objects array');
            }
            if (!parsed.gcp_only_objects || !Array.isArray(parsed.gcp_only_objects)) {
                throw new Error('Invalid response: missing gcp_only_objects array');
            }

            // Enforce 10 object limit
            if (parsed.ghl_objects.length > 10) {
                logger.warn(`GHL objects exceeded limit of 10, truncating to first 10`);
                parsed.ghl_objects = parsed.ghl_objects.slice(0, 10);
            }

            return {
                ghl_objects: parsed.ghl_objects,
                gcp_only_objects: parsed.gcp_only_objects,
                reasoning: parsed.reasoning
            };
        } catch (err: any) {
            logger.error('Failed to parse AI classification response', { 
                error: err.message, 
                content: content.substring(0, 200) 
            });
            throw new Error(`Invalid AI response format: ${err.message}`);
        }
    }
}

