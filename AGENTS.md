# Language

The person working on this repo reads Japanese. Use Japanese for everything said to them, and English for everything that lands in the repo or the app.

**Japanese**
- Chat replies, progress notes, summaries and recaps
- Questions and choices put to the person, including button labels and option text
- Explanations of what changed, why, and what is left

**English**
- Code, identifiers, code comments and test names
- Commit messages, release notes and pull request text
- UI strings in the app, log lines and error messages
- Docs and other files committed to the repo, including this one

When a reply mentions an English UI label, command or file name, keep it as written (`Check now`, `bun run release`) inside the Japanese sentence.

Keep to Japanese even when the last message was an English button label, a tool result, or an agent's report.

# Documentation first

`docs/` is an Open Knowledge Format (OKF v0.3) bundle; read the specs that touch your task before
changing code. A new feature or a change in behaviour starts with its spec in `docs/specs/`, agreed
before the code, and the work closes by marking it done — the flow is in
[docs/specs/documentation-driven-development.md](docs/specs/documentation-driven-development.md).
Write and validate the docs with the `okf-generate` skill (`.claude/skills/`); answer questions
from them with `okf-consume`. Small fixes that change no behaviour need no spec.

# Working in parallel

This repo is often worked on by several agents at once, each in a git worktree of its own. Keep the
merges cheap:

- Change only the files your task is about. When a change to a shared contract (`packages/protocol`,
  a store's shape, a component's props) is needed, make it on its own and commit it before the work
  that builds on it.
- Files every feature touches conflict most: `packages/protocol/src/*` and the translation files in
  `apps/desktop/src/i18n/ja/`. Add to them; never reorder or reformat what is already there.
- Add dependencies only when the task asks for them, in a commit of their own, so `bun.lock` changes
  in one place only.
- Commit on your own branch; do not merge, rebase or switch branches unless asked.
- While you work, run `bun run test:fast` in `packages/daemon`: it leaves out the files listed in
  `packages/daemon/slow-tests.txt` (real git and processes, minutes). A file goes into that list
  only with its reason on its line.
- Before you say the work is done, run what CI runs: `bun run typecheck`, then `bun test` in
  `packages/daemon`, `apps/desktop` and `packages/relay-contract`, and `bun run test` in `apps/relay`
  when you touched the relay. Run them in the foreground: in a Zomfy chat a background command does
  not wake you once your turn has ended.

# Checking what you changed

A change that shows on screen is checked on screen before you call it done: run a preview of the
app, look at the result in screenshots, and say what you checked and what you could not. How to run
and drive a preview is in [apps/desktop/VERIFYING.md](apps/desktop/VERIFYING.md); read it when your
change touches the UI.

Design for how people look at a screen, not for how a model reads it: show state with colour,
shape, position and motion, and keep text to content. The `human-first-ui` skill
(`.claude/skills/`) has the rules and the review checklist; use it for any UI change.

A change that restructures more than one module (a refactor, a split, a move, new boundaries) follows
the `structured-refactor` skill (`.claude/skills/`): map and measure first, let the person decide the
design in ADRs, encode the rules before moving code, and move in small, named, scripted steps.
The dependency rules and size budget run as `bun run arch:check` (in CI after typecheck); a failure
prints the fix. The rules, their baselines and how to lower them are in
[docs/refactor/rules.md](docs/refactor/rules.md).

# The architecture rules: why they exist, and why gaming them is the worst move

Zomfy is one long-lived app that agents will keep changing for years, mostly through many small
requests. That is exactly how it drifted into a pile of local fixes: each change was fine on its own,
and each one copied the shape of the code around it. Agents imitate what they see, so every change
either teaches the next agent a good pattern or a bad one. The rules in `bun run arch:check` (no import
cycles, one owner per piece of state, agents' SDKs only in adapters, features and contexts reached only
through their `index.ts`, no direct daemon calls from components, size budgets) are the accepted design
([docs/refactor/to-be/design.md](docs/refactor/to-be/design.md) and the `refactor-*` decisions in
`docs/decisions/`) made checkable, so the structure gets better with each change instead of worse.

The rules serve that goal; passing them is not the goal. Making the check green without meeting its
intent is worse than failing it: a failure is visible and gets fixed, while a dodge ships the damage
and hides it from review, and the next agent copies it. These are dodges, never do them:

- raising or regenerating a baseline (`bun run arch:baseline`) to let a new violation in;
- hiding a dependency so the graph can't see it: a callback or registry passed around at run time, a
  dynamic `import()`, a re-export or `export *` through an `index.ts`, a type-only import that is really
  a runtime need;
- moving code into `shared/`, `utils` or `protocol` only to get it past a boundary;
- splitting a file at an arbitrary line, squeezing lines together or deleting comments to fit a size
  budget;
- copying state into a second store, or syncing two stores in an effect, to avoid a store importing
  another;
- renaming or wrapping a call (an alias of `harnessRequest`, a `localStorage` wrapper outside the
  persistence module) so a pattern stops matching;
- adding an exception, an ignore comment or a lower severity without a reason the person agreed to.

When a rule stands in the way of the right change, stop and say so. Tell the person which rule, what
you were trying to do, and why the rule's intent and the change conflict (in a helper chat, through
`ask_requester`), and propose what should change: the code's design, the rule, or the ADR behind it.
Rules and baselines change only with the person's agreement, and baselines only ever go down. A
reported conflict is useful work; a quiet workaround is the one outcome that is never acceptable.

# Branches

The GitHub repository is `tsubasa-km/zomfy` (remote `github`); push and merge there with the
`tsubasa-km` account (`gh auth switch -u tsubasa-km`, and back to `zenk-t-suzuki` afterwards).

- `main` is what has been released. Nobody pushes to it: it changes only through a pull request
  from `development`, merged with a merge commit, which `bun run release` opens and merges.
- `development` is where finished work gathers. It takes only merges of topic branches, never
  commits of its own; it is never force-pushed or deleted.
- Every change starts on a topic branch from `development`: `feat/…`, `fix/…`, `chore/…` or
  `docs/…`, named for the change. Push it as you go, so no work lives only on one machine.
- A finished topic branch is merged into `development` with `git merge --no-ff`, so the merge
  commit keeps the branch's history together, after CI's checks pass on it. Push `development`,
  then delete the topic branch locally and on GitHub. A pull request into `development` merges
  the same way, and GitHub deletes its branch.
- Only merge commits are allowed on GitHub: squash and rebase merging are off.
