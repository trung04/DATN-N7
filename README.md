# DATN-N7 — Tourism App

Monorepo gồm `be/` (NestJS), `fe/` (React + TypeScript) và `ai/` (FastAPI: search, Recommendation, CLIP, trip planner). Web stack và AI stack được deploy độc lập; backend là client duy nhất gọi AI qua API riêng.

## Khởi chạy

Backend trên máy local dùng database web server: xem [WEB_DATABASE_SERVER.md](WEB_DATABASE_SERVER.md) và áp dụng `compose.web-server.yml` cuối cùng. Việc này độc lập với database AI.

Cần Docker Desktop. Từ thư mục gốc:

```powershell
Copy-Item .env.example .env
# Sửa mật khẩu PostgreSQL, AI_BASE_URL, AI_API_KEY và MINIO_ROOT_PASSWORD trong .env.
docker compose -f compose.yml -f compose.web.remote-ai.yml up -d --build
docker compose ps
```

Nếu đã có `.env` được cấu hình thì giữ nguyên, không sao chép đè. Không commit khóa hoặc đưa khóa vào frontend.

### Tự động deploy nhánh `dev`

GitHub Actions kiểm tra PR vào `dev`. Khi push vào `dev` qua hết CI, job `deploy-dev` kết nối SSH tới máy demo và cập nhật backend/frontend của project Compose `datn-n7`.

1. Trên máy demo, giữ `.env` và `be/.env` tại `/opt/tourism-app`. Tài khoản SSH cần đọc được hai file này, ghi được thư mục `.deploy-dev` trong project và chạy được `docker compose`. Cài public key của CI cho tài khoản này.
2. Trong GitHub Settings → Environments, tạo environment `dev` và cho phép deploy từ nhánh `dev`. Khai báo các biến `DEV_SSH_HOST`, `DEV_SSH_USER`, `DEV_SSH_KNOWN_HOSTS` và tùy chọn `DEV_SSH_PORT` (mặc định `22`). Host phải truy cập được từ GitHub-hosted runner. `DEV_SSH_KNOWN_HOSTS` là dòng `known_hosts` chứa public host key đã được đối chiếu trên máy demo.
3. Lưu private key tương ứng vào environment secret `DEV_SSH_PRIVATE_KEY`. Push thay đổi lên `dev` và kiểm tra job `deploy-dev` trong tab Actions.

Script checkout commit đã qua CI vào `/opt/tourism-app/.deploy-dev/source` và dùng lại cấu hình trên máy. Backend chạy migration khi khởi động. Job chỉ báo thành công sau khi `/health` và `/api/v1/places` trả về thành công qua frontend.

| Dịch vụ | Địa chỉ |
| --- | --- |
| Frontend | http://localhost:8080 |
| AI API | Private URL đặt trong `AI_BASE_URL` |
| Backend API | http://localhost:3000/api/v1 |
| Backend Swagger | http://localhost:3000/api/docs |
| MinIO Console | http://localhost:9001 |
| MinIO S3 API | http://localhost:9002 |

Backend NestJS từ `dev` đã có API nghiệp vụ, Swagger, đăng nhập mật khẩu/Google, session xoay vòng trên Redis và phân quyền theo vai trò/chủ sở hữu. Các module bao gồm địa điểm, khách sạn, phòng, tiện ích, người dùng, chủ khách sạn, lịch trình, điểm dừng, hoạt động, chính sách hủy và booking. Xem [backend README](be/README.md) cho hợp đồng API chi tiết.

### AI server riêng

Web Compose không chạy FastAPI hoặc Qdrant và không phụ thuộc việc máy AI đang bật. Đặt private HTTPS/Tailscale endpoint trong `AI_BASE_URL`; `AI_API_KEY` phải trùng `RECOMMENDATION_API_KEY` trên máy AI. Nếu model cần nhiều thời gian, dùng `AI_TIMEOUT_MS=90000` (tối đa `120000`).

