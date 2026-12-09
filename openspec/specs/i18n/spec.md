# i18n Specification

## Purpose

How zditm-live resolves UI text per locale, so English ships first and Polish and Ukrainian can
be added later by adding translations only, without touching components.

## Requirements

### Requirement: UI text comes from locale messages
All user-visible UI text SHALL come from per-locale message files; components SHALL NOT contain
hard-coded user-visible strings. Proper names (the app name, "ZDiTM Szczecin") are exempt.

#### Scenario: Changing a message changes the UI
- **WHEN** the English message for the tagline is changed
- **THEN** the home page shows the new tagline without any component change

### Requirement: English is the base locale
English (`en`) SHALL be the base locale and, for now, the only shipped locale.

#### Scenario: First visit
- **WHEN** a user with no stored language preference opens the app
- **THEN** the UI is in English

#### Scenario: Unsupported browser language
- **WHEN** the browser prefers a language the app does not ship (e.g. `de`)
- **THEN** the UI is in English

### Requirement: Page language is declared
The document SHALL declare the active locale in the `lang` attribute of the `<html>` element.

#### Scenario: English page
- **WHEN** the UI is in English
- **THEN** the `<html>` element has `lang="en"`
