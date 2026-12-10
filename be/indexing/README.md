# Text indexing — bổ sung, không sửa backend hiện có

Luồng: transaction thêm/sửa/xóa địa điểm → PostgreSQL trigger ghi Outbox → publisher → RabbitMQ → worker → AI `/api/v1/indexing/sync` → BGE-M3 → Qdrant. Không gọi Gemini, không indexing ảnh. Thay đổi ảnh chỉ cập nhật URL metadata của text point, tái sử dụng embedding khi nội dung không đổi.

## Vì sao dùng trigger

Không sửa AppModule, repository, service, package.json, file env hay migration-list có sẵn. Trigger ghi sự kiện **trong cùng transaction** với dữ liệu gốc, kể cả khi cập nhật qua SQL. Nếu việc ghi Outbox lỗi, transaction nghiệp vụ cũng rollback; không được vô hiệu hóa trigger để “bỏ qua lỗi”. Publisher và worker chạy thành hai sidecar Python riêng, không cần cài thêm package vào NestJS.

SQL bổ sung schema `ai_indexing`, ba bảng và trigger trên `public.places`, các bảng danh mục/chủ đề, ảnh và giá tham chiếu liên quan nếu tồn tại. Không sửa cột hoặc xóa dữ liệu nghiệp vụ. Đặt trigger ở database là thay đổi hành vi database, dù không sửa source backend. Cần cài cho từng môi trường; migration TypeORM hiện tại không tự phát hiện file SQL này.

Role database của backend cần USAGE schema `ai_indexing`, quyền ghi các bảng Outbox/revision và quyền gọi các function liên quan; role publisher/worker cần quyền đọc/ghi trạng thái và sequence attempts. Nếu dùng role riêng, cấp quyền trước khi bật trigger. Môi trường hiện tại đã được kiểm tra role backend ghi được Outbox.

Địa điểm phải có dữ liệu hợp lệ theo `PlaceData` (đặc biệt tên và thành phố). Dữ liệu thiếu/không hợp lệ bị ghi lỗi, không tự bịa thông tin để tạo vector. Sửa dữ liệu qua backend sẽ tạo revision mới để xử lý lại.

## Cấu hình

Xem `.env.example` trong thư mục này. Dùng `AI_DATABASE_URL` có sẵn hoặc `INDEXING_DATABASE_URL`. Khi chạy Docker dùng host `postgres`; khi chạy Python trên Windows phải đặt DSN host/port truy cập được từ Windows. Không dùng SQLite. Broker có thể là CloudAMQP hiện có. `AI_SERVICE_API_KEY` phải khớp `RECOMMENDATION_API_KEY` trên AI-service. Queue prefix phải riêng cho từng môi trường. Không in URL chứa mật khẩu ra log.

## Triển khai

Trước hết deploy AI-service có endpoint `/api/v1/indexing/sync` của thay đổi này. Giữ cấu hình PostgreSQL/BGE/Qdrant hiện tại.

Build image sidecar từ thư mục gốc:

```powershell
docker compose -f compose.yml -f compose.ai.local.yml -f compose.indexing.yml build indexing-publisher indexing-worker
docker compose -f compose.yml -f compose.ai.local.yml -f compose.indexing.yml run --rm --no-deps indexing-publisher install --sql /app/be/indexing/001_place_text_outbox.sql
docker compose -f compose.yml -f compose.ai.local.yml -f compose.indexing.yml up -d --no-deps indexing-publisher indexing-worker
docker compose -f compose.yml -f compose.ai.local.yml -f compose.indexing.yml logs -f indexing-publisher indexing-worker
```

Nếu dùng các file override riêng cho máy, giữ chúng trong lệnh như cách đang chạy hệ thống và thêm `-f compose.indexing.yml` ở cuối. Không chạy lại cả backend/frontend chỉ để bật worker. Cài SQL lặp lại giữ nguyên dữ liệu Outbox và không enqueue toàn bộ địa điểm cũ.

Chạy CLI từ source (cài `ai/requirements-indexing.txt`, đặt PYTHONPATH=ai): `python -m app.indexing status`. Có thể enqueue **một** địa điểm sẵn có bằng `python -m app.indexing enqueue --place-id BACKEND_UUID`. Không có bulk tự động để tránh tính lại toàn bộ hơn 6.000 điểm ngoài ý muốn.

## Event và độ tin cậy

```json
{"schemaVersion":1,"eventId":"UUID","placeId":"CANONICAL_AI_ID","backendPlaceId":"BACKEND_UUID","revision":12,"operation":"TEXT_UPSERT","occurredAt":"2026-12-10T08:00:00+00:00"}
```

