---
name: dotwatcher-design
description: >-
  Project design system for DotWatcher — macOS Apple TV & System Settings native
  aesthetic built on Tauri + React + CSS Modules. Defines visual idea, OKLCH roles,
  SF Pro typography, floating translucent sidebar, full-bleed hero banners, and
  inset grouped settings tables.
---

# DotWatcher Design System (macOS Apple TV & System Settings Edition)

Native macOS desktop experience inspired directly by **Apple TV for macOS** (floating sidebar, full-bleed hero banner, borderless rounded artwork cards, inline full-bleed detail view with horizontal episode shelf) and **macOS System Settings** (centered header icon card + inset grouped rows).

## 1. Surfaces

- **Floating Translucent Sidebar (`240px`)**:
  - Detached inset card (`margin: 12px`, `border-radius: 16px`, `1px solid var(--border-glass)`) with macOS window traffic-light inset space, top search input pill (`Search`), primary navigation items with crisp SF-style stroke icons, active selection filled with solid Apple Blue (`--accent-primary`) and white text, `Library` section (`En Curso`, `Por Ver`, `Películas`, `Series`, `Anime`, `Completadas`, `Favoritas`), and bottom user profile pill (`Mi Perfil` avatar circle).
- **Home / Library View (Apple TV macOS style)**:
  - **Featured Hero Banner**: Full-bleed stage (`min-height: 380px`, `border-radius: 16px`) showing the active/featured work with rich atmospheric backdrop, bold title treatment, metadata strip (`Serie · Drama · Sci-Fi · 2022` + `4K` / `CC` badges), 2-line synopsis (`45ch–68ch`), primary white pill CTA (`▶ Continuar S02, E05` or `▶ Marcar vista`) and secondary circular glass button (`✓` / `★`).
  - **Continue Watching Shelf (`Continuar viendo ›`)**: Horizontal 16:9 landscape cards with bottom episode progress bar and quick `+1 EP` action pill.
  - **Browse / Library Grid**: Clean rounded poster cards (`aspect-ratio: 2 / 3`, `border-radius: 12px`) with subtle 1px inner specular border, bottom gradient title overlay, status/progress indicator, and smooth hover scale (`1.02`).
- **Inline Detail View (Apple TV Show/Movie Page)**:
  - Replaces the main stage inline (with top-left circular `<` back button) or opens seamlessly.
  - Full-bleed hero header with title, metadata line (`2023 · 46 min · ★ 9.0/10`), primary white pill CTA, favorite/status quick pills, season selector tabs (`Season 1`, `Season 2`), horizontal/grid 16:9 episode cards (`E01`, title, duration, check state), and inset grouped metadata/notes/tags below.
- **Settings View (macOS System Settings style)**:
  - Centered `680px` column.
  - Top hero header box (`border-radius: 12px`, centered 52×52 rounded-square icon badge, bold `Configuración` title, concise description).
  - **Inset Grouped List sections** (`border-radius: 10px`, `background: var(--surface-raised)`, `1px solid var(--border-subtle)`): horizontal rows separated by 1px hairline dividers, left 28×28 colored rounded-square icon + label, right-aligned controls (inputs, selects, segmented pills, action buttons).

## 2. Brand Gesture

**Apple TV Stage & System Settings Inset Rows**:
1. Media views use **full-bleed cinematic artwork** with a **high-contrast white pill primary button** (`background: var(--cta-pill-bg)`, `color: var(--cta-pill-text)`, `border-radius: 999px`) paired with a circular translucent glass icon button.
2. Utility/configuration views use **macOS System Settings inset grouped rows** with 28×28 colored squircle icons on the left and clean native controls on the right.

## 3. Color (OKLCH Token Roles)

All colors resolve through CSS variables in `src/styles/tokens.css`. Zero raw hex or inline RGB in component CSS Modules.

- **Dark theme (macOS Dark Mode — default)**:
  - `--surface-window`: `oklch(0.13 0.005 260)`
  - `--surface-sidebar`: `oklch(0.18 0.008 260)`
  - `--surface-canvas`: `oklch(0.15 0.006 260)`
  - `--surface-raised`: `oklch(0.21 0.008 260)`
  - `--surface-overlay`: `oklch(0.25 0.010 260)`
  - `--surface-sunken`: `oklch(0.12 0.005 260)`
  - `--text-primary`: `oklch(0.97 0.003 260)`
  - `--text-secondary`: `oklch(0.76 0.008 260)`
  - `--text-muted`: `oklch(0.62 0.008 260)`
  - `--border-subtle`: `oklch(0.28 0.008 260)`
  - `--border-control`: `oklch(0.52 0.012 260)`
  - `--border-strong`: `oklch(0.60 0.014 260)`
- **System Accents** (`cobalt` Apple Blue default, `amber`, `crimson`, `emerald`):
  - Active sidebar pill uses `--accent-fill` (`oklch(0.58 0.19 252)`) with white text (`oklch(0.99 0 0)`) for >4.6:1 contrast.

## 4. Type and Numbers

- `--font-sans`: `-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'SF Pro Text', 'Inter', system-ui, sans-serif`
- `--font-mono`: `'SF Mono', 'JetBrains Mono', ui-monospace, monospace`
- All typography uses clean Apple SF weights (`400`, `500`, `600`, `700`), `tabular-nums` for episode codes (`S1, E4`), durations (`46 min`), ratings (`9.5`), and stats.

## 5. Space, Shape, Depth

- Spacing scale: multiples of `4px` (`4, 8, 12, 16, 20, 24, 32, 40, 48, 64`).
- Radius scale:
  - `--radius-xl`: `16px` (floating sidebar & hero stage)
  - `--radius-lg`: `12px` (poster cards & System Settings header box)
  - `--radius-md`: `8px` (inset grouped rows & episode cards)
  - `--radius-sm`: `6px` (inputs, icon squircles)
  - `--radius-pill`: `999px` (Apple TV primary action pill & search field)
