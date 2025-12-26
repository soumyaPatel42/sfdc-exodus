import { Command } from 'commander';
import { ExodusOrchestrator } from './orchestrator.js';
import chalk from 'chalk';
import * as dotenv from 'dotenv';

dotenv.config();

const program = new Command();

program
    .name('sfdc-exodus')
    .description('Elite SFDC to Modern Stack Migration Engine')
    .version('1.0.0');

program
    .command('ignite')
    .description('Start the full migration sequence (Auth, Extract, Transpile, Load, Test)')
    .action(async () => {
        const orchestrator = new ExodusOrchestrator();
        try {
            await orchestrator.startFullSequence();
        } catch (error) {
            process.exit(1);
        }
    });

program
    .command('status')
    .description('Check connectivity and status of the project')
    .action(() => {
        console.log(chalk.bold.blue('\n--- Exodus Project Status ---'));
        console.log(`SF_USERNAME: ${process.env.SF_USERNAME ? chalk.green('SET') : chalk.red('MISSING')}`);
        console.log(`GCP_PROJECT_ID: ${process.env.GCP_PROJECT_ID ? chalk.green('SET') : chalk.red('MISSING')}`);
        console.log(`GHL_API_KEY: ${process.env.GHL_API_KEY ? chalk.green('SET') : chalk.red('MISSING')}`);
    });

program
    .command('dashboard')
    .description('Launch the Exodus Shadow Testing Dashboard')
    .action(async () => {
        console.log(chalk.bold.cyan('\n🚀 Launching Exodus Shadow Dashboard...'));
        const { spawn } = await import('child_process');
        const path = await import('path');
        
        spawn('npm', ['run', 'dev'], { 
            cwd: path.join(process.cwd(), 'dashboard'),
            stdio: 'inherit',
            shell: true 
        });
        
        console.log(chalk.green('✔ Dashboard server starting at http://localhost:5173'));
    });

console.log(chalk.bold.magenta('\n   ▄████████  ▄█   ▄█▄  ▄██████▄  ████████▄  ███    █▄    ▄████████ '));
console.log(chalk.bold.magenta('  ███    ███ ███ ▄███▀ ███    ███ ███    ███ ███    ███  ███    ███ '));
console.log(chalk.bold.magenta('  ███    █▀  ███▐██▀   ███    ███ ███    ███ ███    ███  ███    █▀  '));
console.log(chalk.bold.magenta(' ▄███▄▄▄     █████▀    ███    ███ ███    ███ ███    ███  ▀████████▄▄ '));
console.log(chalk.bold.magenta('▀▀███▀▀▀     ███  ██▄  ███    ███ ███    ███ ███    ███  ▄▄    ███ '));
console.log(chalk.bold.magenta('  ███    █▄  ███  ▐██▄ ███    ███ ███    ███ ███    ███  ███    ███ '));
console.log(chalk.bold.magenta('  ███    ███ ███   ▀███▀███    ███ ███    ███ ███    ███  ███    ███ '));
console.log(chalk.bold.magenta('  ██████████  ▀▀     ▀▀  ▀██████▀  ████████▀  ▀████████▀  ████████▀  '));
console.log(chalk.dim('\n               The Elite Salesforce Liberation Engine\n'));

program.parse();
