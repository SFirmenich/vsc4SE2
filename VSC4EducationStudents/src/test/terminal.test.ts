import * as assert from 'assert';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';

import { ShellExecutionLike, TerminalCommandTracker } from '../services/TerminalCommandTracker';
import {
	COMMAND_LINE_MAX_CHARS,
	OUTPUT_TAIL_MAX_LINES,
	OutputTailBuffer,
	REDACTED,
	cleanTerminalOutput,
	sanitizeCommandLine
} from '../utils/terminalCapture';

const root = '/home/ana/curso/poo';
const home = '/home/ana';
const context = { workspaceRoot: root, homeDirectory: home };

interface RecordedEvent {
	event: string;
	data: Record<string, unknown>;
}

function fakeExecution(
	commandLine: string,
	output: string[] = [],
	cwd: string | undefined = root,
	confidence = 2
): ShellExecutionLike {
	return {
		commandLine: { value: commandLine, confidence },
		cwd: cwd ? { scheme: 'file', fsPath: cwd } : undefined,
		read: () => (async function* () {
			for (const chunk of output) {
				yield chunk;
			}
		})()
	};
}

function createTracker(events: RecordedEvent[], enabled = true) {
	let clock = 1_000;
	const tracker = new TerminalCommandTracker({
		append: async (event, data) => {
			events.push({ event, data });
		},
		getRoot: () => root,
		isEnabled: () => enabled,
		homeDirectory: home,
		now: () => clock,
		listen: false,
		outputFlushTimeoutMs: 200
	});
	return { tracker, advance: (ms: number) => { clock += ms; } };
}

