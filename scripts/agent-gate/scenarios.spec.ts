/**
 * Scenario replay (agent-runtime design 17): recorded gate timelines from real runs, replayed
 * step by step through the same composition run.ts carries out (step.ts). Each step sets the raw
 * GitHub facts that changed since the previous one and states what the gate must do at that time.
 * Fixtures: `fixtures/scenarios/*.json`, trimmed to the fields the gate reads, no tokens.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import type { Raw } from './facts.ts';
import type { RawIssue, WorkerRun } from './retry.ts';
import { prStep, rerunStep, type RunFacts } from './step.ts';

const DIR = new URL('./fixtures/scenarios/', import.meta.url);

type PrExpect = {
	action: string;
	/** A substring of the action's reason. */
	reason?: string;
	/** Each write as `METHOD path`, in order. */
	calls: string[];
	/** The body of the first comment the gate writes. */
	comment?: string;
};
type RerunBase = {
	issues: RawIssue[];
	openPrIssues: number[];
	runs: WorkerRun[];
	footerRunIds: number[];
	runFacts: Record<
		string,
		{ agentJob: string | null; notices: RunFacts['notices']; agentLogFile?: string }
	>;
};
type Step<B, E> = { at: string; note: string; set?: Partial<B>; expect: E };
type Scenario =
	| { name: string; source: string; kind: 'pr'; base: Raw; steps: Step<Raw, PrExpect>[] }
	| {
			name: string;
			source: string;
			kind: 'rerun';
			base: RerunBase;
			steps: Step<RerunBase, { rerun: number | null }>[];
	  };

const scenarios = readdirSync(DIR)
	.filter((f) => f.endsWith('.json'))
	.toSorted()
	.map((f) => ({
		file: f,
		scenario: JSON.parse(readFileSync(new URL(f, DIR), 'utf8')) as Scenario
	}));

/** The facts of each step: the base with every earlier step's changes applied, in order. */
function timeline<B>(base: B, steps: readonly { set?: Partial<B> }[]): B[] {
	let current = base;
	return steps.map((s) => (current = { ...current, ...s.set }));
}

function factsOf(base: RerunBase): (runId: number) => RunFacts {
	return (runId) => {
		const f = base.runFacts[String(runId)];
		if (!f) return { agentJob: null, notices: [], agentLog: '' };
		const agentLog = f.agentLogFile ? readFileSync(new URL(f.agentLogFile, DIR), 'utf8') : '';
		return { agentJob: f.agentJob, notices: f.notices, agentLog };
	};
}

test('there are recorded scenarios', () => {
	expect(scenarios.length).toBeGreaterThan(0);
});

for (const { file, scenario } of scenarios) {
	describe(`${file}: ${scenario.name}`, () => {
		if (scenario.kind === 'pr') {
			const states = timeline(scenario.base, scenario.steps);
			scenario.steps.forEach((step, i) => {
				test(`${step.at} ${step.note}`, () => {
					const result = prStep(states[i], new Date(step.at));
					expect(result.action?.kind ?? 'unknown', result.line).toBe(step.expect.action);
					if (step.expect.reason) expect(result.line).toContain(step.expect.reason);
					expect(result.calls.map((c) => `${c.method} ${c.path}`)).toEqual(step.expect.calls);
					if (step.expect.comment) {
						const comment = result.calls.find((c) => c.path.endsWith('/comments'));
						expect(comment?.body.body).toBe(step.expect.comment);
					}
				});
			});
		} else {
			const states = timeline(scenario.base, scenario.steps);
			scenario.steps.forEach((step, i) => {
				test(`${step.at} ${step.note}`, () => {
					const base = states[i];
					const result = rerunStep({ ...base, factsOf: factsOf(base), now: new Date(step.at) });
					const runId = result.call ? Number(result.call.path.split('/')[3]) : null;
					expect(runId, result.lines.join('\n')).toBe(step.expect.rerun);
					if (result.call) expect(result.call.path).toBe(`/actions/runs/${runId}/rerun`);
				});
			});
		}
	});
}
