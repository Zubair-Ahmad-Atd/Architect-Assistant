"""Putting a layout job on the Redis queue (Phase 8, step 4)."""
from __future__ import annotations

import redis
from rq import Queue

from app.layout.settings import get_phase8_settings


def enqueue_layout(job_id: str) -> None:
    st = get_phase8_settings()
    conn = redis.Redis.from_url(st.redis_url, socket_timeout=2, socket_connect_timeout=2)
    q = Queue(st.layout_queue, connection=conn)
    q.enqueue("app.layout.tasks.run_layout", job_id,
              job_id=f"layout-{job_id}", job_timeout=int(st.layout_job_s) + 900,   # backstop only: tasks.py stops the job itself
              result_ttl=st.layout_result_ttl_s, failure_ttl=st.layout_result_ttl_s,
              description=f"layout {job_id}")
