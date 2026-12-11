/**
 * The bounds of the learned block in AGENTS.md (change agent-coach, design 4). The coach's prompt
 * states them; this check is what holds them. alerty-pl keeps the same bounds in its coach prompt
 * only.
 */

export const LEARNED_START = '<!-- learned:start -->';
export const LEARNED_END = '<!-- learned:end -->';

/** Rules the block may hold. */
export const MAX_RULES = 20;
/** Rules one PR may add, change or remove. */
export const MAX_CHANGED = 3;

/** One or more of `run N`, `PR #N`, `issue #N` in brackets, at the very end of a rule. */
const EVIDENCE = /\[(?:run \d+|PR #\d+|issue #\d+)(?:[,;] (?:run \d+|PR #\d+|issue #\d+))*\]$/;

type Split = { before: string; block: string; after: string };

/** The text before, inside and after the block, or null unless each marker is there once, in order. */
function split(text: string): Split | null {
	const starts = text.split(LEARNED_START).length - 1;
	const ends = text.split(LEARNED_END).length - 1;
	if (starts !== 1 || ends !== 1) return null;
	const start = text.indexOf(LEARNED_START) + LEARNED_START.length;
	const end = text.indexOf(LEARNED_END);
	if (end < start) return null;
	return { before: text.slice(0, start), block: text.slice(start, end), after: text.slice(end) };
}

/**
 * The rules of a block: a rule is a line that starts with `- `, plus the indented lines after it.
 * Blank lines may sit between rules. Any other line is `stray`.
 */
function rulesOf(block: string): { rules: string[]; stray: string | null } {
	const rules: string[] = [];
	let current: string[] | null = null;
	for (const raw of block.split('\n')) {
		const line = raw.trimEnd();
		if (line === '') {
			current = null;
		} else if (line.startsWith('- ')) {
			current = [line];
			rules.push('');
		} else if (/^\s/.test(line) && current !== null) {
			current.push(line);
		} else {
			return { rules: [], stray: line };
		}
		if (current !== null) rules[rules.length - 1] = current.join('\n');
	}
	return { rules, stray: null };
}

/**
 * Why a coach PR's change of AGENTS.md from `base` to `head` breaks the learned-block bounds, or ''
 * when it keeps them (design 4):
 * - each marker exactly once, start before end, on both sides;
 * - everything outside the block byte-identical;
 * - only rules inside the block;
 * - at most MAX_RULES rules in the head block;
 * - at most MAX_CHANGED rules added, changed or removed (the symmetric difference of the rule sets);
 * - every added or changed rule ends with bracketed evidence such as `[run 1]` or `[PR #2; issue #3]`.
 */
export function learnedBlockProblem(base: string, head: string): string {
	const was = split(base);
	const is = split(head);
	if (was === null || is === null) {
		const side = was === null ? 'base' : 'head';
		return `AGENTS.md (${side}): the learned block markers must appear exactly once each, start before end.`;
	}
	if (was.before !== is.before || was.after !== is.after) {
		return 'It changes AGENTS.md outside the learned block.';
	}
	const { rules, stray } = rulesOf(is.block);
	if (stray !== null) {
		return `AGENTS.md: the learned block holds text that is not a rule: "${stray.trim()}"`;
	}
	if (rules.length > MAX_RULES) {
		return `AGENTS.md: the learned block holds ${rules.length} rules; at most ${MAX_RULES}.`;
	}
	const old = new Set(rulesOf(was.block).rules);
	const now = new Set(rules);
	const added = [...now].filter((r) => !old.has(r));
	const removed = [...old].filter((r) => !now.has(r));
	const changed = added.length + removed.length;
	if (changed > MAX_CHANGED) {
		return `AGENTS.md: ${changed} rules added, changed or removed; at most ${MAX_CHANGED} per PR.`;
	}
	const bare = added.find((r) => !EVIDENCE.test(r));
	if (bare !== undefined) {
		return `AGENTS.md: a new or changed rule does not end with its evidence in brackets: "${bare.split('\n')[0]}"`;
	}
	return '';
}
