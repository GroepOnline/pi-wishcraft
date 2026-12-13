# Branch cleanup dossier — 2026-12-13

This dossier records the content comparison required before deleting old branches.
It is evidence for cleanup decisions, not authorization to delete anything.

## Method

Compared each remote branch head with live `main`
(`c6892a48d7c4f7bda8999ad9e679177d3b3b9901`) using merge-base, ahead/behind
counts, `git cherry`, commit subjects, and the files changed from the merge base.
A patch being absent from `git cherry` is not treated as proof of redundancy for
squash-merged or merge-commit branches.

## Results

| Branch | Live head | Relation to `main` | Cleanup interpretation |
| --- | --- | --- | --- |
| `fix/openscale-cache-circuit-breaker` | `1b3ad5e803024bf86b40b7ef2030a64bce191861` | 1 ahead / 2 behind | Contains one unique cache-guard patch from closed draft PR #216. Do not delete silently: either revive that isolated patch in a fresh `main`-based PR after owner review or explicitly reject it as superseded. |
| `capy/session-cinema` | `84195150266cc75db3122f50300e5c2ae83c17f1` | 4 ahead / 107 behind | Contains three unique patches from closed unmerged stacked PR #198, including cinema review fixes. Do not delete as routine cleanup; salvage only through a fresh `main`-based branch if the cinema reel is still wanted. |
| `capy/signature-surfaces` | `e19bec7eeb5d674204c882f072286057e439fece` | 1 ahead / 120 behind | Contains the unique patch from closed unmerged PR #197 and was the base of #198. Do not delete while #198 remains potentially salvageable; if the hearth/signature surface is rejected, close it out deliberately. |
| `feat/pi-host-rpc-activation` | `add3cbe466b9eaeed5e1481fbe60fa4c182dc9c0` | 1 ahead / 246 behind | The head is a merge commit whose first parent is already covered by `main`, but the merge introduced additional conflict-resolution/status-wake changes. There is no patch-equivalence proof; owner review is required before deletion. |
| `feat/motion-accessibility-hardening` | remote branch already deleted | stale local checkout only | Most motion/accessibility content landed through squashed PR #215. The later dirty customization work was safeguarded separately and migrated to PR #219. The stale checkout must not be reused as a base. |

## Decision

No branch deletion was performed. None of the four live remote branches is proven
fully redundant by exact patch or tree comparison. Delete a branch only after a
per-branch owner decision; otherwise salvage the desired isolated patch on a
fresh `main`-based branch.

The raw machine-readable comparison is kept in the local recovery evidence as
`branch-cleanup-dossier-2026-12-13.json` under the pi-wishcraft recovery state.
