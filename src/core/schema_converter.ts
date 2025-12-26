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
                return 'VARCHAR(18)'; // Will store the SF ID of the related record
            default:
                return 'TEXT';
        }
    }
}
