import fs from 'fs-extra';
import path from 'path';
import { logger } from './logger.js';

export interface JobState {
    objects: {
        [objectName: string]: {
            status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'FAILED';
            startedAt?: string;
            completedAt?: string;
            recordCount?: number;
            csvPath?: string;
            error?: string;
        };
    };
    lastUpdated: string;
}

export class CheckpointManager {
    private statePath: string;

    constructor() {
        this.statePath = path.join(process.cwd(), 'data', 'job_state.json');
    }

    /**
     * Loads the current job state from disk.
     */
    async loadState(): Promise<JobState> {
        try {
            if (await fs.pathExists(this.statePath)) {
                const state = await fs.readJson(this.statePath);
                logger.info(`Loaded checkpoint state from ${this.statePath}`, { 
                    completedObjects: Object.keys(state.objects || {}).filter(
                        k => state.objects[k].status === 'COMPLETED'
                    ).length 
                });
                return state;
            }
        } catch (err: any) {
            logger.warn(`Failed to load checkpoint state`, { error: err.message });
        }

        // Return empty state
        return {
            objects: {},
            lastUpdated: new Date().toISOString()
        };
    }

    /**
     * Saves the current job state to disk.
     */
    async saveState(state: JobState): Promise<void> {
        try {
            state.lastUpdated = new Date().toISOString();
            await fs.ensureDir(path.dirname(this.statePath));
            await fs.writeJson(this.statePath, state, { spaces: 2 });
            logger.debug(`Saved checkpoint state to ${this.statePath}`);
        } catch (err: any) {
            logger.error(`Failed to save checkpoint state`, { error: err.message });
            throw err;
        }
    }

    /**
     * Marks an object as started.
     */
    async markStarted(objectName: string): Promise<void> {
        const state = await this.loadState();
        state.objects[objectName] = {
            status: 'IN_PROGRESS',
            startedAt: new Date().toISOString()
        };
        await this.saveState(state);
        logger.info(`Marked ${objectName} as IN_PROGRESS`);
    }

    /**
     * Marks an object as completed.
     */
    async markCompleted(objectName: string, recordCount: number, csvPath: string): Promise<void> {
        const state = await this.loadState();
        state.objects[objectName] = {
            status: 'COMPLETED',
            startedAt: state.objects[objectName]?.startedAt || new Date().toISOString(),
            completedAt: new Date().toISOString(),
            recordCount,
            csvPath
        };
        await this.saveState(state);
        logger.info(`Marked ${objectName} as COMPLETED`, { recordCount, csvPath });
    }

    /**
     * Marks an object as failed.
     */
    async markFailed(objectName: string, error: string): Promise<void> {
        const state = await this.loadState();
        state.objects[objectName] = {
            status: 'FAILED',
            startedAt: state.objects[objectName]?.startedAt || new Date().toISOString(),
            completedAt: new Date().toISOString(),
            error
        };
        await this.saveState(state);
        logger.error(`Marked ${objectName} as FAILED`, { error });
    }

    /**
     * Checks if an object is already completed.
     */
    async isCompleted(objectName: string): Promise<boolean> {
        const state = await this.loadState();
        return state.objects[objectName]?.status === 'COMPLETED';
    }

    /**
     * Gets all completed objects.
     */
    async getCompletedObjects(): Promise<string[]> {
        const state = await this.loadState();
        return Object.keys(state.objects).filter(
            name => state.objects[name].status === 'COMPLETED'
        );
    }

    /**
     * Gets all pending or failed objects (for retry).
     */
    async getPendingObjects(): Promise<string[]> {
        const state = await this.loadState();
        return Object.keys(state.objects).filter(
            name => state.objects[name].status === 'PENDING' || 
                    state.objects[name].status === 'FAILED'
        );
    }

    /**
     * Resets the checkpoint state (use with caution).
     */
    async reset(): Promise<void> {
        if (await fs.pathExists(this.statePath)) {
            await fs.remove(this.statePath);
            logger.warn(`Reset checkpoint state at ${this.statePath}`);
        }
    }
}