Trên máy AI, tạo `ai/.env` từ template và chạy:

```powershell
docker compose --env-file ai/.env -f ai/compose.ai.yml up -d --build
docker compose --env-file ai/.env -f ai/compose.ai.yml ps
Invoke-RestMethod http://localhost:9002/ready
# Sau khi database local đã có danh mục địa điểm.
python ai/scripts/sync_application_catalog.py --ai http://127.0.0.1:9002 --city "Đà Nẵng"
```

AI Compose chạy FastAPI, AI PostgreSQL và Qdrant trên cùng private network. Chỉ cổng FastAPI bind loopback theo mặc định để một private tunnel/Tailscale Serve publish. Xem [hướng dẫn remote deployment](ai/REMOTE_DEPLOYMENT.md). `compose.ai.local.yml` chỉ còn là compatibility overlay trong quá trình chuyển đổi.

Đăng nhập bằng tài khoản du khách để thử **Gợi ý du lịch** và **Trợ lý lập lịch trình**. Gợi ý có thể dùng sở thích đã lưu nếu người dùng bật lựa chọn này. Trợ lý tạo bản nháp theo danh mục có cùng UUID với ứng dụng và dùng luồng lưu lịch trình hiện có khi bấm **Lưu lịch trình**. Lịch có thể dùng tuyến ước tính khi ORS chưa cấu hình và sẽ hiển thị cảnh báo. API bản nháp hiện chưa có giá, nên giao diện hiển thị ngân sách đã nhập và tình trạng chưa có ước tính chi phí.

Lần chạy FastAPI đầu tiên cần tải model BGE-M3. Readiness xác nhận AI PostgreSQL và Qdrant; không gọi dịch vụ sinh nội dung. Đồng bộ thành công và đủ số điểm có tọa độ mới tạo được lịch. Automatic polling/outbox chưa thuộc thay đổi này; phải chạy đồng bộ explicit cho đến khi follow-up đó được triển khai.

## Database and Redis configuration

Backend dùng Web PostgreSQL/PostGIS và Redis. Mỗi lần backend khởi động, TypeORM tự tìm các migration theo mẫu `<timestamp>-<Name>` trong `be/src/database/migrations/` và áp dụng các migration còn thiếu trước khi API nhận request. Khi deploy migration mới qua Compose, build lại image backend để đưa migration vào container. Máy AI dùng PostgreSQL riêng cho catalog mirror và trạng thái AI, cùng Qdrant cho vector index. AI áp dụng các migration trong `ai/migrations/` khi khởi động.

Chạy backend trên host: dùng Node.js 24, tạo `be/.env` theo `be/.env.example`, khởi động hạ tầng bằng `docker compose up -d postgres redis`, rồi chạy `npm ci` và `npm run start:dev` trong `be/`. Trong Compose hiện tại backend và frontend chạy image production và đều được bật mặc định.

Session đăng nhập dùng `AUTH_ACCESS_TTL_MS`, `AUTH_REFRESH_TTL_MS` và `FRONTEND_ORIGIN`. Google login chỉ bật khi có đủ `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`. Booking và SePay Sandbox có các biến được kiểm tra tại startup; xem `be/README.md` và `be/src/config/environment.validation.ts`. Các cấu hình tùy chọn chưa truyền qua Compose có thể dùng khi chạy native hoặc được bổ sung vào môi trường dịch vụ khi triển khai.

PostgreSQL và Redis được publish trên loopback, mặc định lần lượt 5432 và 6379. Dịch vụ backend trong container dùng tên `postgres` và `redis`; chạy trên host dùng `localhost`. Redis cache dùng namespace `tourism:cache`, session dùng `tourism:auth`.

