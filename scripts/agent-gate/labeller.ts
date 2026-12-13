/**
 * Who added the label `agent` to an issue (change agent-label-owner-only). The label starts agent
 * work, and only the owner may add it, but gh-aw v1.4.8 does not enforce `allowed-labels` on
 * create-issue, so an agent that may open issues (ci-doctor, agent-coach) could label one `agent`.
 * The gate trusts the label only when the newest event that added it was made by a person with
 * write access. Pure functions; run.ts reads the events and the permission.
 */

/**
 * A label event of an issue, as GraphQL `timelineItems(itemTypes: [LABELED_EVENT])` lists it. A
 * GitHub App or `github-actions` is a `Bot` there, and its login has no `[bot]` suffix (REST adds
 * it), so the type decides, never the login. `actor` is null for a deleted account.
 */
export type RawLabelEvent = {
	createdAt: string;
	actor: { __typename: string; login: string } | null;
	label: { name: string };
};

/** What run.ts reads about who labelled an issue `agent`; a field not read is never a pass. */
export type LabelTrail = {
	/** The issue's newest label events (GraphQL, `last: 100`). */
	timelineItems?: { nodes: RawLabelEvent[] };
	/**
	 * The repository permission of the newest `agent` labeller (REST
	 * `collaborators/{login}/permission`, field `permission`), read only for a `User`.
	 */
	labellerPermission?: string;
};

/** The GraphQL selection run.ts adds to an issue for its label trail. */
export const LABEL_EVENTS_SELECTION = `
	timelineItems(itemTypes: [LABELED_EVENT], last: 100) {
		nodes {
			... on LabeledEvent {
				createdAt
				actor {
					__typename
					login
				}
				label {
					name
				}
			}
		}
	}
`;

/** Permissions that may add the label `agent`: write access or more (`maintain` reads as write). */
const WRITE_ACCESS = ['admin', 'maintain', 'write'];

const OWNER_ONLY = 'only the owner starts agent work.';

/**
 * The actor of the newest event that added `agent`, null for a deleted account, undefined when no
 * listed event added it. A label that is on the issue now was added by its newest labeled event:
 * a removal after that would have taken it off.
 */
export function agentLabeller(
	events: readonly RawLabelEvent[]
): RawLabelEvent['actor'] | undefined {
	return events
		.filter((e) => e.label.name === 'agent')
		.toSorted((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0]?.actor;
}

/** Why the label `agent` on issue `number` must not start agent work, or '' when the owner added it. */
export function agentLabelProblem(issue: { number: number } & LabelTrail): string {
	const { number } = issue;
	if (!issue.timelineItems) {
		return `Who added the label agent to #${number} was not read; ${OWNER_ONLY}`;
	}
	const actor = agentLabeller(issue.timelineItems.nodes);
	if (actor === undefined) {
		return `#${number} has the label agent, but GitHub lists no event that added it; ${OWNER_ONLY}`;
	}
	const by = (who: string) =>
		`The label agent on #${number} was added by ${who}, not by a person with write access; ${OWNER_ONLY}`;
	if (actor === null) return by('a deleted account');
	if (actor.__typename !== 'User') return by(`${actor.login} (${actor.__typename})`);
	const permission = issue.labellerPermission;
	if (permission === undefined) return by(`${actor.login} (permission not read)`);
	return WRITE_ACCESS.includes(permission) ? '' : by(`${actor.login} (permission ${permission})`);
}
