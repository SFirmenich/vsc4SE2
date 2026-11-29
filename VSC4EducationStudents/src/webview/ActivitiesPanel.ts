import { randomBytes } from 'crypto';
import * as vscode from 'vscode';

import { openExistingActivity } from '../commands/openExistingActivityCommand';
import { runCommand } from '../commands/commandUtils';
import { t } from '../i18n';
import { ACTIVITY_HOME, ActivityDiscoveryResult, ActivityDiscoveryService, DiscoveredActivity } from '../services/ActivityDiscoveryService';
import { ActivityFolderService } from '../services/ActivityFolderService';

function escapeHtml(value: string): string {
	return value.replace(/[&<>"']/g, character => ({
		'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
	}[character]!));
}

export function getActivitiesHtml(nonce: string, result?: ActivityDiscoveryResult, error?: string): string {
	const label = (message: string, ...args: Array<string | number>) => escapeHtml(t(message, ...args));
	const rows = result?.activities.map((activity, index) => `<li><button class="activity" data-command="open" data-index="${index}"><strong>${escapeHtml(activity.title)}</strong><span>${escapeHtml(activity.relativePath)}</span><span class="open">${label('Open activity')} &#8594;</span></button></li>`).join('') ?? '';
	const status = error ? `<p role="alert">${label('Could not search for activities. Check the directory and try again.')}</p><p class="muted">${escapeHtml(error)}</p>`
		: !result ? `<p role="status">${label('Searching for activities...')}</p>`
			: result.activities.length ? `<p role="status">${label('{0} activities found.', result.activities.length)}</p><ul>${rows}</ul>`
				: `<div class="empty"><h2>${label('No activities found')}</h2><p>${label('Load an activity from ZIP or URL to get started.')}</p></div>`;
	return `<!DOCTYPE html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';"><title>${label('Available activities')}</title>
<style nonce="${nonce}">
body{font-family:var(--vscode-font-family);font-size:var(--vscode-font-size);color:var(--vscode-foreground);background:var(--vscode-editor-background);padding:24px;box-sizing:border-box}main{max-width:900px;margin:auto}h1{font-size:24px;font-weight:500;margin:0 0 8px}h2{font-size:18px;font-weight:500}.muted{color:var(--vscode-descriptionForeground);overflow-wrap:anywhere}.toolbar{display:flex;gap:8px;flex-wrap:wrap;margin:20px 0}button{font:inherit;cursor:pointer;border:1px solid transparent;border-radius:3px;padding:8px 12px;background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground)}button:hover{background:var(--vscode-button-secondaryHoverBackground)}button:focus-visible{outline:2px solid var(--vscode-focusBorder);outline-offset:2px}button:disabled{opacity:.55;cursor:default}.primary{background:var(--vscode-button-background);color:var(--vscode-button-foreground)}.primary:hover{background:var(--vscode-button-hoverBackground)}ul{list-style:none;padding:0;margin:16px 0}li{border-bottom:1px solid var(--vscode-widget-border,var(--vscode-panel-border))}.activity{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:5px 16px;width:100%;text-align:left;background:transparent;color:var(--vscode-foreground);padding:16px 8px}.activity:hover{background:var(--vscode-list-hoverBackground)}.activity strong{font-size:16px;font-weight:500;overflow-wrap:anywhere}.activity>span:not(.open){grid-column:1;color:var(--vscode-descriptionForeground);overflow-wrap:anywhere}.activity .open{grid-column:2;grid-row:1/3;align-self:center;color:var(--vscode-textLink-foreground)}.empty{padding:24px 0}.warning{color:var(--vscode-descriptionForeground)}@media(max-width:480px){body{padding:16px}.activity{grid-template-columns:minmax(0,1fr)}.activity .open{grid-column:1;grid-row:auto}}
</style></head><body><main><h1>${label('Available activities')}</h1><p class="muted">${escapeHtml(ACTIVITY_HOME)}</p><div class="toolbar"><button data-command="refresh" ${!result && !error ? 'disabled' : ''}>${label('Refresh')}</button><button class="primary" data-command="loadZip">${label('Load ZIP')}</button><button data-command="loadUrl">${label('Load from URL')}</button></div>${status}${result?.skipped ? `<p class="warning">${label('Skipped {0} unreadable or invalid entries.', result.skipped)}</p>` : ''}</main>
<script nonce="${nonce}">const vscode=acquireVsCodeApi();document.addEventListener('click',event=>{const button=event.target.closest('button[data-command]');if(!button||button.disabled)return;vscode.postMessage({token:'${nonce}',command:button.dataset.command,index:button.dataset.index===undefined?undefined:Number(button.dataset.index)});});</script></body></html>`;
}