- Chỉ chấp nhận `TEXT_UPSERT`/`TEXT_DELETE`. Sự kiện là thông báo thay đổi, không phải snapshot dữ liệu.
- `placeId` giữ ID catalog AI cũ khi `source_provider=AI_CATALOG`; địa điểm mới dùng UUID backend. Revision riêng tăng theo canonical ID; giữ tombstone sau hard delete. Đổi canonical ID sinh xóa ID cũ + cập nhật ID mới.
- Publisher claim với `SKIP LOCKED`, lease và publisher confirms. Không giữ transaction khi gọi RabbitMQ. Crash sau publish trước đánh dấu có thể phát trùng: đây là **at-least-once**, không tuyên bố exactly-once.
- AI xác minh event đã đăng ký trong Outbox, lấy dữ liệu PostgreSQL gốc. Event cũ trả SUPERSEDED vì event mới đã được lưu bền vững cùng transaction. Khóa advisory PostgreSQL bảo vệ side effect giữa nhiều API process; revision/result cache tránh embedding lại.
- Worker ACK sau AI thành công và ghi kết quả, hoặc sau khi gửi retry/DLQ đã confirm. Retry TTL 10 giây, mặc định tối đa 5 lần xử lý lỗi; 401/403/422 và lỗi schema không retry mù. Mất kết nối broker sẽ reconnect; delivery chưa ACK được phát lại.
- Lease theo event ngăn hai worker cùng xử lý một delivery trùng; delivery trùng đang chạy được chuyển sang retry mà không gọi AI hoặc tăng attempt. Publisher đối soát các event đã gửi nhưng còn dang dở quá hạn để khôi phục sau mất message/DLX hoặc crash. Sự kiện SUCCEEDED/SUPERSEDED/DEAD không tự chạy lại.
- TLS CloudAMQP xác thực certificate/hostname. AI key chỉ gửi tới origin cấu hình, không theo redirect. Không gửi embedding hoặc nội dung địa điểm vào RabbitMQ.
- Thông tin có thể lệch tạm thời giữa PostgreSQL và Qdrant: hệ thống nhất quán sau cùng, không đồng bộ tức thì.

## Theo dõi trạng thái và thời gian

```sql
SELECT publish_status,index_status,count(*) FROM ai_indexing.outbox GROUP BY 1,2;
SELECT event_id,place_id,revision,operation,index_status,processing_attempts,last_error_code
FROM ai_indexing.outbox ORDER BY created_at DESC LIMIT 30;
SELECT event_id,status,queue_wait_ms,api_ms,preprocess_ms,embedding_ms,qdrant_write_ms,end_to_end_ms,replayed
FROM ai_indexing.attempts ORDER BY id DESC LIMIT 30;
```

`queue_wait_ms`: từ tạo sự kiện đến lần nhận đó, gồm chờ publisher/retry. `api_ms`: HTTP + AI; các stage do AI đo. `end_to_end_ms`: từ sự kiện đến kết thúc attempt, không cộng dồn giữa attempts. Stage không chạy/không có số đo là NULL; replay không được diễn giải là lần tạo vector mới. Attempt PROCESSING chưa kết thúc có thể do crash; lần retry tiếp theo có attempt mới.

Retry queue: `PREFIX.text.retry`; dead queue: `PREFIX.text.dead`. Lỗi cấu hình cần sửa trước; không tự động replay DLQ vô hạn. Giữ dữ liệu audit; tự lập chính sách retention trước vận hành dài hạn.

## Dừng

Dừng hai sidecar sẽ để sự kiện mới chờ trong Outbox. Nếu gỡ trigger, các thay đổi sau đó không được ghi sự kiện và cần đối soát trước khi bật lại. Không drop schema hoặc xóa queue để xử lý lỗi thông thường. Không tự chạy migration/reindex toàn catalog khi chỉ muốn restart worker.

## Kiểm chứng ngày 10/12/2026

- 22 test worker/API indexing hồi quy và 12 test PostgreSQL schema tạm đều qua.
- Canary qua RabbitMQ thật → BGE-M3 1024 chiều → Qdrant: tạo mới, sửa text, metadata tái sử dụng embedding, replay, sự kiện cũ, xóa mềm, khôi phục và hard delete. Đã xóa các địa điểm canary; giữ audit Outbox/attempts.
- Kiểm tra HTTP: thiếu key trả 401, event không đăng ký trả 404, đưa operation ảnh vào `/sync` trả 422.
- 564 file backend có sẵn được đối chiếu hash và không thay đổi. Chỉ thêm thư mục `be/indexing/`; không thay env/package/AppModule/repository/service có sẵn.
- Lint/build backend trên Windows bị chặn vì chưa có executable `oxlint` và `nest`; không thay package/lockfile để xử lý ngoài phạm vi.
- Chi tiết đo: `outputs/indexing-implementation/live-smoke.json` và `verification.json`. Không reindex toàn catalog, không gọi Gemini.
