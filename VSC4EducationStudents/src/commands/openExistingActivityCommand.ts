import * as vscode from 'vscode';

import { t } from '../i18n';
import { ActivityFolderService } from '../services/ActivityFolderService';
import { pathExists, readJson } from '../utils/fs';
import { isActivityManifest } from '../utils/activityManifest';
import { manifestPath } from '../utils/paths';
import { runCommand } from './commandUtils';

export const OPEN_EXISTING_ACTIVITY_COMMAND = 'learningActivity.openExistingActivity';

export function registerOpenExistingActivityCommand(
	folderService: ActivityFolderService
): vscode.Disposable {
	return vscode.commands.registerCommand(OPEN_EXISTING_ACTIVITY_COMMAND, () => runCommand(async () => {
		const selected = await vscode.window.showOpenDialog({
			canSelectFiles: false,
			canSelectFolders: true,
			canSelectMany: false,
			openLabel: t('Open existing activity'),
			title: t('Select an existing activity folder')
		});
		if (!selected?.[0]) {
			return;
		}
		await openExistingActivity(selected[0].fsPath, folderService);
	}));
}

export async function openExistingActivity(root: string, folderService: ActivityFolderService): Promise<void> {
	const manifestFile = manifestPath(root);
	if (!await pathExists(manifestFile)) {
		throw new Error(t('The selected folder does not contain an imported activity. Select the folder containing .vsc4education.'));
	}
	let manifest: unknown;
	try {
		manifest = await readJson<unknown>(manifestFile);
	} catch {
		throw new Error(t('The activity manifest cannot be read or contains invalid JSON.'));
	}
	if (!isActivityManifest(manifest)) {
		throw new Error(t('The activity manifest is invalid: id, title and tasks are required.'));
	}
	await folderService.open(root);
}
