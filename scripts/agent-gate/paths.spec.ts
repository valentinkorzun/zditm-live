import { describe, expect, test } from 'vitest';
import { ALLOWED_PATHS, forbiddenFiles } from './paths.ts';

describe('forbiddenFiles', () => {
	test('allows files under the allowed paths', () => {
		expect(
			forbiddenFiles([
				'src/routes/+page.svelte',
				'src/lib/deep/nested/file.ts',
				'messages/pl.json',
				'tests/build/pwa.spec.ts',
				'project.inlang/settings.json',
				'README.md'
			])
		).toEqual([]);
	});

	test.each([
		'package.json',
		'package-lock.json',
		'wrangler.jsonc',
		'vite.config.ts',
		'.github/workflows/ci.yml',
		'openspec/specs/i18n/spec.md',
		'AGENTS.md',
		'static/_headers',
		'scripts/agent-gate/decide.ts'
	])('forbids %s', (file) => {
		expect(forbiddenFiles([file])).toEqual([file]);
	});

	test('does not treat a path that only starts like an allowed folder as allowed', () => {
		expect(forbiddenFiles(['srcx/evil.ts', 'messages.json', 'project.inlang/other.json'])).toEqual([
			'srcx/evil.ts',
			'messages.json',
			'project.inlang/other.json'
		]);
	});

	test('returns only the forbidden files of a mixed change, in order', () => {
		expect(forbiddenFiles(['src/a.ts', 'package.json', 'messages/en.json', 'AGENTS.md'])).toEqual([
			'package.json',
			'AGENTS.md'
		]);
	});

	// Skills and Claude settings are prompt text every agent obeys: owner-only (agent-coach design 1).
	describe('.claude/ stays owner-only', () => {
		test.each(['.claude/skills/x/SKILL.md', '.claude/settings.json'])('forbids %s', (file) => {
			expect(forbiddenFiles([file])).toEqual([file]);
		});

		test('no allowed path starts with .claude', () => {
			expect(ALLOWED_PATHS.filter((pattern) => pattern.startsWith('.claude'))).toEqual([]);
		});
	});

	describe('path that is not in normal form', () => {
		test.each([
			'src/../.github/workflows/x.yml',
			'src/..',
			'messages/../package.json',
			'src/./a.ts',
			'./src/a.ts',
			'src//a.ts',
			'src/a.ts/',
			'/src/a.ts',
			'/README.md'
		])('forbids %s', (file) => {
			expect(forbiddenFiles([file])).toEqual([file]);
		});
	});
});

// No agent PR changes AGENTS.md: the coach only reports (change coach-report-only).
describe('AGENTS.md is forbidden for every agent PR', () => {
	test.each(['AGENTS.md', 'tests/../AGENTS.md', '/AGENTS.md'])('forbids %s', (file) => {
		expect(forbiddenFiles([file])).toEqual([file]);
	});

	test('no allowed path names AGENTS.md', () => {
		expect(ALLOWED_PATHS.filter((pattern) => pattern.includes('AGENTS'))).toEqual([]);
	});
});
