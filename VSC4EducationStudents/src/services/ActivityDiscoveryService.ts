import * as fs from 'fs/promises';
import * as path from 'path';

import { isActivityManifest } from '../utils/activityManifest';

export const ACTIVITY_HOME = '/home/coder/project';

export interface DiscoveredActivity {
	root: string;
	title: string;
	relativePath: string;
}

export interface ActivityDiscoveryResult {
	activities: DiscoveredActivity[];
	skipped: number;
}

const excludedDirectories = new Set(['.git', '.vsc4education', '.vscode', 'node_modules', '.venv', 'venv']);

export function isActivityHome(folder: string): boolean {
	return path.normalize(folder) === path.normalize(ACTIVITY_HOME);
}

export class ActivityDiscoveryService {
	public constructor(private readonly home: string = ACTIVITY_HOME) {}

	public async discover(isCancelled: () => boolean = () => false): Promise<ActivityDiscoveryResult> {
		const result: ActivityDiscoveryResult = { activities: [], skipped: 0 };
		const home = path.resolve(this.home);
		const homeInfo = await fs.lstat(home);
		if (!homeInfo.isDirectory() || homeInfo.isSymbolicLink()) {
			throw new Error('The activities directory must be a directory, not a symbolic link.');
		}
		const pending = [home];
		while (pending.length && !isCancelled()) {
			const directory = pending.pop()!;
			let entries;
			try {
				entries = await fs.readdir(directory, { withFileTypes: true });
			} catch (error) {
				if (directory === home) {
					throw error;
				}
				result.skipped++;
				continue;
			}
			if (isCancelled()) {
				break;
			}
			if (entries.some(entry => entry.name === '.vsc4education' && entry.isDirectory())) {
				const manifestFile = path.join(directory, '.vsc4education', 'activity-manifest.json');
				try {
					const info = await fs.lstat(manifestFile);
					if (!info.isFile() || info.isSymbolicLink()) {
						result.skipped++;
					} else {
						const manifest: unknown = JSON.parse(await fs.readFile(manifestFile, 'utf8'));
						if (isActivityManifest(manifest)) {
							result.activities.push({ root: directory, title: manifest.title,
								relativePath: path.relative(home, directory).split(path.sep).join('/') || '.' });
						} else {
							result.skipped++;
						}
					}
				} catch (error) {
					if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
						result.skipped++;
					}
				}
			}
			for (const entry of entries) {
				if (entry.isDirectory() && !entry.isSymbolicLink() && !excludedDirectories.has(entry.name)) {
					pending.push(path.join(directory, entry.name));
				}
			}
		}
		result.activities.sort((a, b) => a.title.localeCompare(b.title) || a.relativePath.localeCompare(b.relativePath));
		return result;
	}
}
