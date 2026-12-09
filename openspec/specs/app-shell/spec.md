# app-shell Specification

## Purpose

The installable, offline-capable shell of zditm-live: the home page every feature hangs off,
the PWA metadata that lets a phone install it, and the credit to ZDiTM Szczecin as data source.

## Requirements

### Requirement: Home page
The app SHALL serve a home page at `/` that shows the app name and a one-line tagline, both
taken from the UI messages of the active locale.

#### Scenario: Opening the app
- **WHEN** a user opens `/`
- **THEN** the page shows the app name "zditm-live" as its main heading
- **AND** the page shows the tagline for the active locale

### Requirement: Data source attribution
Every page SHALL show that the data comes from ZDiTM Szczecin, with a link to the ZDiTM
developer page.

#### Scenario: Attribution on the home page
- **WHEN** a user opens `/`
- **THEN** the page footer names "ZDiTM Szczecin" as the data source
- **AND** the name links to `https://www.zditm.szczecin.pl/en/zditm/for-developers`

### Requirement: Static build
The app SHALL build to static files only, so it can be served by a static host without a
server runtime.

#### Scenario: Production build output
- **WHEN** the production build runs
- **THEN** the output directory contains a prerendered `index.html` for `/`
- **AND** the build needs no server-side code to serve it

### Requirement: Installable PWA
The app SHALL publish a web app manifest that lets browsers offer to install it.

#### Scenario: Manifest content
- **WHEN** the production build runs
- **THEN** the output contains a web app manifest linked from `index.html`
- **AND** the manifest has a name, a short name, `start_url` `/`, `display` `standalone`,
  a theme colour, and icons of at least 192×192 and 512×512 pixels, one of them maskable

### Requirement: Offline app shell
The app SHALL register a service worker that precaches the app shell, so the home page opens
without a network connection after the first visit.

#### Scenario: Service worker precaches the shell
- **WHEN** the production build runs
- **THEN** the output contains a service worker whose precache list includes `index.html`
  and the app's JavaScript and CSS assets

#### Scenario: Service worker is never served stale
- **WHEN** the static host serves the service worker file
- **THEN** the response tells browsers not to cache it (`Cache-Control: no-cache`)
