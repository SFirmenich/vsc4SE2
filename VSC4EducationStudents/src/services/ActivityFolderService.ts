import * as vscode from 'vscode';

import { LearningActivityService } from './LearningActivityService';
import { StudentPanel } from '../webview/StudentPanel';

interface PendingActivityOpen {
	requestedAt: number;
	autoOpenPanel: boolean;
}

/** Local UI handoff between extension hosts; never stored in the activity ZIP. */
export class ActivityFolderService {
	public constructor(
		private readonly storage: vscode.Memento,
		private readonly activityService: LearningActivityService
	) {}

	public async open(root: string): Promise<void> {
		const configuration = vscode.workspace.getConfiguration('learningActivity');
		const pending: PendingActivityOpen = {
			requestedAt: Date.now(),
			autoOpenPanel: configuration.get<boolean>('autoOpenPanelAfterLoad', true)
		};
		if (this.isCurrentFolder(root)) {
			await this.hideActivityMetadata();
			this.activityService.setRoot(root);
			await this.complete(pending);
			return;
		}

		const key = this.key(root);
		// Persist before openFolder: it terminates the current extension host.
		await this.storage.update(key, pending);
		try {
			await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(root), {
				forceReuseWindow: true
			});
		} catch (error) {
			await this.storage.update(key, undefined);
			throw error;
		}
	}

	public async resume(): Promise<void> {
		const root = this.activityService.getRoot();
		if (!root || !this.isCurrentFolder(root)) {
			return;
		}
		//agrega exclusiones de carpetas solicitadas
		await this.hideActivityMetadata();
		const key = this.key(root);
		const pending = this.storage.get<PendingActivityOpen>(key);
		if (!pending) {
			if (vscode.workspace.getConfiguration('learningActivity')
				.get<boolean>('autoOpenPanelAfterLoad', true)) {
				StudentPanel.show(this.activityService);
			}
			return;
		}
		// Consume once, including when registration is cancelled by the user.
		await this.storage.update(key, undefined);
		if (Date.now() - pending.requestedAt > 10 * 60 * 1000) {
			return;
		}
		await this.complete(pending);
	}

	private async hideActivityMetadata(): Promise<void> {
		const folder = vscode.workspace.workspaceFolders?.[0];
		if (!folder) {
			return;
		}
		const configuration = vscode.workspace.getConfiguration('files', folder.uri);
		const exclusions = configuration.get<Record<string, boolean | { when: string }>>('exclude', {});
		if (exclusions['**/.vsc4education'] === true && exclusions['**/.vscode'] === true) {
			return;
		}
		await configuration.update('exclude', {
			...exclusions,
			'**/.vsc4education': true,
			'**/.vscode': true
		}, vscode.ConfigurationTarget.WorkspaceFolder);
	}

	private isCurrentFolder(root: string): boolean {
		return !vscode.workspace.workspaceFile
			&& vscode.workspace.workspaceFolders?.length === 1
			&& vscode.Uri.file(vscode.workspace.workspaceFolders[0].uri.fsPath).toString() === vscode.Uri.file(root).toString();
	}

	private key(root: string): string {
		return `learningActivity.pendingFolderOpen:${vscode.Uri.file(root).toString()}`;
	}

	private async complete(pending: PendingActivityOpen): Promise<void> {
		if (pending.autoOpenPanel) {
			StudentPanel.show(this.activityService);
		}
		if (!await this.activityService.getActiveProfile()) {
			await vscode.commands.executeCommand('learningActivity.registerStudent');
		}
	}
}
