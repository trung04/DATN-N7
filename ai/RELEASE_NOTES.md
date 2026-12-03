# Bàn giao AI — 03/12/2026

## Nội dung cập nhật

- Hoàn thiện V1 chatbot lập lịch: ngữ cảnh, thời gian, sửa riêng ngày, đề xuất/tham khảo, xác nhận, hủy và phương án hết hạn/khác phiên bản.
- Bao gồm adapter HTTP dành cho backend, boundary đọc/lưu lịch chính thức, SQLite repositories và indexing API có revision/idempotency/timing.
- Bàn giao các API tìm kiếm, Recommendation, đánh giá và V2 thử nghiệm; không thay V1 mặc định.
- Giữ tương thích Recommendation `auto/tfidf/semantic/content_rating/personalized_mmr` và câu tìm kiếm bắt buộc có nội dung. Cập nhật schema địa điểm đầy đủ và các chế độ tìm kiếm thực nghiệm mà không buộc backend đổi mode cũ.
- Thêm README tích hợp, ENV mẫu không có key thật, OpenAPI sinh từ đúng code và schema envelope chat động.

## Loại trừ

- Không thay đổi `be/`, `fe/` hoặc compose của sản phẩm.
- Không push thay đổi trong `ai/app/static/`, các trang `/planner-v2`, `/planner-evaluation`, `/evaluation` và danh sách asset demo mới. Giao diện cũ đã có trên nhánh được giữ nguyên.
- Không có `.env` thật, catalog, SQLite database, ảnh, model weights, Qdrant snapshot hay log local.
- Test UI mới được loại khỏi phạm vi bàn giao. Các assertion nghiệp vụ API, quyền truy cập, phiên bản, thuật toán và persistence vẫn được kiểm tra; không nới để tăng tỷ lệ PASS.

## Tích hợp và giới hạn

Đọc [INTEGRATION.md](INTEGRATION.md) trước khi nối. `GET /openapi.json` hoặc `contracts/handoff.openapi.json` là hợp đồng schema của bản này. Chat response phải xử lý theo `status`, không suy diễn HTTP 200 là đã sửa/lưu lịch.

SQLite local và các API demo/trips không thay thế database chuyến đi chính thức của sản phẩm. `TRIP_BACKEND_URL` cùng hai endpoint nội bộ phía backend cần được cấu hình/triển khai khi sử dụng tool đọc/lưu chính thức. Test adapter dùng backend mock; chưa xác nhận triển khai backend trên server của nhóm.

Các kết quả Gemini trong báo cáo dùng catalog tổng hợp và mock ORS; không coi đó là độ chính xác tổng quát hoặc kiểm chứng mọi tuyến đường thực. Xem [báo cáo hội thoại](evaluation/conversation-safety/README.md) cho kết quả trước/sau và các ca còn giới hạn.

## Kiểm thử bản đóng gói

- Command: `PYTHONPATH=ai;ai/tests python -m unittest discover -s ai/tests -q` from the release worktree.
- Result: **470/470 PASS**, 157.178 seconds. LLM/provider failure cases are mocked; planner/storage and API contracts execute against isolated fixtures.
- Targeted indexing/evaluation/API contracts: **23/23 PASS** before the complete regression.
