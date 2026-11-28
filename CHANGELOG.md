# Changelog

All notable changes to `@cognivyn/notify` and its workspace packages are documented here.

## 0.2.0 (2026-11-29)

### Added

- WhatsApp document messages now carry a visible `filename` on Meta Cloud API and Fast2SMS payloads; Twilio includes the filename in the message body.
- `buildDocumentTemplate()` builds an approved template with a document header (link + filename), body variables and buttons.
- `Fast2SmsWhatsAppProvider` supports `mode: "simple"` for the Fast2SMS GET template API with deterministic pipe-separated variables and document filenames.
- `DeliveryResult.retryable` distinguishes permanent (4xx) from retryable (5xx/network) errors; channels use capped exponential backoff with jitter.
- Fast2SMS DLT SMS accepts an explicit `variableOrder` so `variables_values` no longer depends on object insertion order (default remains insertion order for compatibility).

## 0.1.1

- Initial published release with SMS, Email, WhatsApp and Push channels.