Quản trị viên thiết lập **Cấu hình → Chi trả tự động** để chọn khách sạn, ngày và giờ Việt Nam. Mặc định lịch tắt. Khi bật, backend chốt tuần trước (thứ Hai đến Chủ nhật) hoặc tháng trước, tự lập và duyệt bảng kê cho các đơn đủ điều kiện. Lịch tuần/tháng được lưu trong PostgreSQL và được đọc lại khi backend khởi động. Ngày 29–31 rơi vào tháng ngắn hơn sẽ chạy vào ngày cuối tháng.

Worker BullMQ trong backend dùng Redis hiện có để gửi lệnh qua kênh chi payOS. Bảng kê đã xếp hàng được lưu trong PostgreSQL, nên backend có thể nạp lại công việc sau khi mất kết nối. Quản trị viên có thể chọn **Thử lại chi trả qua payOS** trong chi tiết bảng kê thất bại. Khi kết quả còn chờ xác nhận, worker tra cứu mã lệnh hiện tại. Bảng kê cập nhật trạng thái cho cả quản trị viên và chủ khách sạn.

Quản trị viên có thể gọi `POST /api/v1/admin/settings/automatic-settlements/run-now` với `{"hotelId":"<UUID khách sạn>"}` để xử lý ngay kỳ tuần hoặc tháng trước theo chu kỳ đã cấu hình. API xử lý một khách sạn trong phạm vi đã chọn và giữ nguyên lịch định kỳ. Response trả mã bảng kê (`batchId`) cùng trạng thái tại thời điểm gọi. Nếu chưa có booking đủ điều kiện, `batchId` là `null`. Bảng kê đủ điều kiện được xếp hàng gửi lệnh chi qua payOS.

