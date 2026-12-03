# Bàn giao AI service cho backend

## Phạm vi bản cập nhật

Bao gồm tìm địa điểm bằng text, Recommendation, chatbot lập lịch V1, Guardrails, sửa lịch, đề xuất/xác nhận, adapter backend và các repository SQLite cần để chạy đủ luồng. API chatbot V2 thử nghiệm và API đánh giá cũng được bàn giao, nhưng không đưa giao diện demo mới, dữ liệu địa điểm/vector hoặc API key thật lên.

**Lưu ý quan trọng:** AI hiện dùng Store/Repository SQLite cho catalog, hội thoại và bản nháp; commit bao gồm các thay đổi cần thiết ở `app/database/`. Đây không phải migration PostgreSQL. Backend muốn đổi kho trạng thái phải triển khai adapter tương ứng. Không sao chép SQL SQLite sang PostgreSQL rồi coi là tương thích.

Qdrant chứa vector; bản ghi địa điểm, lịch sử tương tác và trạng thái hội thoại phải có kho dữ liệu tương ứng. Chỉ có collection Qdrant không đủ để chạy đầy đủ Search/Recommendation/Planner.

## 1. Cấu hình và chạy

Sao chép các giá trị mẫu cần thiết từ `ai/.env.example` vào môi trường riêng. Không ghi đè file ENV đã có, không commit key thật.

| ENV | Ý nghĩa |
|---|---|
| `RECOMMENDATION_API_KEY` | Service key do nhóm tự tạo; backend gửi header `X-API-Key` |
| `GEMINI_API_KEY` | Khóa Gemini phía server, cần cho chat `use_llm=true` |
| `GEMINI_MODEL` | Model Gemini có quyền truy cập và quota, ví dụ cấu hình mẫu `gemini-2.5-flash` |
| `MODEL_NAME` | `BAAI/bge-m3`, dùng chung cho semantic search, recommendation và guardrails local |
| `QDRANT_URL` | URL Qdrant mà tiến trình AI truy cập được |
| `RECOMMENDATION_COLLECTION` | Collection factual, mặc định `documents_bge_m3` |
| `RECOMMENDATION_VECTOR_NAME` | Named vector, mặc định `dense` |
| `TRIP_ORS_MODE` | `direct` khi AI gọi ORS trực tiếp |
| `ORS_API_KEY` | Khóa ORS hợp lệ, giữ phía server |
| `ORS_BASE_URL`, `ORS_PROFILES` | Base URL và profile được cấp quyền; xem `.env.example` |
| `RECOMMENDATION_DB_PATH` | Đường dẫn của adapter SQLite đã có trên nhánh; không phải cấu hình PostgreSQL |
| `TRIP_ORS_CACHE_PATH` | Cache định tuyến local đã có; backend có thể thay adapter sau |
| `TRIP_BACKEND_URL` | URL backend cho tool đọc/lưu chuyến chính thức; để trống vẫn có thể tạo/sửa bản nháp, nhưng tool lưu qua backend sẽ không hoạt động |

Từ root repository, chạy riêng AI/Qdrant bằng cấu hình đã có:

```powershell
docker compose --env-file ai/.env -f ai/compose.ai.yml up -d --build
```

Hoặc từ thư mục `ai` trong virtualenv đã cài `requirements.txt`:

```powershell
python -m uvicorn app.main:app --host 0.0.0.0 --port 9000
```

Xem `/docs`, `/openapi.json`, `/health`, `/ready`. Readiness không kiểm tra quota Gemini/ORS và không bảo đảm catalog đã được seed. Không gửi key từ frontend. Backend xác thực người dùng và tự lấy `user_id` từ phiên đăng nhập, không tin ID tùy ý từ trình duyệt.

## 2. Search: POST /api/v1/search/places

```json
{"query":"khách sạn có hồ bơi","method":"hybrid","filters":{"city":"Đà Nẵng","place_type":"Hotel"},"limit":10,"offset":0}
```

`hybrid` là BGE-M3 + BM25, hợp nhất RRF. `bge` và `bm25` dùng để đối chứng; schema hiện còn nhận `minilm`, `hybrid_minilm` cho thực nghiệm, chỉ chọn khi đã chuẩn bị encoder tương ứng. BM25 ở đây chạy trong Python, không cần Elasticsearch. Schema đầy đủ trong `contracts/handoff.openapi.json`.

Response gồm `request_id`, `query`, `parser`, `inferred_filters`, `applied_filters`, `unsupported_requirements`, `warnings`, `retrieval`, `model`, `total`, `offset`, `limit`, `results`.

