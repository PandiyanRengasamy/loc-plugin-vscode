import * as vscode from 'vscode';

class Logger {
    private channel: vscode.OutputChannel | undefined;

    init(): void {
        if (!this.channel) {
            this.channel = vscode.window.createOutputChannel('GenAI LOC Tracker');
        }
    }

    private ts(): string {
        return new Date().toISOString();
    }

    private write(level: string, msg: string): void {
        if (!this.channel) {
            this.init();
        }
        this.channel!.appendLine(`${this.ts()} ${level} ${msg}`);
    }

    info(msg: string): void { this.write('INFO ', msg); }
    warn(msg: string): void { this.write('WARN ', msg); }
    error(msg: string): void { this.write('ERROR', msg); }
    debug(msg: string): void { this.write('DEBUG', msg); }

    show(): void {
        if (!this.channel) {
            this.init();
        }
        this.channel!.show(true);
    }

    dispose(): void {
        this.channel?.dispose();
        this.channel = undefined;
    }
}

export const log = new Logger();