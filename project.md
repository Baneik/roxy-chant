# NeoFetchSpy

NeoFetchSpy is a Manifest V3 browser extension that matches page `fetch` requests and rewrites
JSON or text responses with ordered, user-defined rules.

## Architecture

- `src/domain`: validated configuration, request matching, response transformations, and merge logic.
- `src/infrastructure`: browser storage, WebDAV transport, and extension messaging.
- `entrypoints`: WXT-managed background, content scripts, popup, and options UI.
- `src/ui`: reusable Preact components, state hooks, localization, and styles.
- `tests`: behavior-focused unit and integration tests.

The page hook runs in the MAIN world. A minimal isolated-world bridge filters rules for the current
page host and publishes only executable runtime data. UI-only metadata and WebDAV credentials never
enter the page world.

## Development Plan

- [x] Replace the hand-built Vite/esbuild pipeline with WXT.
- [x] Define the versioned configuration schema and pure rule engine.
- [x] Implement the MAIN-world fetch interceptor and isolated storage bridge.
- [x] Implement conflict-aware WebDAV synchronization.
- [x] Build the popup and full rule editor with Preact.
- [x] Verify types, tests, production builds, and browser layouts.

## Current Status

Version 1.0.0 is feature-complete. The production extension has been verified in a real headless
Chromium context, including a request issued by an inline page script at document startup. Legacy
configuration migration is intentionally out of scope.
