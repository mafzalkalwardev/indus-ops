# Local model comparison

The Cloud model manifest was empty and the loopback Ollama benchmark returned connection refused. No Qwen tags, GGUF model runs, tokens per second, model RAM/VRAM, or real first-token latency were measured. The application exercised synthetic fixtures and the missing-model response.

`indus-ops/live/benchmark_models.py` provides a bounded benchmark for an isolated Ollama process on loopback. Point it only at a local port started for the rehearsal. Supply exact tags already in the local inventory. Each run uses synthetic records and runs nine fixture tasks covering health, assessments, planning, tool choice, approvals, troubleshooting, memory, coordination and Urdu.

```bash
python3 -B indus-ops/live/benchmark_models.py --port 11435 --repeat 3 --context 2048 qwen2.5:3b
```

The benchmark resolves the tag to the installed revision, distinguishes prior residency using Ollama's process inventory, and reports load time, client first-token and total latency, output throughput and prompt token count. It checks the JSON contract, known evidence IDs and the allowed read-only capability field. No model output invokes a tool. A resident process is a warm-state proxy. For repeatable cold percentiles use separate fresh isolated model processes and record the method.

For hardware comparison repeat the same fixture at 2048 and 4096 context with fixed seeds and identical revisions. Capture model-process peak RSS and GPU peak VRAM using the host sampler. Human-review factual claims and Urdu fluency on the approved host. The fixture's evidence-ID check verifies attribution structure, and factual grounding still requires checking the actual answer. [Hardware profiles](PERFORMANCE_PROFILES.md)
