# Migration

For any code changes follow `protocols/writer.md` from before the first edit through final verification.

1. Map producers, persisted states and deployed readers with `skills/impact/SKILL.md`. Identify mixed-version windows and irreversible effects.
2. Choose a compatibility sequence. Expand the readable shape, migrate producers, backfill with checkpointed retries, switch readers, and retire old forms only after consumer evidence. Omit steps when a simpler atomic transition is proven safe.
3. For implementation, start `protocols/anti-slop.md` before editing. Follow `principles/implementation/safe-repetition.md` and test the migration on disposable data.
4. Run the anti-slop inspection on the task's changes. Preserve required compatibility paths and retry guards. Verify an interrupted batch, a repeat, a rollback and a mixed-version read on the final code.
5. Provide rollout gates, counts to reconcile and the last reversible point. A code change does not authorize a live migration.
