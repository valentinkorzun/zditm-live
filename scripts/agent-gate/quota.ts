/**
 * The z.ai account's quota (change zai-quota-gate). z.ai's monitor endpoint
 * `GET https://api.z.ai/api/monitor/usage/quota/limit` answers `data.limits[]`; each entry of a
 * known type carries the used `percentage` and `nextResetTime` (epoch ms). The type was
 * `TOKENS_LIMIT`; on 2026-12-12 the owner's account answered two `CREDIT_LIMIT` entries instead
 * (0% and 59%: the 5-hour and the weekly allowance, which one is which the answer does not say), so
 * both types count and the fullest one decides. The workflows' quota step parses the same answer in
 * Python; workflows.spec.ts runs both on the same fixtures. No gate code calls z.ai: the gate holds
 * no key (design decision 4); this is the tests' reference.
 */

/** Limit types that carry the quota. Any other type (`TIME_LIMIT`) is not the plan's allowance. */
export const QUOTA_LIMIT_TYPES = ['CREDIT_LIMIT', 'TOKENS_LIMIT'] as const;

/** Used share at which each z.ai workflow stops starting runs (design decision 2). */
export const QUOTA_LIMITS = {
	'issue-worker': 80,
	'pr-reviewer': 90,
	'ci-doctor': 70,
	'agent-coach': 60,
	// change pr-fixer, design 10: the worker's limit, as it does the worker's job on one PR
	'pr-fixer': 80
} as const;

export type QuotaWorkflow = keyof typeof QUOTA_LIMITS;

/** The fullest known limit: its used share, its reset and how many known limits the answer had. */
export type Quota = { percent: number; resetAt: Date; limits: number };

/**
 * The most used known limit and its reset, or null when the answer is not JSON or has no readable
 * limit of a known type. No reading means no decision: the caller goes on as if there were no
 * check (design decision 3), and the step says so in a warning (`unknownLimitWarning`).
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
	const known = (
		limits as { type?: unknown; percentage?: unknown; nextResetTime?: unknown }[]
	).filter((limit) => (QUOTA_LIMIT_TYPES as readonly unknown[]).includes(limit?.type));
	let best: Omit<Quota, 'limits'> | null = null;
	for (const { percentage, nextResetTime } of known) {
		if (typeof percentage !== 'number' || !Number.isFinite(percentage)) return null;
		const reset = typeof nextResetTime === 'number' ? nextResetTime : 0;
		if (best === null || percentage > best.percent) {
			best = { percent: Math.trunc(percentage), resetAt: new Date(reset) };
		}
	}
	return best && { ...best, limits: known.length };
}

/**
 * The limit types an answer names, each once, in order; none for an answer that is not JSON. A
 * type goes into a workflow command, so anything but A-Z, 0-9 and `_` (at most 40) becomes `?`.
 */
export function limitTypes(answer: string): string[] {
	let json: unknown;
	try {
		json = JSON.parse(answer);
	} catch {
		return [];
	}
	const limits = (json as { data?: { limits?: unknown } } | null)?.data?.limits;
	if (!Array.isArray(limits)) return [];
	const types = limits.map((limit: { type?: unknown } | null) =>
		typeof limit?.type === 'string' && /^[A-Z0-9_]{1,40}$/.test(limit.type) ? limit.type : '?'
	);
	return [...new Set(types)];
}

/** `z.ai quota 59% used (fullest of 2 limits` — the reading, without saying which window it is. */
function reading(quota: Quota): string {
	return `z.ai quota ${quota.percent}% used (fullest of ${quota.limits} limit${quota.limits === 1 ? '' : 's'}`;
}

/** The notice of a skipped run. It ends with the reset the gate reads back (retry.ts). */
export function skipNotice(quota: Quota, limit: number): string {
	return `::notice title=z.ai quota::${reading(quota)}), this agent stops at ${limit}%; resets at ${resetTime(quota)} UTC; run skipped`;
}

/** The log line of a run that goes on. */
export function goOnLine(quota: Quota, limit: number): string {
	return `${reading(quota)}, resets at ${resetTime(quota)} UTC); this agent stops at ${limit}%; the run goes on`;
}

/** The warning of a run that goes on because the answer had no known limit type. */
export function unknownLimitWarning(types: readonly string[]): string {
	return `::warning title=z.ai quota::no known quota limit in the z.ai answer (types seen: ${types.length ? types.join(', ') : 'none'}); the run goes on`;
}

/** `HH:MM` UTC of a reset, for notices and gate logs. */
export function resetTime(quota: Quota): string {
	return quota.resetAt.toISOString().slice(11, 16);
}
