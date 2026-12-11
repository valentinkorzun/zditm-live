# i18n Specification

## Purpose

How zditm-live resolves UI text per locale: English is the base, Polish and Ukrainian ship beside
it, and a locale is added by adding translations only, without touching components. The
translations compile from pinned local code, with no network.

## Requirements

### Requirement: UI text comes from locale messages
All user-visible UI text SHALL come from per-locale message files; components SHALL NOT contain
hard-coded user-visible strings. Proper names (the app name, "ZDiTM Szczecin") are exempt.

#### Scenario: Changing a message changes the UI
- **WHEN** the English message for the tagline is changed
- **THEN** the home page shows the new tagline without any component change

### Requirement: English is the base locale
English (`en`) SHALL be the base locale. The shipped locales are `en`, `pl` and `uk`.

#### Scenario: First visit
- **WHEN** a user with no stored language preference opens the app
- **THEN** the UI is in the browser's preferred language if it is a shipped locale, otherwise in English

#### Scenario: Unsupported browser language
- **WHEN** the browser prefers a language the app does not ship (e.g. `de`)
- **THEN** the UI is in English

### Requirement: Page language is declared
The document SHALL declare the active locale in the `lang` attribute of the `<html>` element.

#### Scenario: English page
- **WHEN** the UI is in English
- **THEN** the `<html>` element has `lang="en"`

### Requirement: Translations build from pinned local code only
Compiling the translations SHALL use only code installed from the lockfile. It SHALL NOT download or run code from the network, and the inlang project settings SHALL name no remote module. The compiled output SHALL be the same with the network on or off.

#### Scenario: Build with no network
- **WHEN** the translations are compiled on a machine that cannot reach the internet
- **THEN** the compile succeeds and every message of every shipped locale is compiled

#### Scenario: Settings name a remote module
- **WHEN** the inlang project settings list a module or contain a URL
- **THEN** the test suite fails, so Verify fails and no such change can merge

#### Scenario: Same output as before
- **WHEN** the translations are compiled from unchanged messages
- **THEN** the generated message and runtime files are byte-identical to the output of the previous build setup
