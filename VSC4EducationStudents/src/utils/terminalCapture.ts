/**
 * Turns terminal command lines and command output into evidence that is safer
 * to store: absolute workspace and home paths are shortened, common secret
 * formats are masked and sizes are bounded.
 *
 * Masking is best-effort and cannot recognise every secret, so the results are
 * still sensitive evidence. They are only stored inside encrypted events.
 */

export const COMMAND_LINE_MAX_CHARS = 500;
export const OUTPUT_TAIL_MAX_LINES = 20;
export const OUTPUT_TAIL_MAX_CHARS = 2000;
export const REDACTED = '[REDACTED]';

const COMMAND_LINE_INPUT_MAX_CHARS = 8000;
const OUTPUT_BUFFER_MAX_CHARS = 16000;

export interface ScrubContext {
	workspaceRoot?: string;
	homeDirectory?: string;
	caseInsensitivePaths?: boolean;
}

export interface SanitizedText {
	value: string;
	truncated: boolean;
}

export interface OutputTail {
	text: string;
	lines: number;
	truncated: boolean;
}

// Names that suggest a secret. The patterns below only match names containing one of
// these words, so a harmless `name=value` never swallows a secret that follows it.
const SECRET_WORD = '(?:password|passwd|passphrase|secret|token|api[_-]?key|apikey|access[_-]?key|private[_-]?key|credential)';

const KNOWN_SECRET_FORMATS: RegExp[] = [
	/-----BEGIN [A-Z ]{0,40}PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]{0,40}PRIVATE KEY-----|$)/g,
	/\bgh[pousr]_[A-Za-z0-9]{20,255}\b/g,
	/\bgithub_pat_[A-Za-z0-9_]{20,255}\b/g,
	/\bglpat-[A-Za-z0-9_-]{20,255}/g,
	/\bsk-[A-Za-z0-9_-]{16,255}/g,
	/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
	/\bxox[abprs]-[A-Za-z0-9-]{10,255}/g,
	/\bAIza[0-9A-Za-z_-]{35}/g,
	/\bnpm_[A-Za-z0-9]{36}\b/g,
	/\bhf_[A-Za-z0-9]{30,255}\b/g,
	/\beyJ[A-Za-z0-9_-]{8,4096}\.[A-Za-z0-9_-]{8,4096}\.[A-Za-z0-9_-]{8,4096}/g
];