suite('Terminal command evidence', () => {
	test('command lines have shortened paths, masked secrets and a bounded length', () => {
		assert.strictEqual(sanitizeCommandLine(`python3 ${root}/src/main.py`, context).value, 'python3 ./src/main.py');
		assert.strictEqual(sanitizeCommandLine(`cat ${home}/notas.txt`, context).value, 'cat ~/notas.txt');
		assert.strictEqual(sanitizeCommandLine(`ls ${root}2/src`, context).value, 'ls ~/curso/poo2/src');

		const cases: Array<[string, string, string]> = [
			['OPENAI_API_KEY=sk-abcdefghijklmnop1234 python3 app.py', 'OPENAI_API_KEY=', 'sk-abcdefghijklmnop1234'],
			['DB_PASSWORD="hunter2 hunter2" npm start', 'DB_PASSWORD=', 'hunter2'],
			['mysql --password hunter2 notas', '--password ', 'hunter2'],
			['git clone https://ana:s3cr3t@github.com/ana/repo.git', 'https://ana:', 's3cr3t'],
			['curl -H "Authorization: Bearer abc.def.ghi" https://api.example.com', 'Authorization: Bearer ', 'abc.def.ghi'],
			['curl https://api.example.com/data?q=1&api_key=XYZ123 -o out.json', 'api_key=', 'XYZ123'],
			[`git push https://ghp_${'a'.repeat(36)}@github.com/ana/repo.git`, '@github.com', `ghp_${'a'.repeat(36)}`]
		];
		for (const [input, kept, secret] of cases) {
			const sanitized = sanitizeCommandLine(input, context).value;
			assert.ok(sanitized.includes(kept), `${sanitized} keeps ${kept}`);
			assert.ok(sanitized.includes(REDACTED), `${sanitized} is masked`);
			assert.ok(!sanitized.includes(secret), `${sanitized} hides ${secret}`);
		}

		assert.strictEqual(sanitizeCommandLine('python3 -m pytest -k token_parser', context).value, 'python3 -m pytest -k token_parser');
		const long = sanitizeCommandLine(`echo ${'x'.repeat(700)}`, context);
		assert.strictEqual(long.truncated, true);
		assert.strictEqual(long.value.length, COMMAND_LINE_MAX_CHARS + 1);
	});

	test('terminal output loses escape sequences and keeps the last carriage-return rewrite', () => {
		const raw = '\x1b]633;C\x07\x1b[31mError\x1b[0m: boom\r\nprogress 10%\rprogress 100%\n\x1b]0;title\x07done\r\n';
		assert.strictEqual(cleanTerminalOutput(raw), 'Error: boom\nprogress 100%\ndone\n');
	});

	test('the output tail keeps the last lines and reports truncation', () => {
		const buffer = new OutputTailBuffer();
		assert.strictEqual(buffer.tail(context), undefined);
		for (let line = 1; line <= 30; line++) {
			buffer.push(`line ${line}\n`);
		}
		const tail = buffer.tail(context);
		assert.ok(tail);
		assert.strictEqual(tail.lines, OUTPUT_TAIL_MAX_LINES);
		assert.strictEqual(tail.text.split('\n')[0], 'line 11');
		assert.strictEqual(tail.truncated, true);
	});

	test('records start and finish, with an output tail only when the command fails', async () => {
		const events: RecordedEvent[] = [];
		const { tracker, advance } = createTracker(events);
		const terminal = { name: 'zsh' };

		const ok = fakeExecution(`python3 ${root}/src/main.py`, ['Rex tiene 10 de energía\n']);
		tracker.recordStart(terminal, ok);
		advance(1_500);
		await tracker.recordEnd(ok, 0);

		const failing = fakeExecution(`python3 ${root}/src/main.py`, [
			'Traceback (most recent call last):\r\n',
			`  File "${root}/src/main.py", line 3, in <module>\r\n`,
			'    print(OPENAI_API_KEY=sk-abcdefghijklmnop1234)\r\n',
			'\x1b[31mZeroDivisionError: division by zero\x1b[0m\r\n'
		], `${root}/src`);
		tracker.recordStart(terminal, failing);
		advance(300);
		await tracker.recordEnd(failing, 1);

		assert.deepStrictEqual(events.map(event => event.event), [
			'terminal_command_started',
			'terminal_command_finished',
			'terminal_command_started',
			'terminal_command_finished'
		]);
		const [started, finished, failedStart, failed] = events.map(event => event.data);
		assert.strictEqual(started.commandLine, 'python3 ./src/main.py');
		assert.strictEqual(started.commandLineConfidence, 'high');
		assert.strictEqual(started.cwd, '.');
		assert.strictEqual(started.terminal, 'zsh');
		assert.strictEqual(finished.executionId, started.executionId);
		assert.strictEqual(finished.exitCode, 0);
		assert.strictEqual(finished.durationMs, 1_500);
		assert.strictEqual(finished.outputTail, undefined);

		assert.strictEqual(failedStart.cwd, 'src');
		assert.strictEqual(failed.exitCode, 1);
		assert.strictEqual(failed.durationMs, 300);
		const tail = String(failed.outputTail);
		assert.ok(tail.includes('File "./src/main.py", line 3'), tail);
		assert.ok(tail.endsWith('ZeroDivisionError: division by zero'), tail);
		assert.ok(!tail.includes('sk-abcdefghijklmnop1234'), tail);
		assert.ok(!tail.includes(home), tail);
		assert.strictEqual(failed.outputTailLines, 4);
		assert.strictEqual(failed.outputTailTruncated, false);
	});

	test('respects the setting, ignores empty commands and reports unknown outcomes', async () => {
		const disabledEvents: RecordedEvent[] = [];
		const { tracker: disabled } = createTracker(disabledEvents, false);
		const terminal = { name: 'bash' };
		await disabled.recordShellIntegration(terminal);
		const ignored = fakeExecution('npm run build');
		disabled.recordStart(terminal, ignored);
		await disabled.recordEnd(ignored, 2);
		assert.deepStrictEqual(disabledEvents, []);

		const events: RecordedEvent[] = [];
		const { tracker } = createTracker(events);
		await tracker.recordShellIntegration(terminal);
		await tracker.recordShellIntegration(terminal);
		const empty = fakeExecution('   ');
		tracker.recordStart(terminal, empty);
		await tracker.recordEnd(empty, undefined);
		const outside = fakeExecution('node server.js', ['listening\n', '^C\n'], '/tmp', 1);
		tracker.recordStart(terminal, outside);
		await tracker.recordEnd(outside, undefined);

		assert.deepStrictEqual(events.map(event => event.event), [
			'terminal_shell_integration_activated',
			'terminal_command_started',
			'terminal_command_finished'
		]);
		assert.strictEqual(events[1].data.cwdOutsideWorkspace, true);
		assert.strictEqual(events[1].data.cwd, undefined);
		assert.strictEqual(events[1].data.commandLineConfidence, 'medium');
		assert.strictEqual(events[2].data.exitCode, null);
		assert.strictEqual(events[2].data.outputTail, 'listening\n^C');
	});

	test('records a real failing command through VS Code shell integration', async function () {
		this.timeout(60_000);
		if (process.platform === 'win32') {
			this.skip();
		}
		const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'vsc4e-terminal-'));
		const events: RecordedEvent[] = [];
		const tracker = new TerminalCommandTracker({
			append: async (event, data) => {
				events.push({ event, data });
			},
			getRoot: () => workspace,
			isEnabled: () => true
		});
		const terminal = vscode.window.createTerminal({ name: 'vsc4e-terminal-test', cwd: workspace });
		try {
			const shellIntegration = await waitForShellIntegration(terminal, 20_000);
			if (!shellIntegration) {
				// Shell integration depends on the local shell; without it nothing can be recorded.
				this.skip();
				return;
			}
			shellIntegration.executeCommand(`bash -c 'echo first line; echo "fatal: bad input" >&2; exit 3'`);
			const finished = await waitForEvent(events, 'terminal_command_finished', 20_000);
			assert.strictEqual(finished.data.exitCode, 3);
			assert.match(String(finished.data.outputTail), /fatal: bad input/);
			assert.match(String(finished.data.commandLine), /exit 3/);
			assert.ok(events.some(event => event.event === 'terminal_command_started'));
		} finally {
			terminal.dispose();
			tracker.dispose();
			await fs.rm(workspace, { recursive: true, force: true });
		}
	});
});

function waitForShellIntegration(
	terminal: vscode.Terminal,
	timeoutMs: number
): Promise<vscode.TerminalShellIntegration | undefined> {
	if (terminal.shellIntegration) {
		return Promise.resolve(terminal.shellIntegration);
	}
	return new Promise(resolve => {
		const timer = setTimeout(() => {
			listener.dispose();
			resolve(undefined);
		}, timeoutMs);
		const listener = vscode.window.onDidChangeTerminalShellIntegration(event => {
			if (event.terminal === terminal) {
				clearTimeout(timer);
				listener.dispose();
				resolve(event.shellIntegration);
			}
		});
	});
}

async function waitForEvent(events: RecordedEvent[], name: string, timeoutMs: number): Promise<RecordedEvent> {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		const found = events.find(event => event.event === name);
		if (found) {
			return found;
		}
		await new Promise(resolve => setTimeout(resolve, 100));
	}
	throw new Error(`Timed out waiting for ${name}`);
}
