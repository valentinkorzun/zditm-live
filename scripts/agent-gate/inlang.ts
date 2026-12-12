/**
 * The inlang settings check of the Agent PR gate (change close-h1-h2, H2). The inlang SDK fetches
 * and runs every entry of `modules`, and agents may edit `project.inlang/settings.json` (to add a
 * locale). The test in `tests/config/inlang-settings.spec.ts` guards it too, but agents may also
 * edit `tests/**`, so one PR could add a module and delete that test. The gate's own code, which no
 * agent can change, reads the file at the PR's head and refuses it.
 */

/** The only inlang file agents may change (scripts/agent-gate/paths.ts ALLOWED_PATHS). */
export const INLANG_SETTINGS = 'project.inlang/settings.json';

/** A URL scheme the SDK could load code from; `\b` keeps words such as "metadata:" out. */
const URL_SCHEME = /\b(?:https?|data):/i;

/** Every key and string value in a JSON value, at any depth. */
function texts(value: unknown): { keys: string[]; strings: string[] } {
	if (typeof value === 'string') return { keys: [], strings: [value] };
	const parts: { keys: string[]; strings: string[] }[] = [];
	if (Array.isArray(value)) parts.push(...value.map(texts));
	else if (value !== null && typeof value === 'object') {
		for (const [key, inner] of Object.entries(value)) {
			parts.push({ keys: [key], strings: [] }, texts(inner));
		}
	}
	return {
		keys: parts.flatMap((p) => p.keys),
		strings: parts.flatMap((p) => p.strings)
	};
}

/**
 * Why the settings at an agent PR's head must not be merged, or ''. A file that is deleted or
 * cannot be read as a JSON object is a reason, never a pass.
 */
export function inlangSettingsProblem(text: string | null): string {
	if (text === null) return `The PR deletes ${INLANG_SETTINGS}.`;
	let settings: unknown;
	try {
		settings = JSON.parse(text);
	} catch {
		return `${INLANG_SETTINGS} is not valid JSON.`;
	}
	if (settings === null || typeof settings !== 'object' || Array.isArray(settings)) {
		return `${INLANG_SETTINGS} is not a JSON object.`;
	}
	const { keys, strings } = texts(settings);
	if (keys.includes('modules')) {
		return `${INLANG_SETTINGS} has a "modules" key: the inlang SDK would fetch and run that code.`;
	}
	const urls = [...keys, ...strings].filter((s) => URL_SCHEME.test(s));
	if (urls.length > 0) {
		return `${INLANG_SETTINGS} names a URL: ${urls.map((u) => JSON.stringify(u)).join(', ')}.`;
	}
	return '';
}
