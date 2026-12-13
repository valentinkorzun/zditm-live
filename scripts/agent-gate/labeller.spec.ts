import { describe, expect, test } from 'vitest';
import { agentLabeller, agentLabelProblem, type RawLabelEvent } from './labeller.ts';

/** A LabeledEvent as GraphQL lists it; a Bot's login has no `[bot]` suffix there. */
function labelled(login: string | null, at: string, type = 'User', label = 'agent'): RawLabelEvent {
	return {
		createdAt: at,
		actor: login === null ? null : { __typename: type, login },
		label: { name: label }
	};
}

const OWNER = labelled('valentinkorzun', '2026-12-12T10:00:00Z');
const APP = labelled('zditm-live-agents', '2026-12-12T11:00:00Z', 'Bot');
const ACTIONS = labelled('github-actions', '2026-12-12T11:00:00Z', 'Bot');

describe('agentLabeller: who added the label agent last', () => {
	test('the newest labeled event for agent, by time, whatever the list order', () => {
		expect(agentLabeller([APP, OWNER])).toEqual(APP.actor);
		expect(agentLabeller([OWNER, APP])).toEqual(APP.actor);
	});

	test('events for other labels do not count', () => {
		const other = labelled('zditm-live-agents', '2026-12-12T12:00:00Z', 'Bot', 'agent-gave-up');
		expect(agentLabeller([OWNER, other])).toEqual(OWNER.actor);
	});

	test('no event for agent: undefined', () => {
		expect(agentLabeller([])).toBeUndefined();
	});
});

describe('agentLabelProblem: the gate trusts the label agent only from a person with write access', () => {
	const issue = (events: RawLabelEvent[] | undefined, labellerPermission?: string) => ({
		number: 12,
		...(events ? { timelineItems: { nodes: events } } : {}),
		...(labellerPermission ? { labellerPermission } : {})
	});

	test.each(['admin', 'maintain', 'write'])('added by the owner (permission %s): trusted', (p) => {
		expect(agentLabelProblem(issue([OWNER], p))).toBe('');
	});

	test('added by the agents App: not trusted, whatever its permission', () => {
		expect(agentLabelProblem(issue([OWNER, APP], 'write'))).toBe(
			'The label agent on #12 was added by zditm-live-agents (Bot), not by a person with write access; only the owner starts agent work.'
		);
	});

	test('added by github-actions: not trusted', () => {
		expect(agentLabelProblem(issue([ACTIONS]))).toContain('github-actions (Bot)');
	});

	test('the owner added it again after a bot: trusted', () => {
		const again = labelled('valentinkorzun', '2026-12-12T12:00:00Z');
		expect(agentLabelProblem(issue([OWNER, APP, again], 'admin'))).toBe('');
	});

	test('a person with read or triage access, or a permission not read: not trusted', () => {
		expect(agentLabelProblem(issue([OWNER], 'read'))).toBe(
			'The label agent on #12 was added by valentinkorzun (permission read), not by a person with write access; only the owner starts agent work.'
		);
		expect(agentLabelProblem(issue([OWNER], 'triage'))).toContain('(permission triage)');
		expect(agentLabelProblem(issue([OWNER]))).toContain('(permission not read)');
	});

	test('a deleted account: not trusted', () => {
		expect(agentLabelProblem(issue([labelled(null, '2026-12-12T10:00:00Z')], 'admin'))).toContain(
			'added by a deleted account'
		);
	});

	test('no event that added agent, or the events not read: not trusted', () => {
		expect(agentLabelProblem(issue([], 'admin'))).toBe(
			'#12 has the label agent, but GitHub lists no event that added it; only the owner starts agent work.'
		);
		expect(agentLabelProblem(issue(undefined, 'admin'))).toBe(
			'Who added the label agent to #12 was not read; only the owner starts agent work.'
		);
	});
});
