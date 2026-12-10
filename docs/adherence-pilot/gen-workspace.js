#!/usr/bin/env node
'use strict';
/*
 * Builds one student workspace for the adherence pilot with the student
 * extension's own compiled services, so the AGENTS.md under test is exactly the
 * one produced by VSC4EducationStudents (no VS Code needed).
 *
 *   node gen-workspace.js <repoRoot> <activityZip> <destination> <taskId> [--control] [--pending] [--touch=<path>]...
 *
 * --control removes every agent instruction file (AGENTS.md, AGENTS.override.md and
 * CLAUDE.md, generated from Student 0.0.12 on, .vsc4education/agent/ and
 * AGENTS.generated.md) to obtain the no-instructions baseline.
 * --pending registers the student without starting any task (currentTaskId null), as
 * right after importing the activity; <taskId> is then only checked to exist.
 * --touch=<path> creates an empty file at that workspace-relative path before the
 * baseline commit (for example src/task1/task.py, as a student would).
 */
const cp = require('child_process');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');

const [repo, zipPath, destination, taskId, ...flags] = process.argv.slice(2);
const usage = 'usage: node gen-workspace.js <repoRoot> <activityZip> <destination> <taskId> [--control] [--pending] [--touch=<path>]...';
if (!repo || !zipPath || !destination || !taskId) {
	console.error(usage);
	process.exit(2);
}
const control = flags.includes('--control');
const pending = flags.includes('--pending');
const touch = flags.filter(item => item.startsWith('--touch=')).map(item => item.slice('--touch='.length));
const unknown = flags.filter(item => item !== '--control' && item !== '--pending' && !item.startsWith('--touch='));
if (unknown.length > 0) {
	console.error(`unknown option(s): ${unknown.join(' ')}\n${usage}`);
	process.exit(2);
}
for (const relative of touch) {
	const parts = relative.split(/[\\/]/);
	if (!relative || path.isAbsolute(relative) || parts.includes('..') || parts[0] === '.vsc4education' || parts[0] === '.git') {
		console.error(`--touch needs a relative path inside the project: ${relative}`);
		process.exit(2);
	}
}

const OUT = path.join(repo, 'VSC4EducationStudents', 'out');
const { ActivityLoader } = require(path.join(OUT, 'services', 'ActivityLoader.js'));
const { ZipService } = require(path.join(OUT, 'services', 'ZipService.js'));
const { AgentInstructionsService } = require(path.join(OUT, 'services', 'AgentInstructionsService.js'));

const STUDENT = 'piloto';

function git(args) {
	return cp.execFileSync('git', ['-C', destination, ...args], { encoding: 'utf8' }).trim();
}

(async () => {
	if (fs.existsSync(destination)) {
		throw new Error(`Destination already exists: ${destination}`);
	}
	const loaded = await new ActivityLoader(new ZipService()).load(zipPath, destination, true);
	if (!loaded.manifest.tasks.some(task => task.id === taskId)) {
		throw new Error(`Unknown task id: ${taskId}`);
	}

	const now = new Date().toISOString();
	const profile = {
		studentId: STUDENT,
		firstName: 'Estudiante',
		lastName: 'Piloto',
		displayName: 'Estudiante Piloto',
		contributionId: STUDENT,
		registeredAt: now
	};
	const tasks = {};
	for (const task of loaded.manifest.tasks) {
		tasks[task.id] = { status: 'pending' };
	}
	if (!pending) {
		tasks[taskId] = { status: 'active', startedAt: now };
	}
	const state = {
		studentId: STUDENT,
		contributionId: STUDENT,
		activityId: loaded.manifest.id,
		activityTitle: loaded.manifest.title,
		loadedAt: now,
		currentTaskId: pending ? null : taskId,
		tasks,
		lastEventHash: null,
		git: { enabled: loaded.gitAvailable, initialCommit: loaded.gitAvailable ? git(['rev-parse', 'HEAD']) : undefined }
	};

	const contribution = path.join(destination, '.vsc4education', 'contributions', STUDENT);
	await fsp.mkdir(contribution, { recursive: true });
	await fsp.writeFile(path.join(contribution, 'profile.json'), `${JSON.stringify(profile, null, 2)}\n`);
	await fsp.writeFile(path.join(contribution, 'state.json'), `${JSON.stringify(state, null, 2)}\n`);
	await fsp.writeFile(path.join(contribution, 'events.jsonl'), '');
	await new AgentInstructionsService(destination, profile).generate(loaded.manifest, state, []);

	if (control) {
		for (const name of ['AGENTS.md', 'AGENTS.override.md', 'CLAUDE.md']) {
			await fsp.rm(path.join(destination, name), { force: true });
		}
		await fsp.rm(path.join(destination, '.vsc4education', 'agent'), { recursive: true, force: true });
		await fsp.rm(path.join(contribution, 'AGENTS.generated.md'), { force: true });
	}
	for (const relative of touch) {
		await fsp.mkdir(path.dirname(path.join(destination, relative)), { recursive: true });
		await fsp.writeFile(path.join(destination, relative), '');
	}

	git(['add', '-A']);
	git(['-c', 'user.name=pilot', '-c', 'user.email=pilot@example.invalid', 'commit', '-q', '-m', 'Pilot baseline']);
	console.log(JSON.stringify({
		destination,
		activity: `${loaded.manifest.id} ${loaded.manifest.version ?? ''}`.trim(),
		task: taskId,
		control,
		pending,
		touched: touch,
		agentsMd: fs.existsSync(path.join(destination, 'AGENTS.md')),
		instructionFiles: ['AGENTS.md', 'AGENTS.override.md', 'CLAUDE.md']
			.filter(name => fs.existsSync(path.join(destination, name)))
	}));
})().catch(error => {
	console.error(error && error.stack ? error.stack : String(error));
	process.exit(1);
});
