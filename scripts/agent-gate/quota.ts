/**
 * The z.ai account's 5-hour token quota (change zai-quota-gate). z.ai's monitor endpoint
 * `GET https://api.z.ai/api/monitor/usage/quota/limit` answers `data.limits[]`; the entries of type
 * `TOKENS_LIMIT` carry the used `percentage` and `nextResetTime` (epoch ms). The workflows' quota
 * step parses the same answer in Python; workflows.spec.ts runs both on the same fixtures. No gate
 * code calls z.ai: the gate holds no key (design decision 4); this is the tests' reference.
 */

/** Used share at which each z.ai workflow stops starting runs (design decision 2). */
export const QUOTA_LIMITS = {
	'issue-worker': 80,
	'pr-reviewer': 90,
	'ci-doctor': 70,
	'agent-coach': 60
} as const;

export type QuotaWorkflow = keyof typeof QUOTA_LIMITS;

export type Quota = { percent: number; resetAt: Date };

/**
 * The most used token limit and its reset, or null when the answer is not JSON or has no readable
 * `TOKENS_LIMIT`. No reading means no decision: the caller goes on as if there were no check.
 */
export function parseQuota(answer: string): Quota | null {
	let json: unknown;
	try {
		json = JSON.parse(answer);
	} catch {
		return null;
	}
	const limits = (json as { data?: { limits?: unknown } } | null)?.data?.limits;
	if (!Array.isArray(limits)) return null;
	let best: Quota | null = null;
	for (const limit of limits as {
		type?: unknown;
		percentage?: unknown;
		nextResetTime?: unknown;
	}[]) {
		if (limit?.type !== 'TOKENS_LIMIT') continue;
		const { percentage, nextResetTime } = limit;
		if (typeof percentage !== 'number' || !Number.isFinite(percentage)) return null;
		const reset = typeof nextResetTime === 'number' ? nextResetTime : 0;
		if (best === null || percentage > best.percent) {
			best = { percent: Math.trunc(percentage), resetAt: new Date(reset) };
		}
	}
	return best;
}

/** `HH:MM` UTC of a reset, for notices and gate logs. */
export function resetTime(quota: Quota): string {
	return quota.resetAt.toISOString().slice(11, 16);
}
