/**
 * The gate's alarm (change gate-alarm-and-checks, item 1). GitHub's schedule is late or dropped
 * under load (the gate's cron fired once in two days, and that run never got a runner), so when the
 * gate waits for a time it knows, it starts `gate-timer.yml`: a job that sleeps until that time and
 * then dispatches the gate. One dispatch per gate pass, for the earliest such time; the timer's
 * concurrency group keeps only the newest alarm. The cron stays as the backup.
 */
import type { Call } from './plan.ts';

/** The timer workflow; gate-workflows.spec.ts pins its trigger, permissions and concurrency. */
export const TIMER_WORKFLOW = 'gate-timer.yml';

/**
 * The longest alarm: 5 h 50 min. A GitHub-hosted job ends after 6 h, so a later time gets an alarm
 * at the cap, and the gate run it starts sets the next one.
 */
export const ALARM_CAP_MS = (5 * 60 + 50) * 60 * 1000;

/**
 * The timer dispatch for the earliest of `times` still ahead of `now`, capped at ALARM_CAP_MS from
 * `now`; null when no time is ahead. A time already passed needs no alarm: this pass acts on it.
 */
export function alarmCall(times: readonly (Date | null | undefined)[], now: Date): Call | null {
	const ahead = times
		.filter((t): t is Date => t instanceof Date && t.getTime() > now.getTime())
		.map((t) => t.getTime());
	if (ahead.length === 0) return null;
	const at = Math.min(Math.min(...ahead), now.getTime() + ALARM_CAP_MS);
	return {
		token: 'actions',
		method: 'POST',
		path: `/actions/workflows/${TIMER_WORKFLOW}/dispatches`,
		body: { ref: 'main', inputs: { at: new Date(at).toISOString() } }
	};
}
