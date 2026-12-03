# AGENTS.md

## Frontend architecture and implementation rules

This frontend (`fe/`) is a React 19 + TypeScript + Vite + Tailwind CSS v4 application using React Router, TanStack Query, Zustand, React Hook Form, Zod, and Mapbox GL. Follow these rules when adding or modifying code under `fe/src/`:

### Module layout and code-splitting

- **One route = one page file**: place each route page in its own file under `src/features/<domain>/pages/` (for example `features/auth/pages/*`, `features/public/pages/*`, `features/public/account/*`, `features/trips/pages/*`, `features/partner/partner-overview-page.tsx`).
- **Direct lazy imports**: point `React.lazy()` in `src/app/router.tsx` directly to the individual page file—never pull unrelated pages into a single route chunk through a shared barrel. Pass role/mode flags (such as `admin`) directly on `<Route element={<Page admin />} />` instead of anonymous wrapper functions inside `lazy()`.
- **Keep feature sub-modules focused**: split large pages into dedicated feature subfolders (`components/`, `explore/`, `map/`, `tray/`, `pages/`) rather than growing monolithic files.
- **Fast Refresh hygiene**: keep pure helpers, mappers, constants, and Zod schemas in `.ts` files (`auth-shared.ts`, `hotel-display.ts`, `explore-mappers.ts`, `tray-utils.ts`, `map-place-geojson.ts`). `.tsx` files must only export React components (`react-refresh/only-export-components`).
- **Naming**: use `kebab-case` for all new files and directories. Keep existing barrel files (`features/auth/pages.tsx`, `features/public/account.tsx`, `features/public/catalog.tsx`, `features/trips/trip-list-pages.tsx`, `features/trips/pages.tsx`, `features/partner/rooms.tsx`) as thin re-exports only for backward compatibility with tests and legacy imports.

### Reuse shared UI primitives and components first

Check existing shared building blocks before creating new UI or utility code:

- **UI primitives (`src/components/ui/`)**: `Button`, `Dialog`/`DialogContent`, `ConfirmDialog` (use for all delete/destructive confirmations instead of duplicating `<Dialog>` cancel/confirm footers), `DateField`, `Toast`.
- **Common layout & feedback (`src/components/common.tsx`)**: `PageHeader`, `Card`, `Badge`, `StatusBadge`, `Picture`, `EmptyState`, `LoadingState`, `ErrorState`, `FormField`, `DetailLink`, `Feedback`, `PasswordInput`.
- **Shared composite components (`src/components/shared/`)**:
  - `Brand` (`brand.tsx`) and `BackLink` (`back-link.tsx`)
  - `MetricCard` (`metric-card.tsx`) for dashboard KPI cards
  - `DescriptionList` / `InfoItem` (`description-list.tsx`) for detail key-value grids
  - `SortControl` (`sort-control.tsx`) for sort-field + asc/desc toggle pairs
  - `DataTable<T>` (`data-table.tsx`) for management tables with built-in loading, error, empty, and pagination states
  - `LocalFilePreview` (`local-file-preview.tsx`) for local `File` image previews with automatic `URL.revokeObjectURL` cleanup
- **Shared Mapbox helpers (`src/components/shared/map/`)**: `useMapboxSupport()`, `DEFAULT_VIETNAM_CENTER`, and `MapPoiHoverCard` for floating POI hover cards.
- **Image upload validation (`src/lib/file-validation.ts`)**: always use `IMAGE_MIME_TYPES`, `IMAGE_ACCEPT`, `MAX_IMAGE_BYTES`, `isValidImageFile`, `validateImageFile`, and `validateImageFiles` instead of duplicating MIME/5 MiB checks.
- **Styling (`src/styles.css`)**: use the Tailwind v4 `@theme` brand tokens (`--color-brand-navy`, `--color-brand-teal`, etc.). Style components directly on the component (e.g., `Card`), not by overriding Tailwind utility class chains or fragile DOM-child selectors in `styles.css`.

### Resilience, routing, and React Hooks invariants

- **Error boundaries**: `AppErrorBoundary` (`src/app/error-boundary.tsx`) wraps `RootShell`. Wrap heavy interactive widgets such as Mapbox maps or charts in `<AppErrorBoundary compact title="...">` so runtime errors stay isolated.
- **Router & layout**: never key `<main>` on `pathname` in `src/app/layouts.tsx`. Use React Router's `useLocation()` instead of global `window.location` when constructing `returnTo` redirects.
- **Effects**: do not call `setState` synchronously inside `useEffect` (`react-hooks/set-state-in-effect`); derive state during render or update state inside event/async callbacks.

### Data fetching, Query Keys, and HTTP transport

- **HTTP transport (`src/services/api/http.ts`)**: owns the Axios `httpClient`, single-flight 401 token refresh interceptor, `apiAssetUrl`, and `request<T>()` error normalization. Keep domain endpoints in `src/services/api/client.ts` (or domain-split modules).
- **Centralized Query Keys (`src/services/query-keys.ts`)**: add and reuse keys from `queryKeys` for `useQuery` and `queryClient.invalidateQueries` instead of hardcoding raw string arrays.
- **Shared hooks**: keep shared server-state queries in `src/hooks/data.ts`, and reuse `useSearchFilters` / `useSearchDraft` (`src/lib/use-search-filters.ts`) and `usePagination` (`src/lib/use-pagination.ts`) for URL-synced lists.

### Untouched legacy files guardrail

- Do not modify or delete `src/features/admin/pages.tsx`, `src/features/admin/dashboard.tsx`, or `src/features/partner/pages.tsx` unless explicitly requested.

### Verification before committing

Run from `fe/`:

```bash
npm run lint
npm run typecheck
npm run test
npm run build
```

- `npm run lint` must pass with 0 errors (unused interface-matching parameters may be prefixed with `_`).
- When verifying UI changes in the local Docker environment, rebuild only the frontend service: `docker compose up -d --build --no-deps frontend`.
