# Personal Management Application

A cross-platform (iOS, Android and web) personal organiser built with Expo and React Native. It brings three everyday areas into one app:

- **Tasks** – projects and tasks with list, board, calendar, timeline and dashboard views, shared projects with invitations, reminders, and optional Gemini AI for quick capture, smart scheduling and subtask suggestions.
- **Money** – accounts, transactions, recurring bills, a 30-day cash-flow forecast, a debt repayment planner, investments and net worth, a monthly dashboard with PDF export, and AI receipt scanning.
- **Health** – meal, exercise, sleep and weight logging, goals and progress charts, workout videos and an AI health coach.

It also includes email sign-in with biometric unlock, light and dark mode, English and Chinese, and a desktop layout for wide screens.

## Tech stack

Expo · React Native · TypeScript · React Navigation · Firebase Authentication and Firestore · Gemini API · react-native-rapi-ui

## Getting started

```bash
npm install
cp .env.example .env   # then fill in your own keys
npx expo start
```

Press `w` for web, or scan the QR code with Expo Go.

## Architecture

```mermaid
flowchart TD
    App["App.tsx<br/>Theme, prefs, auth providers"]
    Nav["src/navigation<br/>index · AuthStack · MainStack · MainTabs · tabTransitions"]

    subgraph Screens["src/screens"]
        direction TB
        subgraph Core[" "]
            direction LR
            Auth["auth/<br/>Sign-in screens"]
            Top["Top-level<br/>Home, Account, Settings"]
            Utils["utils/<br/>Loading"]
        end
        subgraph Modules[" "]
            direction LR
            Task["TaskManagement<br/>screens · views · components<br/>data · engines · hooks<br/>types · index.ts"]
            Money["MoneyManagement<br/>screens · components<br/>data · engines<br/>types · index.ts"]
            Health["HealthFitness<br/>screens · components<br/>data · engines · hooks<br/>types · index.ts"]
        end
    end

    subgraph Shared["Shared (src/)"]
        direction LR
        Components[components]
        Provider[provider]
        Theme[theme]
        I18n[i18n]
        Notifications[notifications]
        Config[config]
        Types[types]
        Hooks["hooks<br/>useLatestRef"]
        SharedUtils["utils<br/>showMessage · text"]
    end

    App --> Nav --> Screens --> Shared
```

## Project structure

```
App.tsx              Providers and navigation entry
src/navigation       Auth stack, main stack and bottom tabs
src/screens          Auth, top-level screens and the three modules
  TaskManagement     screens, views, components, data, engines, hooks, types
  MoneyManagement    screens, components, data, engines, types
  HealthFitness      screens, components, data, engines, hooks, types
src/components       Shared UI (tab bar, module switcher, desktop shell)
src/provider         Auth and app preferences
src/theme, src/i18n  Colours and translations
src/notifications    Shared notification helper
src/config           Firebase and Gemini setup
src/hooks            Shared React hooks (useLatestRef: latest value for handlers/listeners)
src/utils            Shared helpers: showMessage (cross-platform popup), text (escapeHtml, initialsFromName)
```

In each module, `data/` holds Firestore and storage access, `engines/` holds pure logic, and `hooks/` holds React hooks only. Code used by more than one module goes in `src/hooks` or `src/utils` instead of being copied (`src/screens/utils` holds only the shared Loading screen). Money and Health load data through a provider in `data/`; Tasks screens call the `data/` helpers directly.
