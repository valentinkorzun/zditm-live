import { describe, expect, test } from 'vitest';
import { ALLOWED_PATHS, COACH_PATHS, forbiddenFiles } from './paths.ts';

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

// A proven coach PR has its own, narrower list (change agent-coach, design 5).
describe('forbiddenFiles with the coach paths', () => {
	test('the coach may change tests and AGENTS.md only', () => {
		expect([...COACH_PATHS]).toEqual(['tests/**', 'AGENTS.md']);
		expect(forbiddenFiles(['tests/config/x.spec.ts', 'AGENTS.md'], COACH_PATHS)).toEqual([]);
	});

	test.each([
		'src/x.ts',
		'.claude/skills/x/SKILL.md',
		'messages/en.json',
		'README.md',
		'scripts/agent-gate/learned.ts',
		'.github/workflows/agent-coach.md',
		'tests/../AGENTS.md',
		'docs/AGENTS.md'
	])('the coach list forbids %s', (file) => {
		expect(forbiddenFiles([file], COACH_PATHS)).toEqual([file]);
	});

	test('the default list still forbids AGENTS.md', () => {
		expect(forbiddenFiles(['AGENTS.md'])).toEqual(['AGENTS.md']);
		expect(forbiddenFiles(['AGENTS.md'], ALLOWED_PATHS)).toEqual(['AGENTS.md']);
	});

	test('no coach path starts with .claude', () => {
		expect(COACH_PATHS.filter((pattern) => pattern.startsWith('.claude'))).toEqual([]);
	});
});
