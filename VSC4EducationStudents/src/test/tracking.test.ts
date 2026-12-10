import * as assert from 'assert';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { KeyObject, createDecipheriv, generateKeyPairSync, privateDecrypt } from 'crypto';

import { LearningActivityService } from '../services/LearningActivityService';
import { StudentProfileService } from '../services/StudentProfileService';
import { TerminalTrackingSetting, TrackingSettingsService } from '../services/TrackingSettingsService';
import { writeJson } from '../utils/fs';
import {
	activityConfigurationPath,
	contributionPath,
	learningPath,
	manifestPath
} from '../utils/paths';

interface RecordedEvent {
	event: string;
	data: Record<string, unknown>;
}

class MemoryMemento implements vscode.Memento {
	private readonly values = new Map<string, unknown>();

	public keys(): readonly string[] {
		return [...this.values.keys()];
	}

	public get<T>(key: string): T | undefined;
	public get<T>(key: string, defaultValue: T): T;
	public get<T>(key: string, defaultValue?: T): T | undefined {
		return (this.values.has(key) ? this.values.get(key) : defaultValue) as T | undefined;
	}

	public update(key: string, value: unknown): Thenable<void> {
		if (value === undefined) {
			this.values.delete(key);
		} else {
			this.values.set(key, value);
		}
		return Promise.resolve();
	}
}

suite('Tracking settings', () => {
	test('text changes have no setting, while terminal tracking keeps its two settings', async () => {
		const packageJson = JSON.parse(
			await fs.readFile(path.resolve(__dirname, '..', '..', 'package.json'), 'utf8')
		) as { contributes: { configuration: { properties: Record<string, unknown> } } };
		const settings = Object.keys(packageJson.contributes.configuration.properties);

		assert.ok(!settings.includes('learningActivity.trackTextChanges'));
		assert.ok(settings.includes('learningActivity.trackTerminalOpen'));
		assert.ok(settings.includes('learningActivity.trackTerminalCommands'));
	});

	test('turning terminal tracking off or on is recorded once per change', async () => {
		const values: Record<TerminalTrackingSetting, boolean> = {
			trackTerminalOpen: true,
			trackTerminalCommands: true
		};
		const events: RecordedEvent[] = [];
		const service = new TrackingSettingsService({
			append: async (event, data) => {
				events.push({ event, data });
			},
			read: setting => values[setting],
			listen: false
		});

		await service.recordChanges(() => true);
		values.trackTerminalCommands = false;
		await service.recordChanges(setting => setting === 'trackTerminalOpen');
		await service.recordChanges(setting => setting === 'trackTerminalCommands');
		await service.recordChanges(() => true);
		values.trackTerminalOpen = false;
		values.trackTerminalCommands = true;
		await service.recordChanges(() => true);
		service.dispose();

		assert.deepStrictEqual(events, [
			{ event: 'tracking_setting_changed', data: { setting: 'trackTerminalCommands', enabled: false } },
			{ event: 'tracking_setting_changed', data: { setting: 'trackTerminalOpen', enabled: false } },
			{ event: 'tracking_setting_changed', data: { setting: 'trackTerminalCommands', enabled: true } }
		]);
	});

	test('a failed append does not stop the other settings from being recorded', async () => {
		const values: Record<TerminalTrackingSetting, boolean> = {
			trackTerminalOpen: true,
			trackTerminalCommands: true
		};
		const attempts: string[] = [];
		const service = new TrackingSettingsService({
			append: async (_event, data) => {
				attempts.push(String(data.setting));
				if (data.setting === 'trackTerminalOpen') {
					throw new Error('no active student');
				}
			},
			read: setting => values[setting],
			listen: false
		});

		values.trackTerminalOpen = false;
		values.trackTerminalCommands = false;
		await service.recordChanges(() => true);
		service.dispose();

		assert.deepStrictEqual(attempts, ['trackTerminalOpen', 'trackTerminalCommands']);
	});

	test('registration and session start events record the terminal tracking settings', async () => {
		const root = await fs.mkdtemp(path.join(os.tmpdir(), 'learning-tracking-'));
		try {
			const privateKey = await writeEvidenceKeys(root);
			await writeJson(manifestPath(root), {
				id: 'test-activity',
				title: 'Test Activity',
				tasks: [{ id: 'task-1', title: 'Task 1' }]
			});
			await writeJson(activityConfigurationPath(root), {
				loadedAt: new Date().toISOString(),
				gitEnabled: false
			});
			await fs.mkdir(learningPath(root, 'agent'), { recursive: true });
			await fs.writeFile(learningPath(root, 'agent', 'instructions.md'), 'Guide, do not solve.', 'utf8');

			const localState = new MemoryMemento();
			let settings = { trackTerminalOpen: true, trackTerminalCommands: false };
			const service = new LearningActivityService(
				new StudentProfileService(localState),
				() => ({ ...settings })
			);
			service.setRoot(root);
			const profile = await service.registerStudent({
				studentId: 'ana-001',
				firstName: 'Ana',
				lastName: 'García'
			});

			settings = { trackTerminalOpen: false, trackTerminalCommands: true };
			const reopened = new LearningActivityService(
				new StudentProfileService(localState),
				() => ({ ...settings })
			);
			assert.strictEqual(await reopened.useRootIfActivity(root), true);

			const events = await readEvents(root, profile.contributionId, privateKey);
			const registered = events.find(event => event.event === 'student_registered');
			const started = events.find(event => event.event === 'student_session_started');
			assert.deepStrictEqual(registered?.data.trackingSettings, {
				trackTerminalOpen: true,
				trackTerminalCommands: false
			});
			assert.deepStrictEqual(started?.data, {
				reason: 'workspace_opened',
				trackingSettings: { trackTerminalOpen: false, trackTerminalCommands: true }
			});
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});
});

async function writeEvidenceKeys(root: string): Promise<KeyObject> {
	const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
	await fs.mkdir(learningPath(root, 'signatures'), { recursive: true });
	await writeJson(learningPath(root, 'signatures', 'evidence-public-key.jwk'), {
		...publicKey.export({ format: 'jwk' }),
		kid: 'test-key',
		use: 'enc',
		alg: 'RSA-OAEP-256'
	});
	return privateKey;
}

/** Decrypts the student's events.jsonl as the Teacher extension does. */
async function readEvents(
	root: string,
	contributionId: string,
	privateKey: KeyObject
): Promise<RecordedEvent[]> {
	const content = await fs.readFile(contributionPath(root, contributionId, 'events.jsonl'), 'utf8');
	return content.split(/\r?\n/).filter(Boolean).map(line => {
		const payload = (JSON.parse(line) as {
			data: { iv: string; encryptedKey: string; ciphertext: string; tag: string };
		}).data;
		const contentKey = privateDecrypt(
			{ key: privateKey, oaepHash: 'sha256' },
			Buffer.from(payload.encryptedKey, 'base64')
		);
		const decipher = createDecipheriv('aes-256-gcm', contentKey, Buffer.from(payload.iv, 'base64'));
		decipher.setAuthTag(Buffer.from(payload.tag, 'base64'));
		const plaintext = Buffer.concat([
			decipher.update(Buffer.from(payload.ciphertext, 'base64')),
			decipher.final()
		]);
		return JSON.parse(plaintext.toString('utf8')) as RecordedEvent;
	});
}
