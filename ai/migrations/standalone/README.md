# Database PostgreSQL chỉ dành cho AI

Migration duy nhất để dựng mới: **`001_ai_only.sql`**. Không chạy chuỗi migration legacy `001_primary_postgres.sql`–`004_module_evaluation_reports.sql` cho database AI mới vì các bản legacy tạo view phụ thuộc bảng web.

## Các bảng giữ lại

| Nhóm | Bảng | Nội dung |
|---|---|---|
| Catalog/embedding | `place_catalog`, `place_embeddings`, `place_vectors` | Dữ liệu POI phục vụ AI, ánh xạ ID ngoài, vector/cache/model/content hash. |
| Cá nhân hóa | `user_profiles`, `recommendation_interactions`, `impressions`, `reviews` | Chỉ ID người dùng ngoài, sở thích, hành vi, lần gợi ý và tín hiệu đánh giá. |
| Chat/lịch trình | `trip_conversations`, `trip_previews`, `trip_preview_history`, `trips`, `demo_saved_trips` | Ngữ cảnh, yêu cầu, bản nháp, phiên bản, lịch AI đã lưu. Tên `demo_saved_trips` giữ để tương thích API hiện tại. |
| Kiểm soát chat | `chat_turn_locks`, `chat_turn_replays`, `chat_turn_rate` | Chống xử lý đồng thời/trùng và giới hạn tần suất. |
| Định tuyến | `route_pairs` | Cache số giây/mét của từng chiều di chuyển. |
| Đánh giá | `search_evaluations`, `module_evaluation_reports` | Bộ gán nhãn và báo cáo thực nghiệm đã lưu. |
| Vận hành | `schema_migrations`, `indexing_versions` | Phiên bản schema và lệnh indexing/tombstone. |
| Job indexing | `ai_indexing.place_revisions`, `outbox`, `attempts` | Sự kiện, retry/lease, trạng thái và thời gian indexing. |

Tổng 23 bảng, hai view tương thích `places` và `users`. Các view chỉ đọc bảng AI, không đọc bảng `public` của web. Không có bảng đăng nhập, mật khẩu, email tài khoản, khách sạn/phòng nghiệp vụ, booking, thanh toán, đối soát, thông báo hay TypeORM migrations.

## Các trường đáng lưu ý

- `place_catalog`: `id`, `backend_place_id`, `revision`, `data`. `data` là JSONB theo `PlaceData`: tên, mô tả, loại/thành phố, tọa độ, danh mục, tiện ích/sở thích, giờ mở cửa, thời lượng, đánh giá, ảnh hiển thị và metadata mà các tool địa điểm sử dụng. Không mang theo entity hoặc quan hệ nghiệp vụ web. Số liệu giá tham chiếu chỉ là metadata POI cho điều kiện dữ liệu như miễn phí, không phải bảng thanh toán/tính ngân sách.
- `user_profiles`: chỉ `user_id`, `preferences`; **không phải tài khoản đăng nhập**. User ID do backend hoặc client demo quản lý.
- `backend_place_id` chỉ là tham chiếu ngoài, không có foreign key sang database web. Canonical ID cũ được giữ nguyên để không tạo lại Qdrant points/vector.
- Vector/cache hiện giữ định dạng JSON text tương thích code đang có; không cài pgvector, không tạo lại embedding. Qdrant tiếp tục dùng collection hiện tại.
- Request/result/conversation JSON chứa dữ liệu nghiệp vụ AI đang được dùng, giữ để bảo toàn các trường ràng buộc và chỉnh sửa lịch, không sao chép toàn bộ hồ sơ tài khoản web.

## Dựng mới

Tạo database PostgreSQL rỗng, sau đó đặt các biến trong `.env` riêng tư:

```env
AI_DATABASE_URL=postgresql://USER:PASSWORD@postgres:5432/AI_DATABASE
AI_DATABASE_MODE=standalone
```

Từ thư mục gốc (có dependencies `ai/requirements.txt`):

```powershell
python ai/scripts/migrate_ai_only.py fresh
```

Trên Windows, nếu DSN dùng DNS Docker `postgres`, thêm `--db-host 127.0.0.1` khi port PostgreSQL là 5432. Lệnh `fresh` từ chối chạy trên database còn `public.places` để tránh thay view trước khi chuyển dữ liệu.