Mỗi phần tử `results`: `place_id`, `name`, `place_type`, `city`, `score`, `semantic_score`, `keyword_score`, `exact_name_match`, `distance_km`, `image_url`, `reasons`. Điểm là điểm xếp hạng, không phải xác suất. `total` là số kết quả phù hợp trước phân trang; không coi `results.length` là tổng. Đọc `unsupported_requirements`/`warnings`; không được tự diễn giải là đã thỏa yêu cầu không có dữ liệu.

## 3. Recommendation: POST /api/v1/recommendations

```json
{"user_id":"USER_FROM_BACKEND","city":"Đà Nẵng","preferences":["biển","ẩm thực"],"mode":"content_rating","limit":10}
```

**Contract bàn giao giữ tương thích:** `mode` nhận `auto`, `tfidf`, `semantic`, `content_rating`, `personalized_mmr`; mặc định `auto`. Khi chưa có lịch sử, auto dùng content + rating; có lịch sử hợp lệ thì dùng cá nhân hóa + MMR. Có thể chọn mode rõ ràng để thực nghiệm. `tfidf`/`semantic` là đối chứng, không phải mặc định demo.

`content_rating`: nội dung BGE + Bayesian Rating. `personalized_mmr`: bổ sung hồ sơ tương tác và đa dạng hóa MMR trong giới hạn relevance; cần đồng bộ lịch sử vào kho AI. Không dùng ItemKNN. Các trọng số được chuẩn hóa theo ENV; cấu hình mẫu 0.6/0.2 tương ứng 75%/25%.

Response gồm `request_id`, `user_id`, `total`, `strategy`, `model_version`, `retrieval`, `recommendations`, `diagnostics`, `warnings`. Mỗi item có thông tin địa điểm, `score`, `content_score`, `quality_score`, `reasons`, `image_url` và các điểm cá nhân hóa/MMR nếu áp dụng. Dùng schema thực tế, không buộc tất cả field tùy chọn luôn có giá trị.

Đồng bộ sở thích: `PUT /api/v1/users/{user_id}/preferences`. Ghi hành vi: `POST /api/v1/users/{user_id}/interactions`; body theo `InteractionEvent` trong OpenAPI. Dùng `event_id` ổn định để tránh ghi trùng. Đây là API nội bộ; backend kiểm tra quyền trước khi chuyển tiếp.

## 4. Chatbot: POST /api/v1/chat

Chatbot chỉ phục vụ quá trình lập lịch. Search tìm ứng viên, Recommendation xếp hạng và Planner sắp lịch là công cụ nội bộ; không coi ba module là ba mục tiêu hội thoại độc lập.

Request đầu tiên:

```json
{"user_id":"USER_FROM_BACKEND","request_id":"UNIQUE_MESSAGE_ID","message":"Lập lịch Đà Nẵng 2 ngày, thích biển và ẩm thực","use_llm":true,"preview_only":true}
```

Các lượt sau giữ nguyên `conversation_id` AI đã trả về. Khi đã có lịch, gửi thêm `draft_id`, `expected_version` lấy từ `trip` mới nhất. Một tin nhắn mới dùng `request_id` mới; retry đúng cùng tin nhắn giữ nguyên ID.

```json
{"user_id":"USER_FROM_BACKEND","conversation_id":"CONVERSATION_ID","draft_id":"DRAFT_ID","expected_version":1,"request_id":"NEXT_MESSAGE_ID","message":"Ngày 2 chỉ tham quan từ 9h đến 18h","use_llm":true,"preview_only":true}
```

Không hardcode một conversation chung cho nhiều người. `context` không thay thế trạng thái hội thoại phía server. Không tự ép `intent` từ frontend; để bộ điều phối nhận diện.

### Luồng và ràng buộc

1. Guardrails trả `ALLOW`, `BLOCK`, `DIRECT_RESPONSE`, `UNCERTAIN`; BLOCK/DIRECT_RESPONSE không gọi Gemini.
2. Gemini structured output nhận diện mục tiêu, trích xuất trường và chế độ `execute/consult/propose/confirm/cancel`. Không dùng LLM để tự tạo POI hoặc tính đường đi.
3. Backend logic hỏi thông tin thiếu, đối chiếu trạng thái và kiểm tra schema/quyền trước khi gọi tool. Dữ liệu chính: thành phố, ngày đi, số ngày 1–14, sở thích, số người, phương tiện tại điểm đến, khung giờ mỗi ngày; chỉ dùng mặc định đã được chấp nhận.
4. Đủ dữ liệu thì chọn ứng viên thật, lấy ma trận ORS, lập lịch bằng greedy insertion + constrained 2-opt và kiểm tra ràng buộc.
5. Thay giờ một ngày: thử giữ mọi điểm; nếu cần có thể bỏ điểm tùy chọn và báo tên. Điểm bắt buộc hoặc yêu cầu giữ toàn bộ không được tự bỏ.
6. Tư vấn/đề xuất không ghi lịch. Phương án thay thế chờ xác nhận gắn với người dùng, draft, version và có hiệu lực 30 phút. Xác nhận kèm điều kiện mới phải kiểm tra lại. Hủy/phiên bản cũ/hết hạn không được áp dụng; thất bại giữ bản lịch hợp lệ.

