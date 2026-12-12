## ADDED Requirements

### Requirement: An agent starts only while the quota can carry it

Every agentic workflow that runs on z.ai SHALL read the account's quota before its agent job and
SHALL skip the run when the used share of its fullest limit is at or above that workflow's limit:
issue-worker 80, PR reviewer 90, CI doctor 70, agent-coach 60. The quota limits are the answer's
entries of type `CREDIT_LIMIT` or `TOKENS_LIMIT` (z.ai renamed the type by 2026-12-12; the answer
holds a 5-hour and a weekly limit without saying which is which). A skipped run SHALL say so in a
notice with the used share, the number of limits read, the limit, the UTC reset date and time
(`resets Sat 2026-12-12 15:52 UTC`), and, when the reset is ahead, which limit it likely is: up to
5 hours away the 5-hour limit, more the weekly one; a run that goes on SHALL log the same. When the
quota cannot be read, or the answer holds no limit of a known type, the run SHALL go on and SHALL
show a warning that names the limit types the answer held (types only). The z.ai key SHALL reach
the check only through an environment variable.

#### Scenario: The quota is used up to the worker's limit

- **WHEN** the issue-worker starts and z.ai reports 80% of its fullest quota limit used
- **THEN** no agent job runs, and the run shows a notice with 80%, the limit 80% and the reset time

#### Scenario: z.ai answers the newer limit type

- **WHEN** the answer holds two `CREDIT_LIMIT` entries, 0% and 59% used, and no `TOKENS_LIMIT`
- **THEN** the check reads 59% from the fuller one, and the issue-worker (limit 80) runs

#### Scenario: The fullest limit resets days away

- **WHEN** at 03:08 UTC on Saturday 2026-12-12 the fullest limit is 71% used and resets on Sunday
  2026-12-13 at 14:35 UTC
- **THEN** the worker's log says `likely the weekly limit, resets Sun 2026-12-13 14:35 UTC`

#### Scenario: The reviewer still runs where the worker would not

- **WHEN** the PR reviewer starts and z.ai reports 85% used
- **THEN** the review runs, because the reviewer's limit is 90

#### Scenario: z.ai does not answer

- **WHEN** the quota request fails or its answer has no limit of a known type
- **THEN** the run goes on as if there were no check, with a warning that names the limit types the
  answer held, so a format change shows in the run summary

#### Scenario: Both pre-activation checks must pass

- **WHEN** the issue-worker is dispatched for an issue that is open and labelled `agent`, but the
  quota is at the worker's limit
- **THEN** the run is skipped

### Requirement: The gate never holds the z.ai key

The Agent PR gate SHALL NOT receive the z.ai key or any secret other than the ones it had before
this change. It SHALL learn about the quota only from GitHub facts of the agent runs: the quota
step's notice and the agent job's log.

#### Scenario: Someone adds the key to the gate workflow

- **WHEN** `agent-pr-gate.yml` references `secrets.ANTHROPIC_API_KEY` or any new secret
- **THEN** the tests fail

### Requirement: The gate knows when a stopped run's quota resets

For an agent run that the quota stopped, the gate SHALL take the reset time from the run itself: the
quota step's notice (`resets Sat 2026-12-12 15:52 UTC`, that instant, stale when it had already
passed when the run ended; or the older `resets at HH:MM UTC`, the first such time at or after the
run ended, and only when that is within 5 hours of the end), or the z.ai 429 text in the agent log (`Your limit will
reset at YYYY-MM-DD HH:MM:SS`, which is z.ai time, UTC+8). When neither gives a time, the gate SHALL
use 5 hours after the run ended. The gate SHALL act on the run again 25 minutes after that time. A
stale notice gives no time; then, without a 429 time, the gate SHALL act again 30 minutes after the
run ended.

#### Scenario: The 429 of run 48799868941

- **WHEN** the agent log says `Your limit will reset at 2026-12-11 22:45:30`
- **THEN** the gate's reset time is 2026-12-11 14:45:30 UTC, and it acts again after 15:10:30 UTC

