import * as fs from 'fs-extra';
import * as path from 'path';
import * as xml2js from 'xml2js';

export interface SalesforceField {
    fullName: string;
    type: string;
    label?: string;
    length?: string;
    precision?: string;
    scale?: string;
    required?: string;
    referenceTo?: string;
}

export interface SalesforceObject {
    fullName: string;
    fields: SalesforceField[];
}

export class SchemaConverter {
    private parser: xml2js.Parser;

    constructor() {
        this.parser = new xml2js.Parser({ explicitArray: false });
    }

    async parseObjectXml(filePath: string): Promise<SalesforceObject> {
        const xmlContent = await fs.readFile(filePath, 'utf-8');
        const result = await this.parser.parseStringPromise(xmlContent);

        const fields = Array.isArray(result.CustomObject.fields)
            ? result.CustomObject.fields
            : [result.CustomObject.fields];

        return {
            fullName: result.CustomObject.fullName || path.basename(filePath, '.object'),
            fields: fields.filter((f: any) => f !== undefined)
        };
    }

    generatePostgresSql(sfObject: SalesforceObject): string {
        const tableName = sfObject.fullName.toLowerCase().replace('__c', '');
        let sql = `CREATE TABLE IF NOT EXISTS ${tableName} (\n`;
        sql += `    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),\n`;
        sql += `    sf_id VARCHAR(18) UNIQUE NOT NULL,\n`;

        sfObject.fields.forEach(field => {
            const columnName = field.fullName.toLowerCase().replace('__c', '');
            const pgType = this.mapSfToPgType(field);
            const nullable = field.required === 'true' ? 'NOT NULL' : '';

            sql += `    ${columnName} ${pgType} ${nullable},\n`;
        });

        // Add standard fields
        sql += `    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,\n`;
        sql += `    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP\n`;
        sql += `);\n`;

        return sql;
    }

    private mapSfToPgType(field: SalesforceField): string {
        switch (field.type.toLowerCase()) {
            case 'text':
            case 'textarea':
            case 'longtextarea':
            case 'url':
            case 'phone':
            case 'email':
            case 'picklist':
            case 'multiselectpicklist':
                return 'TEXT';
            case 'number':
            case 'currency':
            case 'percent':
                const precision = field.precision || '18';
                const scale = field.scale || '0';
                return `NUMERIC(${precision}, ${scale})`;
            case 'boolean':
            case 'checkbox':
                return 'BOOLEAN';
            case 'date':
                return 'DATE';
            case 'datetime':
                return 'TIMESTAMP WITH TIME ZONE';
            case 'lookup':
            case 'masterdetail':
                return 'VARCHAR(18)';
            default:
                return 'TEXT';
        }
    }

    /**
     * Transpiles Salesforce Validation Rules into TypeScript functions.
     */
    async transpileValidationRules(filePath: string): Promise<string[]> {
        const xmlContent = await fs.readFile(filePath, 'utf-8');
        const result = await this.parser.parseStringPromise(xmlContent);
        const rules = Array.isArray(result.CustomObject.validationRules)
            ? result.CustomObject.validationRules
            : (result.CustomObject.validationRules ? [result.CustomObject.validationRules] : []);

        return rules.map((rule: any) => {
            const tsLogic = this.mapSfFormulaToTs(rule.errorConditionFormula);
            return `
/**
 * Validation Rule: ${rule.fullName}
 * Description: ${rule.description || 'No description'}
 * Error Message: ${rule.errorMessage}
 */
export function validate_${rule.fullName.replace(/[^a-zA-Z0-9]/g, '_')}(record: any): boolean {
    if (${tsLogic}) {
        throw new Error("${rule.errorMessage}");
    }
    return true;
}
`;
        });
    }

    /**
     * Maps Salesforce Formulas to basic TypeScript/JS logic (Best Effort).
     */
    private mapSfFormulaToTs(formula: string): string {
        return formula
            .replace(/AND\(/gi, '(')
            .replace(/OR\(/gi, '(')
            .replace(/NOT\(/gi, '!')
            .replace(/ISBLANK\((.*?)\)/gi, '!$1')
            .replace(/ISPICKVAL\((.*?), (.*?)\)/gi, '$1 === $2')
            .replace(/<>/g, '!==')
            .replace(/=/g, '===');
    }

    /**
     * Generates Postgres RLS (Row Level Security) stubs from Profiles/Permissions.
     */
    generateSecurityPolicies(permissions: any[]): string {
        let sql = `-- Automated security policies based on SFDC Permissions\n`;
        permissions.forEach(p => {
            sql += `ALTER TABLE ${p.object.toLowerCase()} ENABLE ROW LEVEL SECURITY;\n`;
            sql += `CREATE POLICY ${p.name}_access ON ${p.object.toLowerCase()} FOR SELECT 
                    USING (sf_owner_id = current_setting('app.current_user_id'));\n`;
        });
        return sql;
    }
}
