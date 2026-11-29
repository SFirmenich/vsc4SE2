import * as vscode from 'vscode';

import { registerCloseSessionCommand } from './commands/closeSessionCommand';
import { registerExportSubmissionCommand } from './commands/exportSubmissionCommand';
import { registerFinishTaskCommand } from './commands/finishTaskCommand';
import { registerLoadFromUrlCommand } from './commands/loadFromUrlCommand';
import { registerLoadFromZipCommand } from './commands/loadFromZipCommand';
import { registerOpenExistingActivityCommand } from './commands/openExistingActivityCommand';
import { registerOpenPanelCommand } from './commands/openPanelCommand';
import { registerStudentCommand } from './commands/registerStudentCommand';
import { registerStartTaskCommand } from './commands/startTaskCommand';
import { ActivityFolderService } from './services/ActivityFolderService';
import { runCommand } from './commands/commandUtils';
import { ActivityLoader } from './services/ActivityLoader';
import { AgentInstructionsGuardService } from './services/AgentInstructionsGuardService';
import { AgentEvidenceService } from './services/AgentEvidenceService';
import { HeartbeatService } from './services/HeartbeatService';
import { LearningActivityService } from './services/LearningActivityService';
import { TrackingService } from './services/TrackingService';
import { StudentProfileService } from './services/StudentProfileService';
import { ZipService } from './services/ZipService';
import { isActivityHome } from './services/ActivityDiscoveryService';
import { ActivitiesPanel } from './webview/ActivitiesPanel';

export async function activate(context: vscode.ExtensionContext): Promise<void> {
	const zipService = new ZipService();
	const loader = new ActivityLoader(zipService);
	const profileService = new StudentProfileService(context.workspaceState);
	const activityService = new LearningActivityService(profileService);
	const folderService = new ActivityFolderService(context.globalState, activityService);
	const activitiesPanel = new ActivitiesPanel(folderService);
	const agentEvidenceService = new AgentEvidenceService(activityService);

	context.subscriptions.push(
		activitiesPanel,
		vscode.commands.registerCommand('learningActivity.showActivities', () => activitiesPanel.show()),
		vscode.window.registerTreeDataProvider('learningActivity.studentActions', {
			getTreeItem: (item: vscode.TreeItem) => item,
			getChildren: () => []
		}),
		registerLoadFromZipCommand(loader, folderService),
		registerLoadFromUrlCommand(zipService, loader, folderService),
		registerOpenPanelCommand(activityService),
		registerOpenExistingActivityCommand(folderService),
		registerStudentCommand(activityService),
		registerStartTaskCommand(activityService),
		registerFinishTaskCommand(activityService),
		registerExportSubmissionCommand(activityService, zipService, agentEvidenceService),
		registerCloseSessionCommand(activityService)
	);

	for (const folder of vscode.workspace.workspaceFolders ?? []) {
		if (await activityService.useRootIfActivity(folder.uri.fsPath)) {
			break;
		}
	}

	const trackingService = new TrackingService(activityService);
	const heartbeatService = new HeartbeatService(activityService);
	const agentInstructionsGuard = new AgentInstructionsGuardService(activityService);
	context.subscriptions.push(
		trackingService,
		heartbeatService,
		agentEvidenceService,
		agentInstructionsGuard,
		vscode.workspace.onDidChangeConfiguration(event => {
			if (event.affectsConfiguration('learningActivity.heartbeatIntervalSeconds')) {
				heartbeatService.restart();
			}
		}),
		vscode.workspace.onDidChangeWorkspaceFolders(async event => {
			for (const folder of event.added) {
				if (await activityService.useRootIfActivity(folder.uri.fsPath)) {
					return;
				}
			}
		})
	);
	// Commands from this extension wait for activate() to finish. Resume afterwards.
	const resumeTimer = setTimeout(() => {
		void runCommand(async () => {
			const folders = vscode.workspace.workspaceFolders;
			if (!vscode.workspace.workspaceFile && folders?.length === 1 && isActivityHome(folders[0].uri.fsPath)) {
				activitiesPanel.show();
			} else {
				await folderService.resume();
			}
		});
	}, 0);
	context.subscriptions.push({ dispose: () => clearTimeout(resumeTimer) });
}

export function deactivate() {}
