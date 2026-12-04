# DATN-N7 — bàn giao nhánh dev-v2

Đây là bản chụp code tích hợp frontend, backend và AI-service hiện tại.
Bộ 10 tool nghiệp vụ đã được bổ sung; xem `ai/NATIVE_TOOL_CALLING.md` để nối và kiểm tra phạm vi hỗ trợ.

## Bản cập nhật chatbot và thao tác nhanh

- Bổ sung tool quản lý bản nháp, tra cứu và so sánh địa điểm; kiểm tra quyền, phiên bản và đề xuất đang chờ.
- Sửa giữ ngữ cảnh, ưu tiên yêu cầu đã xác nhận hơn giá trị form mặc định; đọc đầy đủ hội thoại còn lưu.
- Sửa ngày tương đối bằng chữ, ngày/tháng thiếu năm và khung giờ HH:MM; cố định diễn đạt theo từng ngày.
- Tích hợp khu gợi ý thao tác trên frontend qua backend tới AI, không gọi Gemini khi bấm nút.
- Hợp đồng, env và API xem các tài liệu liên kết phía dưới; không commit `.env`, dữ liệu runtime hoặc thay đổi giao diện AI demo.

Search và Recommendation được mở thành hai chế độ riêng, giữ nguyên bản nháp Planner.
Luồng, contract và env: [DISCOVERY_CHAT.md](ai/DISCOVERY_CHAT.md).
Không chạy lại test trong lượt chuẩn bị/push nhánh này theo yêu cầu.

## Các chức năng đã nối

### Cập nhật chatbot và định tuyến (04/12/2026)

- Sửa nhận ngày khởi hành thiếu tháng/năm, câu trả lời ngắn và giữ yêu cầu qua nhiều lượt.
- Guardrails trả lời đúng phạm vi; xác thực đề xuất tool theo trạng thái, không tạo lại lịch ngoài ý muốn.
- Hỗ trợ Mapbox Matrix: `TRIP_ROUTING_PROVIDER=mapbox`, dùng `MAPBOX_ACCESS_TOKEN` hoặc token `VITE_MAPBOX_ACCESS_TOKEN` sẵn có trong env AI. Cache PostgreSQL, không dùng khoảng cách giả khi lỗi provider. Xem [AI README](ai/README.md).
- Backend tách khóa recommendation nền khỏi planner, phân biệt lỗi routing; frontend proxy tự cập nhật DNS Docker.
- Lịch trình hiển thị tổng km/phút theo ngày và từng chặng; xóa bản nháp có xác nhận.
- Đổi giờ phải chọn ngày/start/end; nếu khung không đủ thì giữ lịch và hỏi lại rõ ràng.

Không commit token thật, `.env`, dữ liệu runtime, báo cáo test sinh tự động, worktree handoff hoặc giao diện AI demo. Không chạy lại test trong lượt push này. Các kết quả kiểm tra đã thực hiện ở lượt triển khai trước.

- Tìm kiếm: frontend → backend → AI Hybrid BGE-M3 + BM25/RRF → hydrate địa điểm từ PostgreSQL.
- Recommendation: BGE + Rating khi chưa có hành vi; tự chuyển sang cá nhân hóa + MMR khi có lịch sử.
- Bộ lọc: Tự nhận diện / Nhà hàng / Khách sạn / Điểm tham quan.
- Chatbot: frontend → backend xác thực → AI tải ngữ cảnh PostgreSQL → Guardrails → Gemini đề xuất tool → workflow xác thực/thực thi → validator → phản hồi và bản nháp.
- Frontend hiển thị lịch theo template, dùng Mapbox và lưu chuyến đi qua backend.

## Cấu hình bắt buộc

Sao chép `.env.example` thành `.env`, điền giá trị thật trên máy triển khai. Không commit `.env`.

