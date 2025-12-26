import * as fs from 'fs-extra';
import * as xml2js from 'xml2js';

export class FlowTranspiler {
    private parser: xml2js.Parser;

    constructor() {
        this.parser = new xml2js.Parser({ explicitArray: false });
    }

    /**
     * Converts Salesforce Flow XML to Windmill OpenFlow YAML format.
     */
    async transpileFlow(filePath: string): Promise<string> {
        const xmlContent = await fs.readFile(filePath, 'utf-8');
        const result = await this.parser.parseStringPromise(xmlContent);
        const flow = result.Flow;

        if (!flow) return "# Invalid Flow XML";

        let windmillFlow = `summary: ${flow.label || 'Exodus Transpiled Flow'}\n`;
        windmillFlow += `description: Auto-migrated from Salesforce Flow: ${flow.fullName || 'Unknown'}\n`;
        windmillFlow += `value:\n  modules:\n`;

        // Map Flow Elements (Simple mapping for Decision and Action)
        const decisions = Array.isArray(flow.decisions) ? flow.decisions : (flow.decisions ? [flow.decisions] : []);
        const actions = Array.isArray(flow.actionCalls) ? flow.actionCalls : (flow.actionCalls ? [flow.actionCalls] : []);

        let order = 0;

        decisions.forEach((dec: any) => {
            windmillFlow += `    - id: decision_${dec.name}\n`;
            windmillFlow += `      summary: ${dec.label}\n`;
            windmillFlow += `      type: script\n`;
            windmillFlow += `      value:\n        path: f/exodus/decision_proxy\n`;
            windmillFlow += `        args:\n          logic: "${dec.rules?.label || 'default'}"\n`;
        });

        actions.forEach((action: any) => {
            windmillFlow += `    - id: action_${action.name}\n`;
            windmillFlow += `      summary: ${action.label}\n`;
            windmillFlow += `      type: script\n`;
            windmillFlow += `      value:\n        path: f/exodus/action_wrapper\n`;
            windmillFlow += `        args:\n          action_type: "${action.actionName}"\n`;
        });

        return windmillFlow;
    }
}