### Envelope trả về

Response chat là envelope động: không phải lượt nào cũng có `trip` hoặc `extraction`. Hợp đồng envelope tham khảo ở `contracts/chat-envelope.schema.json`.

```json
{"conversation_id":"CONVERSATION_ID","status":"needs_clarification","message":"Bạn muốn khởi hành ngày nào?","guardrails":{"decision":"ALLOW","latency_ms":1.2}}
```

Ví dụ trên chỉ minh họa hình dạng, không phải số đo hay ID sản xuất. Các trường frontend cần dùng:

| Field | Cách nối |
|---|---|
| `message` | Hiển thị lời trợ lý như text/Markdown đã xử lý an toàn; không chèn HTML trực tiếp |
| `conversation_id` | Lưu cho các lượt chat tiếp theo |
| `status` | Điều khiển UI theo bảng bên dưới; HTTP 200 không đồng nghĩa vừa sửa lịch thành công |
| `trip` | Lịch có cấu trúc để render panel bên phải; có thể vắng mặt |
| `trip.draft_id`, `trip.version` | Lưu cùng bản lịch để gửi lần chỉnh sau |
| `extraction` | Dữ liệu trích xuất phục vụ debug/tích hợp; không hiển thị toàn bộ cho khách |
| `guardrails` | Quyết định và latency guardrails; không phải kết quả lập lịch |

| `status` | Ý nghĩa và hành vi frontend |
|---|---|
| `answered`, `out_of_scope` | Hiển thị message; giữ lịch đang có |
| `needs_clarification` | Hỏi lại; không xóa lịch cũ |
| `proposal_ready` | Hiển thị phương án và cho xác nhận/hủy; **chưa đổi panel lịch** |
| `preview_created`, `preview_updated` | Nếu có `trip`, thay panel bằng lịch mới; cập nhật draft/version |
| `preview_viewed` | Xem lại lịch, không hiểu là vừa có thay đổi |
| `cancelled` | Hủy thao tác chờ, giữ lịch |
| `new_trip` | Bắt đầu hội thoại/chuyến mới theo ID mới; không xóa lịch đã lưu ở backend |
| `temporarily_unavailable` | Giữ lịch và cho thử lại; không báo thành công |
| `saved` | Luồng lưu local cũ; không đồng nghĩa đã lưu PostgreSQL của sản phẩm |

### Cấu trúc `trip`

Các trường chính: `trip_id`, `draft_id`, `version`, `user_id`, `preview_only`, `saved`, `city`, `start_date`, `days`, `routing`, `status`, `summary`, `warnings`, `unscheduled_required_place_ids`. Xem `TripResponse`/`DaySchedule`/`Activity` trong OpenAPI cho schema chi tiết.

`days[]`: số thứ tự `day`, `date`, `window`, `activities[]` và các tổng thời lượng/di chuyển. `activities[]`: `place_id`, `name`, `place_type`, `latitude`, `longitude`, `start_time`, `end_time`, `duration_minutes`, thông tin định tuyến và điểm xếp hạng; ảnh/địa chỉ/rating là metadata tùy chọn, có thể thiếu. Thời gian ISO có múi giờ; dùng thời gian công cụ trả về, không lấy LLM viết lại để tính lịch.

Khi bỏ điểm tùy chọn do thu hẹp giờ, `trip.last_edit.omitted_optional_places` ghi tên điểm bị bỏ. Các field mở rộng như `last_edit`/metadata có thể có ngoài schema cơ sở. Render lịch từ `trip.days`, không parse tên điểm từ `message`.

## 5. API lịch trình trực tiếp

| Endpoint | Dùng cho |
|---|---|
| `POST /api/v1/trips/preview` | Tạo lịch từ `TripRequest` có cấu trúc, không cần hội thoại LLM |
| `GET /api/v1/trips/previews/{draft_id}?user_id=...` | Lấy request/result/version bản nháp |
| `PATCH /api/v1/trips/previews/{draft_id}/days/{day_number}` | Sửa một ngày bằng `DayEdit`: user_id, expected_version, remove/add IDs, window... |
| `DELETE /api/v1/trips/previews/{draft_id}?user_id=...` | Xóa bản nháp AI, không xóa chuyến đi chính thức của backend |
| `POST /api/v1/trips/extract` | Trích xuất yêu cầu từ message/context |
| `POST /api/v1/trips/route-matrix` | Lấy ma trận theo cấu hình routing; không coi mọi endpoint legacy là ORS trực tiếp |