const AUTHORIZATION_HEADER = /\b(authorization\s*:\s*)((?:bearer|basic|token|bot)\s+)?([^\s"']+)/gi;
const URL_PASSWORD = /\b([a-z][a-z0-9+.-]{1,20}:\/\/)([^\s:@/]{1,256}):([^\s@/]{1,256})@/gi;
const URL_TOKEN = /\b([a-z][a-z0-9+.-]{1,20}:\/\/)([^\s:@/]{20,256})@/gi;
const NAMED_VALUE = new RegExp(
	`\\b([A-Za-z0-9_.-]{0,32}${SECRET_WORD}[A-Za-z0-9_.-]{0,32})(\\s*[=:]\\s*)("[^"\\n]*"|'[^'\\n]*'|[^\\s"'&;|,]+)`,
	'gi'
);
const FLAG_VALUE = new RegExp(
	`(^|\\s)(--?[A-Za-z0-9_-]{0,32}${SECRET_WORD}[A-Za-z0-9_-]{0,32})(\\s+)("[^"\\n]*"|'[^'\\n]*'|[^\\s"'&;|]+)`,
	'gi'
);

const OSC_SEQUENCE = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?/g;
const CSI_SEQUENCE = /\x1b\[[0-?]*[ -/]*[@-~]/g;
const OTHER_ESCAPE_SEQUENCE = /\x1b[ -/]*[0-~]/g;
const CONTROL_CHARACTERS = /[\x00-\x08\x0b-\x1f\x7f]/g;

export function redactSecrets(text: string): string {
	let result = text;
	for (const pattern of KNOWN_SECRET_FORMATS) {
		result = result.replace(pattern, REDACTED);
	}
	return result
		.replace(AUTHORIZATION_HEADER, (_match, prefix: string, scheme: string | undefined) =>
			`${prefix}${scheme ?? ''}${REDACTED}`)
		.replace(URL_PASSWORD, (_match, scheme: string, user: string) => `${scheme}${user}:${REDACTED}@`)
		.replace(URL_TOKEN, (_match, scheme: string) => `${scheme}${REDACTED}@`)
		.replace(NAMED_VALUE, (_match, name: string, separator: string) => `${name}${separator}${REDACTED}`)
		.replace(FLAG_VALUE, (_match, lead: string, flag: string, space: string) => `${lead}${flag}${space}${REDACTED}`);
}

export function scrubText(text: string, context: ScrubContext = {}): string {
	const caseInsensitive = !!context.caseInsensitivePaths;
	let result = replacePathPrefix(text, context.workspaceRoot, '.', caseInsensitive);
	result = replacePathPrefix(result, context.homeDirectory, '~', caseInsensitive);
	return redactSecrets(result);
}

export function sanitizeCommandLine(value: string, context: ScrubContext = {}): SanitizedText {
	const capped = value.length > COMMAND_LINE_INPUT_MAX_CHARS
		? value.slice(0, COMMAND_LINE_INPUT_MAX_CHARS)
		: value;
	const scrubbed = scrubText(capped.trim(), context);
	if (scrubbed.length > COMMAND_LINE_MAX_CHARS || capped.length < value.length) {
		return { value: `${scrubbed.slice(0, COMMAND_LINE_MAX_CHARS)}…`, truncated: true };
	}
	return { value: scrubbed, truncated: false };
}

/**
 * Removes terminal escape sequences and keeps, for each line, the text left
 * after the last carriage-return rewrite (for example, a progress bar).
 */
export function cleanTerminalOutput(raw: string): string {
	return raw
		.replace(OSC_SEQUENCE, '')
		.replace(CSI_SEQUENCE, '')
		.replace(OTHER_ESCAPE_SEQUENCE, '')
		.replace(/\r\n/g, '\n')
		.split('\n')
		.map(line => {
			const rewrites = line.split('\r').filter(segment => segment.length > 0);
			return (rewrites[rewrites.length - 1] ?? '').replace(CONTROL_CHARACTERS, '').trimEnd();
		})
		.join('\n');
}

/**
 * Keeps a bounded copy of the most recent terminal output of one command.
 */
export class OutputTailBuffer {
	private raw = '';
	private dropped = false;

	public push(chunk: string): void {
		if (!chunk) {
			return;
		}
		this.raw += chunk;
		if (this.raw.length > OUTPUT_BUFFER_MAX_CHARS) {
			this.raw = this.raw.slice(this.raw.length - OUTPUT_BUFFER_MAX_CHARS);
			this.dropped = true;
		}
	}

	public tail(context: ScrubContext = {}): OutputTail | undefined {
		let lines = cleanTerminalOutput(this.raw).split('\n');
		let truncated = this.dropped;
		if (this.dropped) {
			// The oldest kept line may have been cut in the middle.
			lines = lines.slice(1);
		}
		while (lines.length > 0 && lines[lines.length - 1].trim() === '') {
			lines.pop();
		}
		while (lines.length > 0 && lines[0].trim() === '') {
			lines.shift();
		}
		if (lines.length === 0) {
			return undefined;
		}
		if (lines.length > OUTPUT_TAIL_MAX_LINES) {
			lines = lines.slice(lines.length - OUTPUT_TAIL_MAX_LINES);
			truncated = true;
		}
		let text = scrubText(lines.join('\n'), context);
		if (text.length > OUTPUT_TAIL_MAX_CHARS) {
			text = text.slice(text.length - OUTPUT_TAIL_MAX_CHARS);
			const firstBreak = text.indexOf('\n');
			if (firstBreak >= 0 && firstBreak < text.length - 1) {
				text = text.slice(firstBreak + 1);
			}
			truncated = true;
		}
		return { text, lines: text.split('\n').length, truncated };
	}
}

function replacePathPrefix(
	text: string,
	prefix: string | undefined,
	replacement: string,
	caseInsensitive: boolean
): string {
	const normalized = prefix?.length && prefix.length > 1 ? prefix.replace(/[\\/]+$/, '') : '';
	if (normalized.length < 2) {
		return text;
	}
	let result = text;
	for (const variant of new Set([normalized, normalized.replace(/\\/g, '/')])) {
		const pattern = new RegExp(`${escapeRegExp(variant)}(?=$|[^A-Za-z0-9_.-])`, caseInsensitive ? 'gi' : 'g');
		result = result.replace(pattern, () => replacement);
	}
	return result;
}

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
