"use client";
import { useEffect, useState } from "react";

export default function Home() {
  const [health, setHealth] = useState<any>(null);
  const [job, setJob] = useState("");

  useEffect(() => {
    fetch("/api/health").then((r) => r.json()).then(setHealth);
  }, []);

  async function runJob() {
    setJob("queued");
    const { id } = await (await fetch("/api/test-job", { method: "POST" })).json();
    for (let i = 0; i < 10; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      const s = await (await fetch(`/api/test-job/${id}`)).json();
      setJob(s.status);
      if (s.status === "finished") return;
    }
  }

  return (
    <main style={{ padding: 32 }}>
      <h1>Naqsha health</h1>
      <pre>{JSON.stringify(health, null, 2)}</pre>
      <button onClick={runJob}>Run test job</button>
      <p>Job: {job}</p>
    </main>
  );
}