# Queue events

Only a newer event can change a job. Completed jobs are final even when a
later delivery has a larger sequence. For an ignored event, preserve the
existing object. Retain other job fields when applying an event.
