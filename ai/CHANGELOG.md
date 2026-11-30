# AI service — cập nhật 30/11/2026

## Chatbot và LLM orchestration

- Tách năm vai trò prompt: Intent, Requirements, General, Tool Calling và Response. Nhận diện/trích xuất dùng chung một lượt Gemini; sau kết quả tool có tối đa một lượt diễn đạt bổ sung.
- Sinh lời giải thích từ dữ kiện tool thật; giới hạn dữ liệu gửi Gemini, loại vector/ID nội bộ, giữ nguyên kết quả nghiệp vụ. Nếu diễn đạt thất bại, giữ kết quả và dùng thông báo dự phòng.
- Chuẩn hóa câu trả lời ở `message`, giữ `result.answer` để tương thích. Giữ nguyên các cấu trúc danh sách và lịch trình.
- Tiếp tục tác vụ đang chờ bằng `provide_requirements`; hội thoại ngoài phạm vi không gọi tool du lịch. Lưu ngữ cảnh gợi ý riêng với yêu cầu chuyến đi.
- Không thực thi tìm kiếm/chỉnh sửa khi mục tiêu còn mơ hồ. Các điều kiện bắt buộc chưa giải quyết được chặn trước khi tối ưu lịch.

## Sửa trạng thái và yêu cầu chuyến đi

- KEEP: không có giá trị mới/null thì giữ nguyên; SET: cập nhật giá trị mới; CLEAR: `clear_fields` rút các ràng buộc tùy chọn được phép.
- `resolved_constraints` rút đúng từng điều kiện chưa hỗ trợ đã được người dùng yêu cầu bỏ; không tự bỏ các điều kiện khác hoặc coi việc không nhắc lại là rút yêu cầu.
- Sửa lỗi cụm “chưa gồm vé máy bay” làm mất phương tiện ô tô đã khai báo.
- Không hỏi lại một trường vừa được cung cấp hợp lệ; không nói “giữ nguyên lịch hiện tại” khi chưa tạo được lịch.
- Bổ sung ngày tham chiếu theo múi giờ Việt Nam cho trích xuất ngày tương đối; giữ trạng thái khi chỉ thay đổi một phần yêu cầu.
- Giữ ràng buộc theo ngày, loại trừ và ưu tiên khi chỉnh lịch; cập nhật bản xem trước theo phiên bản và chặn kết quả không khả thi.

## Tích hợp

- Endpoint: `POST /api/v1/chat`, header `X-API-Key` bằng `RECOMMENDATION_API_KEY`.
- Bật `use_llm=true` và cấu hình `GEMINI_API_KEY`, `GEMINI_MODEL`. Định tuyến ORS cần cấu hình riêng trong `.env.example`.
- Không bổ sung API key thật, dữ liệu người dùng, database, vector snapshot hay giao diện demo vào bản cập nhật này.
- Cập nhật README và OpenAPI từ đúng ứng dụng bàn giao. Không thay đổi backend, frontend hoặc Docker Compose của dự án.

## Kiểm thử và giới hạn

- Chạy toàn bộ unit test trên bản ghép với dev, trong container không có mạng và không có API key: 250 test, 249 PASS, 1 SKIP, 0 FAIL.
- Trên bản AI local đã thử thêm Gemini thật với tool giả lập: 3 kịch bản/8 lượt hội thoại PASS; xác minh riêng yêu cầu rút ngân sách bằng Gemini thật. Đây là mẫu nhỏ, không phải bảo đảm mọi hội thoại đều chính xác.
- Chưa bảo đảm tổng ngân sách khi thiếu dữ liệu giá; bỏ riêng ràng buộc ngân sách không được làm mất các sở thích và điều kiện còn lại.
- Bước diễn đạt có thể sử dụng thông báo dự phòng nếu lỗi model hoặc không đạt kiểm tra; dữ liệu lịch gốc vẫn được giữ nguyên.

## Bản sửa tiếp theo: ưu tiên thời gian và diễn giải theo ngày

- Không hỏi lại ưu tiên phân bổ thời gian đã nêu rõ trong yêu cầu tạo lịch.
- Diễn giải từng ngày theo lịch thật, bao gồm buổi tối và các ngày sau ngày thứ ba.
- Bổ sung metadata hiển thị địa điểm từ catalog bằng truy vấn theo nhóm; không xuất vector.
- Thêm regression cho việc LLM bỏ sót ưu tiên thời gian và dữ kiện diễn giải nhiều ngày.
