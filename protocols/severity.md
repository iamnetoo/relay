# Severity and confidence

Assess realistic reach, reversibility, user impact and affected population. Tie the rating to a concrete failure scenario.

| Severity | Anchor |
| --- | --- |
| P0 | Reachable catastrophic loss, broad outage or severe exposure requiring immediate containment |
| P1 | Serious incorrect behavior, cross-boundary access, financial error or unavailable core operation |
| P2 | Meaningful but bounded functional regression, performance cost or contract break with a workaround |
| P3 | Low-impact defect with a concrete user or maintainer consequence |
| Suggestion | Optional design, clarity or test improvement without a demonstrated defect |

Confidence is **high** when all premises are directly verified, **medium** when the trace is supported but depends on a named environment constraint, **low** when a premise is unverified. Low confidence belongs in open risks. Do not turn confidence into severity, count votes, or use a severity to compensate for missing evidence.
