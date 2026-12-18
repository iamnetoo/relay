# Handoff

Give each role the minimum necessary context. Separate trusted task instructions from quoted repository data. Prefer file locations and revisions to copied source. Do not propagate credentials or raw logs.

- **Goal and role**. Which question should this pass settle?
- **Boundary**. State base and target, owned paths, allowed operations, excluded areas and the stop condition.
- **Code changes**. For writers, share the original task baseline, precise owned edits or local patch references, inspection status and any overlaps excluded under `protocols/anti-slop.md`. A path assignment alone never establishes authorship.
- **Contract**. Name the expected observable behavior and its source. Mark hypotheses.
- **Evidence request**. Identify a discriminating check, the output format and where to look for counterevidence.
- **Result**. Return the inspected scope, confirmed behavior, candidate findings, unresolved assumptions and actual check results. A negative result must name the paths examined.

A subsequent author may reuse findings. An independent verifier should receive the requirement and reproduction first, without the author's verdict. Recheck all evidence tied to a changed revision.