Recommendation hiện chạy **Content-based + Bayesian rating**: mặc định 75% nội dung BGE-M3 + 25% chất lượng rating/số lượt đánh giá; không có nhu cầu thì xếp theo chất lượng. Không dùng ItemKNN, lịch sử tương tác, điểm khoảng cách hoặc khám phá. Tọa độ vẫn dùng để lọc bán kính. Xem [luồng và công thức](ai/README.md#recommendation).

Frontend được build bằng Vite và phục vụ qua Nginx tại `http://localhost:8080`; đổi cổng bằng `FRONTEND_PORT` trong root `.env`. Nginx chuyển tiếp `/api/` đến `backend:3000` trong mạng Compose. Template `.env.example` dùng `VITE_DATA_MODE=api` và `VITE_API_BASE_URL=/api/v1` để đăng nhập và upload ảnh bằng backend thật. Nếu thay đổi các biến này, build lại frontend bằng `docker compose up -d --build frontend`. Chế độ `mock` chỉ dành cho dữ liệu demo và không tạo phiên đăng nhập backend.

## Lưu trữ

Chủ khách sạn đặt vị trí riêng tại **Khách sạn của tôi → Chi tiết / chỉnh sửa → Vị trí khách sạn** bằng cách chọn ghim trên bản đồ hoặc nhập vĩ độ/kinh độ. Cả hai tọa độ được lưu cùng nhau; xóa vị trí sẽ xóa cả hai. Bản đồ khách sạn và tìm **Gần tôi** chỉ dùng tọa độ của khách sạn, không lấy vị trí điểm tham quan từ `placeId`. Khách sạn chưa đặt vị trí vẫn tìm được theo thành phố/tên. Dữ liệu cũ để trống tọa độ cho đến khi chủ khách sạn xác nhận.

MinIO chạy mặc định cùng Compose, dùng volume `minio_data` tại `/data` để giữ bucket và file qua các lần khởi động lại. Cổng API trên host là `9002` để tránh trùng AI (`9000`); các container trong mạng Compose truy cập S3 qua `http://minio:9000`, region `us-east-1`. Đổi cổng bằng `MINIO_API_PORT` và `MINIO_CONSOLE_PORT` trong root `.env`.

Đăng nhập Console tại `http://localhost:9001` bằng `MINIO_ROOT_USER` và `MINIO_ROOT_PASSWORD` trong root `.env`. Backend nhận ảnh khách sạn qua `POST /api/v1/hotels/:hotelId/images` (multipart, trường `file`) và lưu vào bucket riêng `hotel-images`, tự tạo khi upload đầu tiên. Credentials S3 chỉ nằm ở backend; frontend gửi file đến backend bằng cookie đăng nhập. Chủ khách sạn mở **Khách sạn của tôi → Chi tiết / chỉnh sửa → Ảnh khách sạn** để tải, xem và xóa ảnh; quản trị viên có cùng chức năng trong trang chi tiết hotel. Cần tạo hồ sơ khách sạn trước khi thêm ảnh. Xem [hướng dẫn upload ảnh khách sạn](be/README.md#hotel-image-upload).

Image MinIO được build từ source release `RELEASE.2025-10-15T17-29-55Z` trong [Dockerfile](docker/minio/Dockerfile), theo [hướng dẫn phát hành chính thức](https://github.com/minio/minio/releases/tag/RELEASE.2025-10-15T17-29-55Z). MinIO Community đã chuyển sang phân phối mã nguồn và repository đã được lưu trữ; cấu hình này phục vụ phát triển local. Lần build đầu cần tải Go và các dependency nên có thể lâu; các lần sau dùng cache Docker.

```powershell
docker compose up -d --build minio
docker compose ps minio
docker compose logs --tail 50 minio
```

AI PostgreSQL lưu catalog mirror, interaction, recommendation history, conversation và trip preview. Qdrant chính: `documents_bge_m3` / `dense`; ảnh: `tourism_images_clip_v1`. Route cache vẫn là file riêng tạm thời cho tới khi đổi routing provider. Dữ liệu, cache model và khóa không được đưa vào Git.

Dữ liệu SQLite/Qdrant cũ phải được snapshot và audit trước khi migration. Chạy `ai/scripts/audit_legacy_store.py` ở chế độ read-only; `reconcile_seed_catalog.py` tạo mapping từ ID seed sang Web UUID; `migrate_sqlite_to_postgres.py` mặc định chỉ dry-run và chỉ ghi khi truyền `--apply`. Không bật `--reuse-place-vectors` nếu chưa xác nhận model, dimension, document version và content hash. Sau import, `rebuild_qdrant_from_postgres.py` tạo collection bằng Web UUID và chỉ đánh dấu indexed sau khi đối chiếu đủ point ID.

```powershell
docker compose --env-file ai/.env -f ai/compose.ai.yml logs --tail 100 ai
docker compose --env-file ai/.env -f ai/compose.ai.yml restart ai
docker compose --env-file ai/.env -f ai/compose.ai.yml down
```

Không dùng `down -v` nếu cần giữ AI PostgreSQL, Qdrant, cache tuyến hoặc model cache.

## Phát triển

Backend dùng Node.js 24. Trong `be/`: `npm ci`, `npm run lint`, `npm run build`, `npm test -- --runInBand`, `npm run test:e2e -- --runInBand`. Đọc [AGENTS](be/AGENTS.md), [kiến trúc](be/rules/architecture.md), [REST](be/rules/rest-api.md) và [skill AI integration](be/skills/ai-service-integration/SKILL.md) trước khi thêm module.

AI: cài requirements.txt và requirements-dev.txt rồi từ `ai/` chạy `python -m unittest discover -s tests -q`. Xem [Recommendation](ai/README.md#recommendation), [search](ai/README.md#tim-dia-diem), [CLIP](ai/README.md#tim-anh), [trip planner](ai/README.md#lich-trinh). Hợp đồng [OpenAPI](ai/contracts/openapi.json); runtime tại `/openapi.json`.

Root `.env` được bỏ khỏi Git index trong nhánh tích hợp, chỉ commit template placeholder. Việc này không xóa bí mật đã có trong lịch sử upstream; khóa từng chia sẻ cần được thay tại nơi cấp khóa.

### Quản lý ảnh khách sạn và phòng

Trong **Quản lý phòng → Theo loại phòng**, chủ khách sạn có thể bấm **Thêm phòng** ngay trên dòng của loại đã có. Trong tab **Thông tin**, ô **Loại phòng** cho phép tìm và chọn loại có sẵn hoặc chọn **Tạo loại phòng mới**. Nhập các mã phòng bằng dấu phẩy hoặc xuống dòng. Phòng thêm vào loại cũ dùng cấu hình, tiện nghi và ảnh của phòng mẫu. Khi tạo loại mới, nhập cấu hình và quy định khách cho các phòng đầu tiên. Mỗi phòng vẫn lưu riêng mã phòng và tên loại.

Ô **Từ khóa** tìm theo tên khách sạn hoặc loại phòng. Chế độ **Tất cả phòng** nhận thêm số hoặc mã phòng. Bấm **Tìm kiếm** hoặc Enter để áp dụng từ khóa cùng khách sạn đã chọn.

Tìm địa chỉ khách sạn dùng `GET /api/v1/hotels/location-search?q=...` cho chủ khách sạn/quản trị viên. Chỉ gọi khi bấm tìm hoặc Enter; kết quả cần được chọn trước khi lưu tọa độ. Dữ liệu địa chỉ từ OpenStreetMap được ghi nguồn ngay trong form. Backend cache Redis 24 giờ, giới hạn toàn ứng dụng tối đa một yêu cầu mỗi 1,1 giây, không tự động thử lại. Dịch vụ công cộng chỉ phù hợp lưu lượng vừa phải; tuân thủ [chính sách Nominatim](https://operations.osmfoundation.org/policies/nominatim/): không autocomplete, không tra cứu hàng loạt, cần User-Agent nhận diện ứng dụng. Khi tăng lưu lượng, đổi `HOTEL_GEOCODER_ORIGIN` trong `be/.env` sang máy chủ Nominatim riêng/nhà cung cấp tương thích rồi khởi động lại backend; `HOTEL_GEOCODER_USER_AGENT` phải chứa thông tin nhận diện/liên hệ của ứng dụng.

Khi tạo loại phòng mới, tab **Ảnh phòng** cho phép chọn tối đa 5 ảnh và đặt ảnh đại diện trước khi lưu. Bộ ảnh áp dụng cho từng phòng mới. Nếu tải ảnh lỗi sau khi tạo phòng, nút **Thử tải ảnh lại** tiếp tục tải cho các phòng còn lại.

Chủ khách sạn có thể tải ảnh JPEG/PNG/WebP (tối đa 5 MiB), xóa ảnh và chọn ảnh đại diện tại trang sửa khách sạn hoặc sửa phòng. API ảnh phòng nằm dưới `/api/v1/rooms/:roomId/images`; danh sách/preview của chủ dùng `/api/v1/rooms/mine/:roomId/images`. Không cho sửa ảnh khi khách sạn chờ duyệt. Ảnh seed dùng chung chỉ được gỡ liên kết, không xóa object đang dùng chung.

Giấy tờ pháp lý dùng `POST /api/v1/hotels/:hotelId/documents/upload` với multipart `files` (1–3 ảnh JPEG/PNG/WebP, mỗi ảnh ≤5 MiB) cùng loại, số và ngày giấy tờ. Một giấy tờ chứa tối đa 3 ảnh; `PATCH .../documents/:documentId/upload` sửa thông tin, giữ ảnh cũ khi không chọn file hoặc thay toàn bộ bằng 1–3 ảnh mới. Chỉ chủ sở hữu và quản trị viên được xem ảnh qua API có xác thực; chỉ sửa khi khách sạn là `DRAFT`/`REJECTED`. Ảnh được chuẩn hóa WebP trong MinIO, không lộ object key. Giới hạn proxy 16 MiB chứa cả batch. Migration `1794500014000-AddHotelDocumentFiles` thêm cột JSONB và ràng buộc tối đa 3 ảnh, giữ nguyên các liên kết giấy tờ cũ.
