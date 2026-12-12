---
version: alpha
name: Feed Mill
description: Visual system for the production operations dashboard demo.
colors:
  primary: "#237A57"
  primary-hover: "#195E42"
  canvas: "#F3F6F2"
  surface: "#FFFFFF"
  surface-soft: "#F8FAF8"
  text: "#1D2B24"
  muted: "#617168"
  border: "#DCE5DD"
  success: "#236343"
  success-soft: "#E8F4EC"
  warning: "#805100"
  warning-soft: "#FFF3D6"
  danger: "#B42318"
  danger-soft: "#FFF0ED"
  on-primary: "#FFFFFF"
typography:
  display:
    fontFamily: Inter, ui-sans-serif, system-ui, sans-serif
    fontSize: 2.35rem
    fontWeight: 760
    lineHeight: 1.1
    letterSpacing: -0.045em
  heading:
    fontFamily: Inter, ui-sans-serif, system-ui, sans-serif
    fontSize: 1.15rem
    fontWeight: 720
    lineHeight: 1.35
  body:
    fontFamily: Inter, ui-sans-serif, system-ui, sans-serif
    fontSize: 0.9375rem
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: Inter, ui-sans-serif, system-ui, sans-serif
    fontSize: 0.75rem
    fontWeight: 700
    lineHeight: 1.4
rounded:
  sm: 8px
  md: 12px
  lg: 16px
  pill: 999px
spacing:
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 32px
motion:
  state-change:
    duration: 140ms
    timingFunction: ease
components:
  page-canvas:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.text}"
  surface-subtle:
    backgroundColor: "{colors.surface-soft}"
    textColor: "{colors.text}"
    rounded: "{rounded.md}"
    padding: 12px
  text-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.muted}"
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.sm}"
    padding: 12px
    height: 44px
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.sm}"
    padding: 12px
    height: 44px
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.sm}"
    padding: 12px
    height: 44px
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.lg}"
    padding: 20px
  status-normal:
    backgroundColor: "{colors.success-soft}"
    textColor: "{colors.success}"
    rounded: "{rounded.pill}"
    padding: 8px
  status-warning:
    backgroundColor: "{colors.warning-soft}"
    textColor: "{colors.warning}"
    rounded: "{rounded.pill}"
    padding: 8px
  status-alarm:
    backgroundColor: "{colors.danger-soft}"
    textColor: "{colors.danger}"
    rounded: "{rounded.pill}"
    padding: 8px
---

## Overview

The dashboard should communicate operational control and support quick scanning. Use a calm canvas, strong contrast, and green as the production accent. Sensor readings, alarms, and batch actions are the primary content.

## Colors

Use `canvas` for the page background and `surface` for panels. `primary` identifies forward actions and normal operating states. Reserve `warning` for phases that need a decision and `danger` for alarm conditions. State must remain clear without relying on color alone.

## Typography

Use the system font stack for a fast, legible interface. Reserve display sizing for the plant name. Use large tabular numerals for readings and short, high-contrast labels for supporting information.

## Layout

Keep the content within an approximately 80rem reading width. On desktop, place sensors and alarms in two columns, with batches spanning the full width below. On narrow screens, stack the panels and make batch form controls full width. Interactive controls should be at least 44px tall.

## Elevation & Depth

Use soft borders and small shadows to separate panels from the page background. Batch cards should have less elevation than the main panels to preserve hierarchy.

## Shapes

Use 16px corners for panels, 12px for cards and controls, and pill shapes only for compact status labels. Avoid oversized rounded corners on large content areas.

## Motion & Micro-interaction

Limit transitions to color, borders, and indicator width, at around 140ms. Respect `prefers-reduced-motion`. Sensor changes should update their reading and state without shifting the rest of the panel.

## Voice & Content Strategy

The demo interface uses clear, concise English. Keep formula names as product names. Express each state with text as well as color, and use direct action verbs: start, release, hold, rework, discard, and acknowledge.

## Components

- **Sensors:** Show value, unit, status, and threshold. The indicator updates with each reading and exposes its value through `role="meter"`.
- **Alarms:** Place the acknowledge action beside its message. An acknowledged alarm remains visible while its condition is active.
- **Batches:** Show formula, phase, progress, and only the actions accepted by the current phase.
- **Buttons:** Use `button-primary` to advance or confirm and `button-secondary` for supporting actions. Every variant has a visible keyboard focus state.
- **Statuses:** `status-normal`, `status-warning`, and `status-alarm` always include a text label and a sufficiently contrasting visual treatment.

## Do's and Don'ts

- Keep sensors and alarms above the batch list.
- Use the same tokens in the page and encapsulated Lit components.
- Align readings with tabular numerals to make comparisons easier.
- Do not use color as the only status cue.
- Keep demo render counters from becoming the visual focus of the page.
- Do not hide keyboard focus or threshold information.
