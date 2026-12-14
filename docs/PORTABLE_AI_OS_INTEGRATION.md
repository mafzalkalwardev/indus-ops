# Portable AI OS integration

`@indus/engine` owns portable hardware profiling, the model manifest, bundles and encrypted workspace intelligence. INDUS Ops supplies the authenticated hub and SQLite-backed operations. Scheduler and the specialists remain services deployed separately. A portable host chooses its own state directory and supplies bounded authorized tools, model runtimes and private assets.

```bash
npm ci
npm run typecheck --workspaces --if-present
npm run accept -w @indus/engine
```

Bind workspace IDs from trusted configuration or an authenticated request. Use the shared engine's export/restore path and keep matching key material in the owner's custody. Preserve scope, event correlation, provenance and idempotency when adapting the API. Reference approved model revisions and licenses from `indus-engine/models/manifest.json` and verify actual local artifacts before declaring a backend ready. The host is responsible for explicit approval of destructive or outbound actions. Mock and offline bundle tests ran on Linux x86-64. Windows, macOS and native ARM64 portability require separate acceptance. [Engine setup](ENGINE.md) · [Integration contracts](FINALIZATION_CONTRACTS.md)