#### Scenario: A skipped run's notice

- **WHEN** a run that ended at 23:50 UTC says `resets at 02:10 UTC`
- **THEN** the gate's reset time is 02:10 UTC on the next day, and it acts again after 02:35 UTC

#### Scenario: A dated notice of the weekly limit

- **WHEN** a run that ended at 03:10 UTC on 2026-12-12 says `resets Thu 2026-12-17 09:33 UTC`
- **THEN** the gate's reset time is that instant, and it acts again after 09:58 UTC on 2026-12-17

#### Scenario: A stale notice

- **WHEN** a run that ended at 14:50 UTC says `resets at 14:45 UTC`, because the quota reading lags
  a reset
- **THEN** the gate acts again after 15:20 UTC, 30 minutes after the run ended

#### Scenario: No reset time in the run

- **WHEN** a run died on a 429 whose text has no reset time
- **THEN** the gate acts again 5 hours and 25 minutes after the run ended

### Requirement: A reviewer run skipped by the quota is not a review try

PR reviewer runs SHALL carry the PR number and the head commit in their run name. For an agent PR's
head, the gate SHALL count as review tries its own dispatch markers for that head, minus the
reviewer runs for that PR and head that the gate's token started and that the quota step skipped.
While the newest such skipped run's reset time plus 25 minutes is ahead, the gate SHALL wait where
it would dispatch the reviewer, and the wait SHALL name that time. The next dispatch's marker SHALL
say that the previous run was skipped by the z.ai quota.

#### Scenario: The quota skips the first review

- **WHEN** the gate dispatched the reviewer for a head once, that run was skipped by the quota with
  `resets at 14:45 UTC`, and it is 15:05 UTC
- **THEN** the gate counts no try for that head and waits until 15:10 UTC

#### Scenario: After the reset

- **WHEN** it is 15:11 UTC in the same case
- **THEN** the gate dispatches the reviewer, that dispatch is try 1, and its marker says the
  previous run was skipped by the z.ai quota

#### Scenario: A reviewer run the owner started by hand

- **WHEN** a reviewer run for the head was started by the owner, not the gate, and was skipped
- **THEN** it does not change the gate's try count

### Requirement: The gate starts an issue again after the quota stopped its run

Issue-worker runs SHALL carry the number of their issue in the run name. On each pass the gate SHALL
re-run one issue-worker run when all of these hold:

- the run is the newest issue-worker run for an open issue labelled `agent`, and no open agent pull
  request closes that issue;
- no issue-worker run is queued or in progress;
- the run was skipped by the quota check, or its agent job failed on a z.ai 429 answer;
- no agent pull request names that run in its gh-aw footer;
- the run has had fewer than 3 attempts;
- the run's reset time plus 25 minutes has passed (for a stale notice, 30 minutes after the run).

When several runs qualify, the one for the oldest issue SHALL go first. The issue-worker SHALL wake
the gate when it ends. A re-run uses the first run's commit and workflow file, not later changes.

#### Scenario: The quota resets after a run died on 429

- **WHEN** the newest run for issue #14 died on 429 [1308] with no PR, it is attempt 1, nothing else
  runs, and its reset time 14:45:30 UTC plus 25 minutes has passed
- **THEN** the gate re-runs that run, and the re-run checks the issue and the quota again before its
  agent starts

#### Scenario: Before the reset time

- **WHEN** the newest run for an issue was skipped by the quota check with `resets at 14:45 UTC`
  and it is 15:05 UTC
- **THEN** the gate re-runs nothing

#### Scenario: Three attempts were spent

- **WHEN** the newest run for an issue is on attempt 3 and died on 429 again
- **THEN** the gate re-runs nothing for that issue

#### Scenario: The run failed for another reason

- **WHEN** the newest run for an issue failed on something other than a z.ai 429, or was skipped by
  the issue check
- **THEN** the gate re-runs nothing; the owner sees the failure