| Biến | Ý nghĩa |
|---|---|
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_NAME` | PostgreSQL chính của backend |
| `AI_DATABASE_URL` | Cùng PostgreSQL đó; trong Docker dùng hostname `postgres`, port `5432`. URL-encode mật khẩu |
| `AI_SERVICE_API_KEY` | Khóa nội bộ; override Compose gắn cho backend `AI_API_KEY` và AI `RECOMMENDATION_API_KEY` |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Khóa/model thực tế có quyền sử dụng trong Google project |
| `GEMINI_TOOL_CALLING=true` | Bật Gemini native function calling |
| `ORS_API_KEY` | Định tuyến; đọc thêm cấu hình provider/profile trong tài liệu AI |
| `VITE_MAPBOX_ACCESS_TOKEN` | Token public có quyền hiển thị bản đồ; cấu hình giới hạn domain phù hợp |
| SMTP / OAuth / S3 trong env mẫu | Điền theo dịch vụ cần chạy; không có cấu hình thật được bàn giao qua Git |

Ví dụ DSN (chỉ placeholder):

```dotenv
AI_DATABASE_URL=postgresql://<user>:<url-encoded-password>@postgres:5432/<database>
GEMINI_TOOL_CALLING=true
```

## Chạy trên máy khác

`compose.dev-v2.yml` sử dụng volume Docker mới, không gắn vào tên volume cá nhân trên máy phát triển.
`compose.run.local.yml` chỉ dành cho môi trường cũ đang có các external volume; không dùng nguyên trạng trên máy mới.

```powershell
Copy-Item .env.example .env
# Điền các biến môi trường thật trước khi chạy tiếp.
docker compose -f compose.yml -f compose.dev-v2.yml up -d postgres redis minio qdrant
docker compose -f compose.yml -f compose.dev-v2.yml build backend frontend ai
docker compose -f compose.yml -f compose.dev-v2.yml up -d backend
```

Backend chạy migration TypeORM khi khởi động. Sau khi schema backend đã có, áp dụng schema AI:

```powershell
docker compose -f compose.yml -f compose.dev-v2.yml run --rm --no-deps ai python scripts/setup_primary_postgres.py
docker compose -f compose.yml -f compose.dev-v2.yml up -d ai frontend
```

Cần nhập catalog vào backend và khôi phục/index collection Qdrant trước khi có kết quả tìm kiếm/lịch trình.
Git không chứa database đang chạy, model weights, snapshot Qdrant hay khóa API. Volume mới là dữ liệu rỗng;
clone code không tự mang theo hơn 6.000 địa điểm. Không chạy script xóa/seed/migration dữ liệu cũ tùy tiện.

Chuyển từ SQLite cũ: xem [ai/POSTGRES.md](ai/POSTGRES.md). Script migration đọc nguồn cũ rõ ràng,
không phải nguồn chạy thật và không đồng bộ hai chiều. Không tạo lại embedding trong việc chuyển persistence.

Mặc định override công bố frontend `8080`, backend `3000`, AI `9002`, Qdrant `6335`, PostgreSQL `5432` trên localhost.
Nếu trùng cổng, sửa override trước khi chạy. Qdrant dashboard: `http://localhost:6335/dashboard`.

## Hợp đồng API dùng để nối

| Frontend → backend | Chức năng |
|---|---|
| `POST /api/v1/ai/places/search` | Semantic Search |
| `POST /api/v1/ai/explore/recommendations` | Gợi ý theo phiên/sở thích/bộ lọc |
| `POST /api/v1/ai/recommendation-interactions` | Ghi lượt xem/yêu thích của người dùng đã đăng nhập |
| `POST /api/v1/ai/chat` | Chatbot lập lịch, bổ sung yêu cầu và sửa lịch |
| `POST /api/v1/itineraries/plan` | Lưu bản nháp thành chuyến đi |
| `PUT /api/v1/itineraries/{id}/plan` | Cập nhật chuyến đi đã lưu |
| `GET /api/v1/itineraries/{id}` | Đọc chuyến đi |
| `GET /api/v1/public-settings/map` | Cấu hình Mapbox public |

