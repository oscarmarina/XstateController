# XState v6 + Lit Controllers

Integration of [XState v6](https://stately.ai/docs) with [Lit](https://lit.dev) through two Reactive Controllers in [`xstate-lit/`](./xstate-lit):

- **`UseMachine`** — for a component that **owns** a state machine: creates the actor, starts it on connect, stops it on disconnect (with `'restart'` or `'restore'` on reconnect), and exposes stable `trigger`, `can`, `check` and `on` helpers plus optional DOM `CustomEvent` dispatching (`dispatchEmitted`).
- **`UseSelector`** — for a component that **observes** an actor owned elsewhere (a module-level actor, a `@lit/context` provider, or a child actor passed as a property): never starts or stops the actor, and re-renders only when the selected slice changes.

## Documentation

- **[`xstate-lit/README.md`](./xstate-lit/README.md)** — full guide and API reference for `UseMachine` and `UseSelector`.
- **[`MIGRATION-v5-to-v6.md`](./MIGRATION-v5-to-v6.md)** — XState v5 → v6 migration notes and beta changelog (`6.0.0-beta.12`).

## Demos (`src/`)

- **Counter (`<xstate-counter>`)** — `UseMachine` with `reconnect: 'restore'`, dynamic timer deadlines, `can` / `check` rejection reasons and `dispatchEmitted`.
- **Feedback (`<xstate-feedback>`)** — multi-step form machine with typed payloads and transition rejections.
- **Plant (`<plant-dashboard>`)** — `UseSelector` observing a shared plant actor with high-frequency sensor readings, alarms (`on` emitted events) and dynamically spawned batch child actors.

[![Open in StackBlitz](https://developer.stackblitz.com/img/open_in_stackblitz.svg)](https://stackblitz.com/github/oscarmarina/XstateController?file=README.md)
