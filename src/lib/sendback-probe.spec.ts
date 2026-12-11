// Deliberate failure for agent-runtime 7.2: proves the gate's send-back path.
import { expect, test } from 'vitest';

test('send-back probe', () => {
	expect(1).toBe(2);
});
