# Dependencies

Pinned in `package.json`, locked in `package-lock.json`.

| Package | Version | Role |
| --- | --- | --- |
| lit | 3.3.3 | Web component base (the only runtime dependency, bundled into the output) |
| vite | 8.3.8 | Dev server and production bundle |
| typescript | 7.0.2 | Typecheck (strict, `noUncheckedIndexedAccess`) |
| vitest | 5.1.1 | Unit tests |
| @playwright/test | 1.65.1 | Browser tests, using the installed Edge (`PW_CHANNEL=chrome` for Chrome) |
| @types/node | 26.6.6 | Types for the Playwright config only |

Built and tested with Node v24.11.1 and npm 11.6.2 on Windows 11. Node 24 was already installed; it is not
required for any reason beyond that. Any current Node LTS that supports these tools should work, but
only Node 24 was exercised.

Output: `dist/ha-power-measure.js`, about 120 kB (35 kB gzipped) at 0.6.0, one ES module, no runtime CDN, no
network calls other than Home Assistant's own WebSocket through `hass.callWS`.

## Examined but not used

`KipK/ha-better-history` at `4ce90f68def15b708f0179f4b891a7196c469a0f` (0.5.0, MIT). See DECISIONS.md D2.
No code from it is included, so no upstream license notice is carried.

## Home Assistant targets (to confirm live)

Core `2026.11.2` (the WebSocket greeting on 2026-11-19; the frontend version was not recorded). The card relies on
the WebSocket commands `history/history_during_period` (verified live through the card) and
`recorder/statistics_during_period` (numbers verified from the database, wire shape not yet; see VALIDATION.md).
Browser Mod 2.4.1 is installed on that instance (not used).
