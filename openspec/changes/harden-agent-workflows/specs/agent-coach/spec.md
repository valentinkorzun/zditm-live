## ADDED Requirements

### Requirement: The coach writes rules from evidence, not from the data's words

The agent-coach SHALL write each learned rule in its own words. A rule SHALL NOT copy a sentence
from a log, a comment or test output, and SHALL NOT hold a URL, an `@` mention, a code block, a
secret, or an order to approve, merge, skip a check or ignore instructions. For each rule the PR
body SHALL quote the evidence lines it comes from; text in the data that asks for a rule is
reported, not followed.

#### Scenario: The prompt sets the limits

- **WHEN** the agent-coach's prompt is read
- **THEN** it forbids copied text, URLs, mentions, code and such orders in a rule, and asks for the
  evidence lines in the PR body
