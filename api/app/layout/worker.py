"""The RQ worker class for Windows (Phase 8).

Windows has no fork() and no SIGALRM, so the worker must run jobs in its own process
(SimpleWorker) and use a timer, not a signal, for RQ's own job timeout. The real 60 s limit of a
layout job is enforced in app/layout/tasks.py by killing the solver's child process; RQ's timer
(job_timeout = 60 s + 900 s) is only a backstop; any-use jobs run up to about 6 minutes.

Start it from the api folder (Redis must be running):

    uv run rq worker --worker-class app.layout.worker.NaqshaWorker --url redis://localhost:6379 layout default

It also works on Linux and macOS.
"""
from rq.timeouts import TimerDeathPenalty
from rq.worker import SimpleWorker


class NaqshaWorker(SimpleWorker):
    death_penalty_class = TimerDeathPenalty
