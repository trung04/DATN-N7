# AI-service sử dụng PostgreSQL chính

Production yêu cầu `AI_DATABASE_URL=postgresql://<user>:<url-encoded-password>@postgres:5432/<database>`.
Đây là cùng database backend, không tạo PostgreSQL riêng. Không đưa URL thật lên Git.
Thiếu biến này hoặc database lỗi thì service báo lỗi; không tự quay về SQLite.

- `public.places`, loại, chủ đề, ảnh: nguồn dữ liệu địa điểm duy nhất.
- `public.travel_preference_*`, `public.user_favorites`: sở thích/yêu thích hiện tại.
- `ai_service.users`: view đọc người dùng từ `public.users`, không có bảng tài khoản riêng.
- `ai_service.places`: **view** đọc trực tiếp catalog backend, không phải bản sao catalog.
- `ai_service.place_embeddings`, `place_vectors`: cache embedding đã có; Qdrant vẫn phục vụ vector search.
- `recommendation_interactions`, `impressions`: hành vi và các lượt đề xuất.
- `trip_conversations`, `chat_turn_*`: hội thoại, phiên bản, chống lặp và khóa lượt xử lý.
- `trip_previews`, `trip_preview_history`, `trips`, `demo_saved_trips`: lịch trình và bản nháp.
- `route_pairs`: cache khoảng cách/thời gian ORS trong PostgreSQL.
- `module_evaluation_reports`: lịch sử báo cáo LLM/Planner, không cần chạy lại. JSON chỉ là artifact cho script.
- `search_evaluations`, `indexing_versions`: gán nhãn/đánh giá và phiên bản indexing.

Các bảng trên nằm trong schema `ai_service` của database chính. Trong DataGrip chọn thêm schema này để xem.
Backend vẫn chịu trách nhiệm xác thực người dùng và ghi catalog. AI không được ghi một catalog độc lập;
API indexing chỉ cập nhật embedding của địa điểm đã có trong backend.

## Chuyển dữ liệu cũ

Build image, dừng riêng AI rồi chạy bằng cùng cấu hình Compose/network/volume:

```powershell
docker compose -f compose.yml -f compose.run.local.yml build ai
docker compose -f compose.yml -f compose.run.local.yml stop ai
docker compose -f compose.yml -f compose.run.local.yml run --rm --no-deps ai python scripts/migrate_primary_postgres.py --legacy /app/data/recommendation.sqlite3 --routes /app/data/route_matrix_cache.sqlite3
docker compose -f compose.yml -f compose.run.local.yml up -d --no-deps --no-build ai
```

Migration trong một transaction, giữ dữ liệu PostgreSQL khi trùng khóa, không sửa/xóa SQLite cũ,
không tạo lại vector và không thay đổi ID Qdrant. Không bật lại service SQLite sau khi PostgreSQL đã nhận ghi mới.
Chỉ chạy migration dữ liệu cũ một lần; không dùng nó làm đồng bộ hai chiều.

SQLite chỉ còn là adapter fixture được chọn tường minh bởi test offline (`create_app(db_path=...)`)
và nguồn đọc trong script migration. Luồng chạy thật không chọn adapter này.

Khi có AI_DATABASE_URL, cả fixture đánh giá online cũng dùng schema PostgreSQL cô lập `ai_fixture_*` và dọn khi đóng; không ghi địa điểm giả vào public. SQLite fixture chỉ dùng cho test offline không có DSN.

## K?t qu? chuy?n tr?n m?y hi?n t?i (03/12/2026)

?? chuy?n 6.264 cache embedding (kh?ng sao ch?p catalog), 3.002 review ngu?n, 92 h?i tho?i,
24 s? ki?n t??ng t?c, 63 l??t ?? xu?t, 2 l?ch tr?nh, 10 b?n nh?p, 7 phi?n b?n nh?p,
1 l?ch demo ?? l?u, 9 b? g?n nh?n t?m ki?m, 8 b?o c?o module, 2.147 vector cache theo model
v? 11.007 c?p ??nh tuy?n. D? li?u legacy kh?ng c?n ???c d?ng ???c gi? trong archive/file c?.
C?c con s? l? l?c chuy?n; l??t s? d?ng sau ?? ti?p t?c ghi PostgreSQL.

13/13 integration tests PostgreSQL PASS khi sqlite3.connect b? ?p b?o l?i.
?? ki?m tra th?c t? Recommendation qua FE/backend (12 k?t qu? AI), Hybrid Search (5 k?t qu?),
chatbot 2 l??t gi? c?ng conversation ID, ??c y?u th?ch tr?c ti?p t? public.user_favorites m? kh?ng c?n AI event.
Kh?ng g?i Gemini ho?c ORS tr? ph? trong c?c ki?m tra chuy?n ??i n?y.
File SQLite c? v?n ???c gi? ?? sao l?u; kh?ng ph?i ngu?n ch?y th?t v? kh?ng ??ng b? hai chi?u.
