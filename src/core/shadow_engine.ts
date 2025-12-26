import * as fs from 'fs-extra';
import * as path from 'path';

export interface ShadowLog {
    timestamp: string;
    operation: string; // e.g., 'ContactUpsert', 'OutboundWebhook'
    type: 'PERSISTENCE' | 'INTEGRATION';
    sfdcResult: any;
    newStackResult: any;
    match: boolean;
    confidence: number; // 0 to 100
    diff?: any;
}

export class ShadowEngine {
    private logPath: string;

    constructor() {
        this.logPath = path.join(process.cwd(), 'data', 'shadow_logs.json');
    }

    async logComparison(log: Omit<ShadowLog, 'timestamp' | 'match' | 'confidence'>): Promise<ShadowLog> {
        const timestamp = new Date().toISOString();
        const { match, confidence, diff } = this.compare(log.sfdcResult, log.newStackResult);

        const fullLog: ShadowLog = {
            ...log,
            timestamp,
            match,
            confidence,
            diff
        };

        const logs = await this.getLogs();
        logs.push(fullLog);
        await fs.ensureDir(path.dirname(this.logPath));
        await fs.writeJson(this.logPath, logs, { spaces: 2 });

        return fullLog;
    }

    async getLogs(): Promise<ShadowLog[]> {
        if (await fs.pathExists(this.logPath)) {
            return await fs.readJson(this.logPath);
        }
        return [];
    }

    async getConfidenceScore(): Promise<number> {
        const logs = await this.getLogs();
        if (logs.length === 0) return 100;
        const totalConfidence = logs.reduce((acc, log) => acc + log.confidence, 0);
        return Math.round(totalConfidence / logs.length);
    }

    private compare(a: any, b: any): { match: boolean; confidence: number; diff?: any } {
        // Simple deep comparison for this demo
        const strA = JSON.stringify(a);
        const strB = JSON.stringify(b);

        if (strA === strB) {
            return { match: true, confidence: 100 };
        }

        // Logic to find diffs (simplified)
        const diff: any = {};
        let matches = 0;
        let total = 0;

        const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
        keys.forEach(key => {
            total++;
            if (JSON.stringify(a?.[key]) === JSON.stringify(b?.[key])) {
                matches++;
            } else {
                diff[key] = { sfdc: a?.[key], newStack: b?.[key] };
            }
        });

        const confidence = total > 0 ? Math.round((matches / total) * 100) : 0;
        return { match: false, confidence, diff };
    }
}