## Chuyển database dùng chung hiện tại

Đây là thao tác **xóa dữ liệu web**, chỉ dùng khi đã quyết định database đó dành riêng cho AI:

1. Dừng backend web, AI và các publisher/worker ghi database.
2. `python ai/scripts/migrate_ai_only.py backup --db-host 127.0.0.1`
3. Đọc `outputs/ai-database-migration/conversion-plan.json`. Backup full database ở cùng thư mục, được `.gitignore` loại trừ vì có dữ liệu nhạy cảm.
4. Có thể chạy `python ai/scripts/rehearse_ai_only.py` để phục hồi backup sang DB tạm, chuyển đổi/chấm checksum ở đó và tự dọn DB tạm.
5. `python ai/scripts/migrate_ai_only.py convert --db-host 127.0.0.1 --drop-web --confirm-database TEN_DATABASE_CHINH_XAC`
6. Đặt `AI_DATABASE_MODE=standalone`, deploy source AI đã có `StandalonePostgresStore`, khởi động riêng AI và sidecar. **Không khởi động backend web trên database vừa dọn.**

Conversion kiểm tra backup SHA256 và tên database, sao chép POI cùng ID ngoài, sở thích và trạng thái yêu thích hiệu lực vào bảng AI. Sau đó mới xóa danh sách bảng web trong một transaction. Kiểm tra số lượng/checksum catalog và trạng thái AI; lỗi sẽ rollback. Gỡ PostGIS/`spatial_ref_sys` và các view/function/enum web còn lại; giữ extensions không mang bảng nghiệp vụ. `legacy_archive` không được runtime dùng sẽ được bỏ; dữ liệu đó vẫn nằm trong backup.

## Tích hợp với database web khác sau này

- AI không đọc SQL hoặc view từ database web. Gửi dữ liệu địa điểm bằng API nội bộ có key: `POST /api/v1/indexing/apply` với `TEXT_UPSERT`, `place_id/resource_id`, `revision` và `place: PlaceData`; xóa bằng `TEXT_DELETE`. Giữ ID ổn định và revision tăng.
- Hồ sơ sở thích và hành vi dùng API AI hiện có. Không gửi mật khẩu hoặc bản ghi tài khoản đầy đủ sang AI.
- Các API Search, Recommendation, chat vẫn đọc catalog và state trong database AI.
- Publisher/worker hiện đọc ledger trong **database AI**; CLI enqueue dùng ID ngoài đã có trong `place_catalog`. Event v1 chỉ mang ID từ một database web khác **chưa đủ dữ liệu**: nhóm nối backend phải đẩy snapshot qua API hoặc nâng hợp đồng message trước. Không gọi ngược SQL web để bù dữ liệu thiếu.
- Công cụ lưu/đọc lịch trong `standalone` dùng bảng lịch AI, không gọi backend web. Khi cần lưu lịch nghiệp vụ ở web, nhóm tích hợp thực hiện bằng API của backend web riêng.

## Khôi phục

Backup là pg_dump custom, khôi phục bằng `pg_restore` vào một database rỗng khác trước, kiểm tra rồi mới trỏ backend web vào đó. Không restore đè database AI đang vận hành. Backup chứa dữ liệu web nhạy cảm, không push Git.

### Hai database đang chạy trên máy

Web đã được phục hồi riêng vào `tourism_web_db` từ backup trước chuyển đổi; chỉ giữ schema nghiệp vụ web. AI tiếp tục dùng `tourism_db` với `AI_DATABASE_MODE=standalone`. Root `.env` có `WEB_DATABASE_NAME=tourism_web_db`; Compose backend ưu tiên biến này. Không dùng `POSTGRES_DB` để xác định database của cả hai dịch vụ.

`compose.web-database.yml` là override minh bạch cho backend; có thể thêm khi chạy Compose. `ai/scripts/restore_web_database.py` chỉ phục hồi sang database web mới chưa tồn tại, từ chối ghi đè database AI hoặc database web sẵn có. Việc tách hai database không tự nối đồng bộ cập nhật catalog từ web sang AI; dùng hợp đồng indexing nêu trên khi nhóm triển khai tích hợp.