Chat request ví dụ:

```json
{
  "intent": "trip_planning",
  "requestId": "40000000-0000-4000-8000-000000000015",
  "message": "Thêm một quán hải sản vào ngày 2",
  "conversationId": "<id hội thoại>",
  "draftId": "<id bản nháp>",
  "expectedVersion": 1
}
```

Lượt đầu bỏ các ID chưa có; `requestId` mới cho mỗi tin nhắn, giữ nguyên khi retry cùng tin nhắn.
Backend lấy danh tính từ cookie đăng nhập, không nhận `userId` tùy ý từ frontend.
Backend gọi `POST /api/v1/chat` của AI bằng khóa nội bộ, chuyển sang `user_id`, `request_id`,
`conversation_id`, `draft_id`, `expected_version`. AI tải trạng thái theo cả người dùng và hội thoại.

Phản hồi backend gồm `conversationId`, `status`, `message`, `messageSource`, `degraded`,
`result: { type: "trip_preview", preview: ... }`. `preview=null` không được xóa lịch hiện tại.
Bản nháp gồm `trip`, `stops`, `activities`, `draftId`, `draftVersion`, `changedDay`, `warnings`, `explanation`.
Frontend dựng lịch từ dữ liệu có cấu trúc, không phân tích địa điểm/thời gian từ lời văn.

## Trạng thái Tool Calling

Nút gợi ý thao tác trên giao diện chính: [CHAT_ACTIONS.md](ai/CHAT_ACTIONS.md)
(FE → BE → AI, token theo hội thoại/phiên bản, không gọi Gemini khi bấm).

Gemini được thấy bộ 10 tool lịch trình/tư vấn địa điểm và `continue_conversation`, tùy trạng thái đã có lịch hay chưa.
Đây là đề xuất có schema; AI-service gộp yêu cầu, xác định mục tiêu, gắn danh tính/phiên bản rồi mới
chuyển sang các tool/thuật toán hiện có. Search, Recommendation và routing là bước nội bộ của Planner.
Không phải vòng lặp agent tự do. Không gọi Planner khi còn thiếu dữ liệu bắt buộc.

Các tool tên `get_current_plan`, `create_itinerary`, `modify_itinerary`, `propose_itinerary_change`,
`confirm_pending_change`, `cancel_pending_change`, `undo_last_change`, `reoptimize_itinerary`
đã nối vào workflow hiện có; chủ sở hữu, phiên bản và validator do AI-service kiểm tra.
Tool lưu bằng chat chưa mở trong native; dùng nút Lưu hiện có.

## Tài liệu và giới hạn

- [Native Tool Calling](ai/NATIVE_TOOL_CALLING.md): declarations, adapter, gate và kiểm tra đã thực hiện trước lượt push.
- [PostgreSQL](ai/POSTGRES.md): schema `ai_service`, migration, dữ liệu cũ và fixture.
- [AI README](ai/README.md), [backend README](be/README.md), [frontend](fe/README.md).
- Dữ liệu vẫn có đơn vị lữ hành/cho thuê xe lọt vào nhóm tham quan; không coi kết nối thành công là đã giải quyết chất lượng gợi ý.
- Gemini/ORS phụ thuộc cấu hình, quota và trạng thái provider. Thao tác lỗi phải giữ bản lịch hợp lệ.
- Ảnh nguồn bên ngoài có thể trả 403 hoặc độ phân giải thấp; chưa khôi phục đủ ảnh thật.
- Giao diện debug AI và các dữ liệu/báo cáo local không nằm trong phạm vi cập nhật bàn giao này.

Không chạy test/build lại trong lượt push này. Các số liệu trong tài liệu AI là lần kiểm tra trước đó,
không phải kết quả kiểm thử mới hoặc cam kết mọi môi trường triển khai đều hoạt động ngay.
