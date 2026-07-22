# Developer usefulness evaluation protocol

Status: ready to run; no participant sessions have been completed.

The checked-in evidence store at [`catalog/user-evaluation.json`](../../catalog/user-evaluation.json) has status `not-run` and an empty `sessions` array. Automated API and task benchmarks are not substitutes for these sessions.

## Question

Can Python developers find, confirm, and apply unfamiliar Python APIs faster and with fewer documentation detours using AI Usage Yellowpage than their normal documentation workflow?

## Participants

Recruit 5–8 developers who have used Python for data, ML, or scientific work in the last three months. Include a mix of early-career and experienced developers. Do not recruit only contributors to this project.

## Method

Use a within-participant comparison. Alternate which workflow is used first to reduce order effects:

- Yellowpage workflow: the released application, starting on `/` with an empty query.
- Baseline workflow: the participant's normal documentation/search tools.

Ask participants to think aloud, but treat task time and completion as more important than commentary volume. Record the screen only with consent. Do not collect source code, credentials, or proprietary project data.

## Tasks

Use six tasks per participant, balanced between workflows and task types:

1. Find the pandas method that returns the first rows of a data frame and state what a negative argument does.
2. Find the PyTorch class used to batch and iterate over a dataset and identify the constructor parameter that controls batch size.
3. Find the Pillow method that resizes an image and identify how the target size is passed.
4. Produce runnable code that reads a CSV file into a pandas DataFrame.
5. Produce runnable code that loads a WAV file with librosa and identify both returned values.
6. Produce runnable code that saves and reloads PyTorch model weights.

Do not tell participants exact API names unless a task explicitly evaluates known-item lookup.

## Measures

For each task record:

- completion: correct, partially correct, or not completed;
- time from task reveal to correct confirmation;
- number of query reformulations;
- number of external page changes;
- whether the participant used API results, task recipes, filters, keyboard navigation, copy, saved/recent references, or the upstream link;
- confidence on a 1–5 scale immediately after the answer;
- one short explanation of what helped or blocked them.

After all tasks, ask which workflow they would choose for known-name lookup and which for task-language discovery. Ask what would prevent daily use.

## Success criteria

Treat this as directional evidence, not a statistically representative study. The product advances when:

- at least 80% of Yellowpage tasks are completed correctly;
- median Yellowpage completion time is lower than the participant's baseline;
- no critical accessibility or comprehension blocker repeats for two or more participants;
- at least half of participants choose Yellowpage for known-name lookup;
- at least half of participants choose Yellowpage for implementation-task discovery;
- every repeated ranking failure is added to the automated benchmark before release.

## Reporting

Report participant mix, task assignment order, raw completion counts, medians, observed failure patterns, and limitations. Do not publish names, employers, recordings, or quotes without explicit permission. Do not convert this protocol into claimed results until the sessions actually occur.

Store only the anonymous measures declared in `catalog/user-evaluation.json`. Use a project-assigned session ID; do not store names, email addresses, employers, credentials, proprietary code, or recording URLs in the repository.

GitHub search-feedback issues are a separate input. They can identify candidate regression queries, but they are not moderated sessions and must not be added to the real-user evidence store.
