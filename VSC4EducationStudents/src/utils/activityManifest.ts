import { ActivityManifest } from '../types/ActivityManifest';

/** Minimal checks shared by discovery and opening an already imported activity. */
export function isActivityManifest(value: unknown): value is ActivityManifest {
	if (!value || typeof value !== 'object' || Array.isArray(value)) {
		return false;
	}
	const manifest = value as Record<string, unknown>;
	if (typeof manifest.id !== 'string' || !manifest.id.trim()
		|| typeof manifest.title !== 'string' || !manifest.title.trim()
		|| !Array.isArray(manifest.tasks) || manifest.tasks.length === 0) {
		return false;
	}
	const ids = new Set<string>();
	return manifest.tasks.every((task: unknown) => {
		if (!task || typeof task !== 'object' || Array.isArray(task)) {
			return false;
		}
		const entry = task as Record<string, unknown>;
		if (typeof entry.id !== 'string' || !entry.id.trim()
			|| typeof entry.title !== 'string' || !entry.title.trim() || ids.has(entry.id)) {
			return false;
		}
		ids.add(entry.id);
		return true;
	});
}
