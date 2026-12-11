## ADDED Requirements

### Requirement: An agent starts only while the quota can carry it

Every agentic workflow that runs on z.ai SHALL read the account's 5-hour quota before its agent job
and SHALL skip the run when the used share is at or above that workflow's limit: issue-worker 80,
PR reviewer 90, CI doctor 70, agent-coach 60. A skipped run SHALL say so in a notice with the used
share, the limit and the UTC reset time. When the quota cannot be read, or the answer holds no
token limit, the run SHALL go on. The z.ai key SHALL reach the check only through an environment
variable.

#### Scenario: The quota is used up to the worker's limit

- **WHEN** the issue-worker starts and z.ai reports 80% of the 5-hour quota used
- **THEN** no agent job runs, and the run shows a notice with 80%, the limit 80% and the reset time

#### Scenario: The reviewer still runs where the worker would not

- **WHEN** the PR reviewer starts and z.ai reports 85% used
- **THEN** the review runs, because the reviewer's limit is 90

#### Scenario: z.ai does not answer

- **WHEN** the quota request fails or its answer has no token limit
- **THEN** the run goes on as if there were no check

#### Scenario: Both pre-activation checks must pass

- **WHEN** the issue-worker is dispatched for an issue that is open and labelled `agent`, but the
  quota is at the worker's limit
- **THEN** the run is skipped

### Requirement: The gate holds the reviewer during a quota hole

The Agent PR gate SHALL read the same quota. Where it would dispatch the PR reviewer, it SHALL wait
instead while the used share is at or above the reviewer's limit, and the wait SHALL name the share
and the reset time. A wait for the quota SHALL NOT count as a review try. When the quota cannot be
read, the gate SHALL dispatch as before.

#### Scenario: A PR is ready for review in a quota hole

- **WHEN** Verify passed on an agent PR's head, no verdict exists, and z.ai reports 95% used
- **THEN** the gate dispatches no reviewer, posts no try marker, and logs that it waits for the
  quota

### Requirement: The gate starts an issue again after the quota stopped its run

Issue-worker runs SHALL carry the number of their issue in the run name. On each pass the gate SHALL
re-run one issue-worker run when all of these hold:

- the run is the newest issue-worker run for an open issue labelled `agent`, and no open agent pull
  request closes that issue;
- no issue-worker run is queued or in progress;
- the run was skipped by the quota check, or its agent job failed on a z.ai 429 answer;
- no agent pull request names that run in its gh-aw footer;
- the run has had fewer than 3 attempts;
- the gate reads the quota, and it is below the worker's limit.

When several runs qualify, the one for the oldest issue SHALL go first. The issue-worker SHALL wake
the gate when it ends.

#### Scenario: The quota resets after a run died on 429

- **WHEN** the newest run for issue #14 died on 429 [1308] with no PR, it is attempt 1, nothing else
  runs, and z.ai now reports 10% used
- **THEN** the gate re-runs that run, and the re-run checks the issue and the quota again before its
  agent starts

#### Scenario: The quota is still full

- **WHEN** the newest run for an issue was skipped by the quota check and z.ai still reports 85%
- **THEN** the gate re-runs nothing

#### Scenario: Three attempts were spent

- **WHEN** the newest run for an issue is on attempt 3 and died on 429 again
- **THEN** the gate re-runs nothing for that issue

#### Scenario: The run failed for another reason

- **WHEN** the newest run for an issue failed on something other than a z.ai 429, or was skipped by
  the issue check
- **THEN** the gate re-runs nothing; the owner sees the failure
