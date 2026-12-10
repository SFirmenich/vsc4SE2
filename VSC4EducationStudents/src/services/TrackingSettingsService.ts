import * as vscode from 'vscode';

/**
 * Terminal tracking settings that students can turn off. Text-change tracking
 * (`file_changed`) has no setting and cannot be turned off.
 */
export const TERMINAL_TRACKING_SETTINGS = ['trackTerminalOpen', 'trackTerminalCommands'] as const;

export type TerminalTrackingSetting = typeof TERMINAL_TRACKING_SETTINGS[number];
export type TerminalTrackingSettings = Record<TerminalTrackingSetting, boolean>;

/** Reads one `learningActivity.*` terminal tracking setting (enabled by default). */
export function readTerminalTrackingSetting(setting: TerminalTrackingSetting): boolean {
	return vscode.workspace.getConfiguration('learningActivity').get<boolean>(setting, true);
}

/** Current value of every terminal tracking setting. */
export function readTerminalTrackingSettings(
	read: (setting: TerminalTrackingSetting) => boolean = readTerminalTrackingSetting
): TerminalTrackingSettings {
	return {
		trackTerminalOpen: read('trackTerminalOpen'),
		trackTerminalCommands: read('trackTerminalCommands')
	};
}

export interface TrackingSettingsServiceOptions {
	append(event: string, data: Record<string, unknown>): Promise<void>;
	read?: (setting: TerminalTrackingSetting) => boolean;
	/** When false, the service does not subscribe to VS Code events (used by tests). */
	listen?: boolean;
}

/**
 * Records a `tracking_setting_changed` event each time a terminal tracking setting
 * is turned off or on while an activity workspace is open. Changes made while the
 * extension is not running show up in the `trackingSettings` field of the next
 * `student_registered` or `student_session_started` event.
 */
export class TrackingSettingsService implements vscode.Disposable {
	private readonly disposables: vscode.Disposable[] = [];
	private readonly read: (setting: TerminalTrackingSetting) => boolean;
	private readonly current: TerminalTrackingSettings;

	public constructor(private readonly options: TrackingSettingsServiceOptions) {
		this.read = options.read ?? readTerminalTrackingSetting;
		this.current = readTerminalTrackingSettings(this.read);
		if (options.listen !== false) {
			this.disposables.push(vscode.workspace.onDidChangeConfiguration(event => {
				void this.recordChanges(setting =>
					event.affectsConfiguration(`learningActivity.${setting}`)
				);
			}));
		}
	}

	/** Records one event for each affected setting whose effective value changed. */
	public async recordChanges(affects: (setting: TerminalTrackingSetting) => boolean): Promise<void> {
		for (const setting of TERMINAL_TRACKING_SETTINGS) {
			if (!affects(setting)) {
				continue;
			}
			const enabled = this.read(setting);
			if (enabled === this.current[setting]) {
				continue;
			}
			this.current[setting] = enabled;
			await this.options.append('tracking_setting_changed', { setting, enabled })
				.catch(() => undefined);
		}
	}

	public dispose(): void {
		for (const disposable of this.disposables) {
			disposable.dispose();
		}
	}
}
