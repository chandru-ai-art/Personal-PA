# Personal PA 2.0 — Design System Specification

## 1. Visual Direction
**Architectural Slate** — A calm, precision-engineered productivity workspace inspired by Linear, Notion Calendar, Things 3, and Material Design 3. Matte surfaces, crisp 1px hairlines, 4-tier text hierarchy, self-hosted `Fira Sans` + `Fira Code`, and tabular numerals (`tabular-nums`).

## 2. Three-Layer Token Architecture
- **Primitives & Accents**: `css/variables.css`
- **Light Theme (`data-theme="light"`)**: `css/light-theme.css` (`#F6F7F9` canvas, `#FFFFFF` surface, `#EFF1F5` inset inputs)
- **Dark Theme (`data-theme="dark"`)**: `css/dark-theme.css` (`#0C0F14` canvas, `#141922` surface, `#1E2636` elevated, `#0B0E14` inset inputs)
- **Accents (`data-accent`)**: `teal` (default), `blue`, `indigo`, `emerald`, `violet`, `rose`, `amber` — each with contrast-verified `--accent-contrast` foregrounds in both Light and Dark themes (>= 4.70:1).

## 3. Typography
- **UI Sans**: `Fira Sans` (400, 500, 600, 700) self-hosted in `assets/fonts/`
- **Data / Timecode Mono**: `Fira Code` (400, 600) self-hosted in `assets/fonts/`
- **Scale**: `2xs` (11px), `xs` (12px), `sm` (14px), `base` (15px), `md` (16px), `lg` (18px), `xl` (22px), `2xl` (28px).
- **Mobile Input Floor**: `16px` minimum on `@media (pointer: coarse)` / `<=768px` to prevent mobile browser zoom.

## 4. Layout & Navigation
- **Desktop (`>=1024px`)**: `248px` collapsible left sidebar (13 streamlined items, Settings always visible) + `60px` topbar (`Ctrl K` search, Sync pill, Quick Add, Theme, Notifications, Account).
- **Tablet (`768px–1023px`)**: `68px` left navigation rail (expandable drawer) + 2-column adaptive grids.
- **Mobile (`320px–767px`)**: `56px` + `env(safe-area-inset-top)` Android-style Top App Bar (4 touch-safe controls), `64px` + `env(safe-area-inset-bottom)` 5-item Bottom Nav (`Dashboard`, `Tasks`, `Timetable`, `Calendar`, `More` app-launcher sheet), and context-aware `56×56px` FAB.
- **Touch Targets**: `>=44×44px` on all mobile interactive elements (`48×48dp` primary nav & FAB).
