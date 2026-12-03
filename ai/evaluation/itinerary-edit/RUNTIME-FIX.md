# Lỗi runtime sau đợt audit chỉnh lịch

Kiểm tra container xác nhận người dùng đã chạy image mới (`9831feb…`), không phải chỉ cần tải lại trang. Đọc SQLite bằng chế độ read-only thấy catalog 6314 điểm, có 7 tên với khóa `folded()` rỗng (tên không có chữ Latin). Bản nháp liên quan vẫn ở version 1. Không chỉnh sửa dữ liệu thật trong quá trình chẩn đoán.

## Lỗi và sửa

1. Pure delete có replacement=None/chuỗi rỗng vẫn chạy tìm named replacement. Các tên có khóa Latin rỗng bị ghép với target rỗng, dẫn tới báo nhiều điểm trùng tên. Chỉ tra tên thay thế khi có replacement thật, dùng khóa Unicode khi tên không có khóa Latin; chuẩn hóa edit strings trắng thành None.
2. Tham số LLM có thể thiếu add_text hoặc dùng required_place_names dù câu rõ ràng thêm một địa điểm vào lịch đang có. Bổ sung mô tả schema/prompt và fallback reference cho hành động thêm tên cụ thể; không chuyển thành thao tác bỏ điểm. Tùy chọn không có ngày vẫn chờ ngày, không tự chọn ngày.
3. Lỗi không xếp được lịch trước đây dùng chung Conflict với stale version. Thêm EditInfeasible: giữ HTTP 409 của API edit, nhưng chatbot phân loại là infeasible và giải thích điều kiện cần điều chỉnh, không báo nhầm phải mở version mới.
4. Yêu cầu chỉnh thất bại có thể lưu unresolved_constraints vào draft và làm bẩn lượt sau. V1 lấy request của active preview làm nguồn chuẩn cho LLM và backend; nhánh edit thất bại không ghi đè request hợp lệ. Bản V2 vẫn giữ cơ chế thu thập yêu cầu riêng bằng opt-in strict mode.
5. Pure remove không thực thi add/replacement tự phát từ LLM nếu người dùng không yêu cầu hành động đó trong câu hiện tại.

Không coi mọi câu “không khả thi” là lỗi: yêu cầu giữ nhiều điểm trong 10 phút cần từ chối/đề nghị điều chỉnh và bảo toàn lịch, không ép thuật toán trả thành công.

## Kiểm thử

Thêm các ca tổng hợp có tên ngoài Latin, blank fields, structured fields sai/thiếu, blocker từ edit thất bại và phân biệt feasibility/version. Không dùng state hội thoại thật làm payload Gemini. Bộ cũ chưa có các điều kiện catalog này nên tỷ lệ PASS trước đó không bảo đảm tình huống runtime đã được bao phủ.

`tests/test_itinerary_edit_acceptance.py` là bộ hiện tại; raw hồi quy mới ở `../planner-audit/edit-runtime-final.json`. Đối chứng Gemini trong `live.json` dùng catalog giả có tên ngoài Latin và câu thêm đầy đủ “vào lịch”; 4 ca PASS, ORS mock, không đại diện cho mọi dữ liệu thật.

Kết quả cuối: **36/36 ca edit PASS**, **37/37 test tập trung gồm hợp đồng HTTP edit PASS**, **412/412 hồi quy PASS, không FAIL/ERROR/SKIP**. `runtime-final.json` tổng hợp assertion và kết quả. Trước sửa, 34 ca có 6 FAIL; test riêng chứng minh LLM nhận blocker không thuộc active plan cũng FAIL trước khi sửa context. Bản sửa cuối giữ cả HTTP 409 cho edit infeasible và phân biệt đúng thông báo chatbot; không giảm assertion về version hoặc bảo toàn request.

Một yêu cầu replay state hội thoại thật sang Gemini đã bị kiểm duyệt tự động chặn vì dữ liệu riêng tư. Không thực hiện lại hoặc đi vòng; tiếp tục bằng fixture giả và đọc code/state local. Không có payload hội thoại thật được gửi bởi bước replay bị chặn.
