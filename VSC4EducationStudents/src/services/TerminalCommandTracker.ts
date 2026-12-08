import * as os from 'os';
import * as path from 'path';
import { randomUUID } from 'crypto';
import * as vscode from 'vscode';

import { relativeWorkspacePath } from '../utils/paths';
import { OutputTailBuffer, ScrubContext, sanitizeCommandLine } from '../utils/terminalCapture';

/** The parts of `vscode.Terminal` the tracker uses. */
export interface TerminalLike {
	readonly name: string;
}

/** The parts of `vscode.TerminalShellExecution` the tracker uses. */
export interface ShellExecutionLike {
	readonly commandLine: { readonly value: string; readonly confidence: number };
	readonly cwd: { readonly scheme: string; readonly fsPath: string } | undefined;
	read(): AsyncIterable<string>;
}

export interface TerminalCommandTrackerOptions {
	append(event: string, data: Record<string, unknown>): Promise<void>;
	getRoot(): string | undefined;
	isEnabled(): boolean;
	homeDirectory?: string;
	now?: () => number;
	/** When false, the tracker does not subscribe to VS Code events (used by tests). */
	listen?: boolean;
	/** Maximum wait for the remaining output of a failed command. */
	outputFlushTimeoutMs?: number;
}

interface TrackedExecution {
	id: string;
	terminal: TerminalLike;
	root: string;
	startedAt: number;
	output: OutputTailBuffer;
	reading: Promise<void>;
}

const CONFIDENCE_NAMES = ['low', 'medium', 'high'];

/**
 * Records the commands run in integrated terminals through the VS Code shell
 * integration API. It never stores the output of successful commands; for a
 * command that fails or ends without an exit code, it stores the last lines of
 * its output after shortening paths and masking common secrets.
 */
export class TerminalCommandTracker implements vscode.Disposable {
	private readonly disposables: vscode.Disposable[] = [];
	private readonly executions = new Map<ShellExecutionLike, TrackedExecution>();
	private readonly terminalsWithShellIntegration = new WeakSet<TerminalLike>();
	private readonly now: () => number;
	private readonly homeDirectory: string;

	public constructor(private readonly options: TerminalCommandTrackerOptions) {
		this.now = options.now ?? Date.now;
		this.homeDirectory = options.homeDirectory ?? os.homedir();
		if (options.listen !== false) {
			this.disposables.push(
				vscode.window.onDidChangeTerminalShellIntegration(event => {
					void this.recordShellIntegration(event.terminal);
				}),
				vscode.window.onDidStartTerminalShellExecution(event => {
					this.recordStart(event.terminal, event.execution);
				}),
				vscode.window.onDidEndTerminalShellExecution(event => {
					void this.recordEnd(event.execution, event.exitCode);
				}),
				vscode.window.onDidCloseTerminal(terminal => this.forgetTerminal(terminal))
			);
		}
	}

	public dispose(): void {
		for (const disposable of this.disposables) {
			disposable.dispose();
		}
		this.disposables.length = 0;
		this.executions.clear();
	}

	/** Records, once per terminal, that shell integration is active, so its absence is visible. */
	public async recordShellIntegration(terminal: TerminalLike): Promise<void> {
		if (this.terminalsWithShellIntegration.has(terminal) || !this.options.getRoot() || !this.options.isEnabled()) {
			return;
		}
		this.terminalsWithShellIntegration.add(terminal);
		await this.append('terminal_shell_integration_activated', { terminal: terminal.name });
	}

	public recordStart(terminal: TerminalLike, execution: ShellExecutionLike): void {
		const root = this.options.getRoot();
		if (!root || !this.options.isEnabled() || !execution.commandLine.value.trim()) {
			return;
		}
		// `read()` only yields data written after its first call, so it must start now.
		const output = new OutputTailBuffer();
		const stream = execution.read();
		const reading = (async () => {
			try {
				for await (const chunk of stream) {
					output.push(chunk);
				}
			} catch {
				// The output tail is optional evidence.
			}
		})();
		const tracked: TrackedExecution = {
			id: randomUUID(),
			terminal,
			root,
			startedAt: this.now(),
			output,
			reading
		};
		this.executions.set(execution, tracked);
		void this.append('terminal_command_started', {
			executionId: tracked.id,
			terminal: terminal.name,
			...this.describeCommandLine(execution, root),
			...this.describeWorkingDirectory(execution.cwd, root)
		});
	}

	public async recordEnd(execution: ShellExecutionLike, exitCode: number | undefined): Promise<void> {
		const tracked = this.executions.get(execution);
		if (!tracked) {
			return;
		}
		this.executions.delete(execution);
		const durationMs = Math.max(0, this.now() - tracked.startedAt);
		let tail: Record<string, unknown> = {};
		if (exitCode !== 0) {
			await this.waitForOutput(tracked.reading);
			const output = tracked.output.tail(this.scrubContext(tracked.root));
			if (output) {
				tail = {
					outputTail: output.text,
					outputTailLines: output.lines,
					outputTailTruncated: output.truncated
				};
			}
		}
		await this.append('terminal_command_finished', {
			executionId: tracked.id,
			terminal: tracked.terminal.name,
			...this.describeCommandLine(execution, tracked.root),
			exitCode: exitCode ?? null,
			durationMs,
			...tail
		});
	}

	private forgetTerminal(terminal: TerminalLike): void {
		for (const [execution, tracked] of this.executions) {
			if (tracked.terminal === terminal) {
				this.executions.delete(execution);
			}
		}
	}

	private describeCommandLine(execution: ShellExecutionLike, root: string): Record<string, unknown> {
		const commandLine = sanitizeCommandLine(execution.commandLine.value, this.scrubContext(root));
		return {
			commandLine: commandLine.value,
			commandLineConfidence: CONFIDENCE_NAMES[execution.commandLine.confidence] ?? 'unknown',
			...(commandLine.truncated ? { commandLineTruncated: true } : {})
		};
	}

	private describeWorkingDirectory(
		cwd: ShellExecutionLike['cwd'],
		root: string
	): Record<string, unknown> {
		if (!cwd || cwd.scheme !== 'file') {
			return {};
		}
		const relative = relativeWorkspacePath(root, cwd.fsPath);
		if (relative === '..' || relative.startsWith('../') || path.isAbsolute(relative)) {
			return { cwdOutsideWorkspace: true };
		}
		return { cwd: relative || '.' };
	}

	private scrubContext(root: string): ScrubContext {
		return {
			workspaceRoot: root,
			homeDirectory: this.homeDirectory,
			caseInsensitivePaths: process.platform === 'win32'
		};
	}

	private async waitForOutput(reading: Promise<void>): Promise<void> {
		let timer: NodeJS.Timeout | undefined;
		const timeout = new Promise<void>(resolve => {
			timer = setTimeout(resolve, this.options.outputFlushTimeoutMs ?? 1000);
		});
		try {
			await Promise.race([reading, timeout]);
		} finally {
			if (timer) {
				clearTimeout(timer);
			}
		}
	}

	private append(event: string, data: Record<string, unknown>): Promise<void> {
		return this.options.append(event, data).catch(() => undefined);
	}
}
