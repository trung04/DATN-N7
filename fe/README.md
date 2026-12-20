# Hành Trình Việt — Smart Travel Frontend

Ứng dụng React 19 + TypeScript cho đồ án hệ thống du lịch thông minh, giao diện tiếng Việt gồm 3 khu vực: khách du lịch, đối tác khách sạn và quản trị viên. Frontend kết nối trực tiếp tới backend API qua Axios (`VITE_API_BASE_URL`, mặc định `/api/v1`).

## Công nghệ và cài đặt

React 19, TypeScript strict, Vite, React Router, Tailwind CSS v4, Radix UI, Lucide, TanStack Query, Zustand, React Hook Form, Zod, Axios, Mapbox GL, Recharts, date-fns, Vitest, React Testing Library và Playwright.

```bash
npm ci
npm run dev
```

Sao chép `.env.example` thành `.env.local` trước khi chạy nếu cần tùy chỉnh `VITE_API_BASE_URL` hoặc `VITE_MAPBOX_ACCESS_TOKEN`. Truy cập địa chỉ do Vite in ra (mặc định `http://localhost:5173`).

## Kiểm tra

```bash
npm run lint
npm run typecheck
npm run test
npm run build
npx playwright install chromium
npm run test:e2e
```

## Cấu trúc

- `src/app`: router (code-splitting theo route), phân quyền, error boundary, bootstrap phiên đăng nhập và layout.
- `src/features`: màn hình theo nghiệp vụ (`admin`, `ai-assistant`, `auth`, `bookings`, `notifications`, `partner`, `public`, `reports`, `reviews`, `trips`).
- `src/services/api`: HTTP client (`http.ts`), API client (`client.ts`), DTO & interface (`types.ts`), mappers (`mappers.ts`), management options (`management-options.ts`).
- `src/services/query-keys.ts`: toàn bộ React Query keys tập trung theo domain.
- `src/stores`: Zustand stores (phiên đăng nhập, bản nháp lịch trình, khám phá).
- `src/hooks`, `src/lib`, `src/components`, `src/types`: hook, tiện ích, component dùng chung và kiểu domain.
- `e2e` và `*.test.ts(x)`: kiểm thử trình duyệt và nghiệp vụ.
- `docs`: luồng trang, hợp đồng API và tài liệu phân tích.

## Biến môi trường

| Biến | Mặc định | Mô tả |
| --- | --- | --- |
| `VITE_API_BASE_URL` | `/api/v1` | Đường dẫn gốc của backend API. |
| `VITE_MAPBOX_ACCESS_TOKEN` | _(trống)_ | Token Mapbox dự phòng phía trình duyệt (ưu tiên token từ backend `public-settings/map`). |
| `VITE_MAPBOX_ENABLED` | `true` | Bật/tắt các widget bản đồ Mapbox. |

> Không đặt secret trong biến `VITE_*` vì chúng được nhúng trực tiếp vào bundle trình duyệt.