Các API `/trips` legacy vẫn dùng repository đã có; tích hợp mới ưu tiên `/trips/preview` và chat `preview_only=true`.

HTTP lỗi: 401/403 sai quyền/key; 422 body/schema không hợp lệ; 409 xung đột phiên bản tùy endpoint; 503 nhà cung cấp tạm lỗi. Chat có thể chuyển lỗi nghiệp vụ thành HTTP 200 + `needs_clarification`/`temporarily_unavailable`; luôn đọc cả HTTP status và `status` trong body. Không đưa traceback hoặc key lên UI.

## 6. Phần backend cần hoàn thiện khi nối

- Backend lưu chuyến chính thức vào database sản phẩm từ JSON đã được kiểm tra, lấy user từ phiên đăng nhập. Nút Lưu ở frontend gọi backend của sản phẩm; không dùng nhánh save local của AI làm xác nhận lưu PostgreSQL.
- Nếu thay SQLite bằng PostgreSQL/Redis/backend API: nối Store catalog/sở thích/hành vi, ConversationStore, ChatExecution lock/idempotency/rate-limit, TripDraftRepository get/put/history/restore/delete. Giữ kiểm tra owner/version, giao dịch nguyên tử và validator trước commit.
- Không chỉ sửa `RECOMMENDATION_DB_PATH` thành URL PostgreSQL; adapter hiện tại không hỗ trợ cách đó.
- Pending proposal nằm trong trạng thái hội thoại. Không tạo lại bằng cách gửi lịch sử chat dạng text ở mỗi lượt. Đồng bộ/lưu trạng thái đúng hợp đồng nếu chạy nhiều replica.
- Không đưa key Gemini/ORS/service key vào frontend; không gửi vector 1024 chiều vào LLM hoặc UI.
- Seed catalog và vector khớp ID/model/document version. `/embeddings/place`, `/embeddings/places`, `/places/batch` có để đồng bộ địa điểm; bản này bao gồm adapter SQLite và API indexing cần thiết, không tự triển khai broker/worker bên backend.
- Endpoint nội bộ `POST /api/v1/indexing/apply` nhận lệnh có `kind`, `resource_id`, `place_id`, `revision`, `place`/`image` và trả trạng thái, thông tin replay cùng `timings_ms`. Xem `IndexCommand` trong OpenAPI. Retry giữ nguyên revision; revision cũ không được ghi đè mới. Bàn giao API xử lý lệnh, không tự triển khai broker/worker bên backend.

### Adapter cho frontend thông qua backend

Backend có thể gọi các API camelCase `/api/v1/ai/search`, `/api/v1/ai/recommendations`, `/api/v1/ai/recommendations/detailed`, `/api/v1/ai/chat` với cùng service key. Frontend vẫn gọi backend, không gọi thẳng AI với key.

`/api/v1/ai/chat` nhận `userId`, `message`, `conversationId?`, `draftId?`, `expectedVersion?`, `context?`, `useLlm=true`. Adapter ép `preview_only=true`; response giữ envelope chat snake_case như mục 4. `/ai/recommendations` trả danh sách item kiểu frontend (`id`, `type`, `name`, `city`, `price`, `tags`, `description`, `score`, `reason`, `image`); `/ai/recommendations/detailed` giữ response Recommendation gốc. Không trộn hai dạng response.

Tool lưu chính thức gọi `TRIP_BACKEND_URL/api/v1/internal/trip-planner/save` hoặc `/details`, header `X-AI-Key` bằng service key, body thêm `userId` từ caller đã xác thực. Backend cần triển khai hai endpoint này, kiểm tra owner/version và chỉ trả thành công sau commit. Tool save yêu cầu xác nhận ngoài tham số LLM (`save_authorized`); không để model tự cấp quyền. Các API `/api/v1/demo/trips` là lưu SQLite phục vụ kiểm thử/local, không phải dữ liệu chuyến chính thức của sản phẩm.

## 7. Kiểm thử bàn giao

Báo cáo tối ưu trên workspace đầy đủ: `evaluation/conversation-safety/README.md`. Bản đóng gói này được chạy test riêng trước commit; không bàn giao thay đổi giao diện. Xem `RELEASE_NOTES.md` cho số đo và danh sách loại trừ chính xác của commit.

Không cam kết mọi tổ hợp sửa nhiều ngày/nhiều thao tác được thực thi cùng lúc. Nếu không biểu diễn hoặc không khả thi, chatbot hỏi lại và giữ lịch. Không hỗ trợ nghiệp vụ chi phí; không bịa giờ mở cửa, mức đông/vắng hay dữ liệu tuyến đường.
