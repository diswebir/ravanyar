# Agent guide

## Product and safety constraints
- This repository is a multi-tenant SaaS for sensitive psychological assessment data.
- Never claim an assessment is diagnostic, clinically validated, or certain unless substantiated by licensed content, psychometric validation, and expert review.
- Do not add or reproduce NEO-PI-R/NEO-PI-3 or other proprietary test questions, answer keys, norm tables, or scoring content without verified rights. Keep a licensed-content import boundary.
- Use original demo content only when explicitly labeled non-standardized and non-diagnostic.
- Never promise browser-side anti-cheating is foolproof. Avoid covert webcam/microphone/screen monitoring.

## Engineering rules
- Every tenant-owned query and mutation must be scoped to an authenticated tenant; include cross-tenant denial tests.
- Do not place client names, health data, or raw invitation secrets in URLs, QR payloads, logs, or analytics.
- Store only hashed invitation tokens; support expiration, revocation, and single-use semantics.
- Add migrations and tests for schema and authorization changes. Keep secrets in environment/config outside the public web root.
- Preserve a cPanel/no-SSH installation path; document host prerequisites and avoid assuming shell access on the customer server.
- Keep outputs, examples, and UI in Persian RTL unless product decisions specify otherwise.
