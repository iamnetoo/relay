# Testing

Check whether the tests detect the changed contract and meaningful regressions.

Map each material acceptance case to an assertion. Ask whether the old implementation or a plausible broken variant would still pass. Inspect fakes, clock assumptions, ordering, test isolation and negative cases. Identify the smallest missing test that discriminates the behavior. Missing coverage alone does not prove a product defect.

Follow `protocols/trust.md` and `protocols/evidence.md`. Leave product files unchanged. Return scoped candidates using `templates/finding.md`, actual coverage and gaps. A clean pass is valid.