export class ActivitiesPanel implements vscode.Disposable {
	private panel: vscode.WebviewPanel | undefined;
	private listeners: vscode.Disposable[] = [];
	private activities: DiscoveredActivity[] = [];
	private scanVersion = 0;
	private renderedNonce = '';
	private disposed = false;

	public constructor(
		private readonly folderService: ActivityFolderService,
		private readonly discovery = new ActivityDiscoveryService()
	) {}

	public show(): void {
		if (this.disposed) {
			return;
		}
		if (this.panel) {
			this.panel.reveal(vscode.ViewColumn.One);
			void this.refresh();
			return;
		}
		this.panel = vscode.window.createWebviewPanel('learningActivity.availableActivities',
			t('Available activities'), vscode.ViewColumn.One,
			{ enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [] });
		this.listeners.push(this.panel.onDidDispose(() => {
			this.panel = undefined;
			this.scanVersion++;
			this.activities = [];
			this.listeners.splice(0).forEach(listener => listener.dispose());
		}), this.panel.webview.onDidReceiveMessage((message: unknown) => {
			void runCommand(() => this.handleMessage(message));
		}));
		void this.refresh();
	}

	private async refresh(): Promise<void> {
		const panel = this.panel;
		if (!panel) {
			return;
		}
		const version = ++this.scanVersion;
		this.activities = [];
		this.renderedNonce = randomBytes(16).toString('base64');
		panel.webview.html = getActivitiesHtml(this.renderedNonce);
		const cancelled = () => this.disposed || this.panel !== panel || version !== this.scanVersion;
		try {
			const result = await this.discovery.discover(cancelled);
			if (!cancelled()) {
				this.activities = result.activities;
				this.renderedNonce = randomBytes(16).toString('base64');
				panel.webview.html = getActivitiesHtml(this.renderedNonce, result);
			}
		} catch (error) {
			if (!cancelled()) {
				this.renderedNonce = randomBytes(16).toString('base64');
				panel.webview.html = getActivitiesHtml(this.renderedNonce, undefined,
					error instanceof Error ? error.message : String(error));
			}
		}
	}

	private async handleMessage(value: unknown): Promise<void> {
		if (!value || typeof value !== 'object') {
			return;
		}
		const message = value as { command?: unknown; index?: unknown; token?: unknown };
		if (message.token !== this.renderedNonce) {
			return;
		}
		switch (message.command) {
			case 'refresh':
				await this.refresh();
				break;
			case 'open': {
				if (typeof message.index !== 'number' || !Number.isInteger(message.index)) {
					return;
				}
				const activity = this.activities[message.index];
				if (activity) {
					await openExistingActivity(activity.root, this.folderService);
				}
				break;
			}
			case 'loadZip':
				await vscode.commands.executeCommand('learningActivity.loadFromZip');
				break;
			case 'loadUrl':
				await vscode.commands.executeCommand('learningActivity.loadFromUrl');
				break;
		}
	}

	public dispose(): void {
		this.disposed = true;
		this.scanVersion++;
		this.panel?.dispose();
		this.listeners.splice(0).forEach(listener => listener.dispose());
	}
}
