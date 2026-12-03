# Chỉnh khung giờ riêng một ngày

## Nguyên nhân

`PlanningEngine.edit` coi toàn bộ điểm của ngày cũ là bắt buộc. Khi thu hẹp khung giờ, lịch có thể không xếp vừa dù người dùng chưa yêu cầu giữ toàn bộ điểm.

## Cách xử lý

- Thử giữ mọi điểm và xếp lại trong giờ mới trước.
- Với yêu cầu đổi giờ thông thường, nếu không vừa thì xếp lại từ các điểm cũ, ưu tiên điểm bắt buộc và điểm phù hợp; không lấy thêm điểm ngoài ngày đó.
- Không bỏ điểm bắt buộc, không tạo ngày rỗng, không sửa các ngày khác.
- Nếu người dùng yêu cầu giữ tất cả điểm, không dùng bước bỏ điểm tùy chọn.
- Kết quả có `last_edit.omitted_optional_places` khi có điểm bị bỏ. Chat hiển thị đầy đủ danh sách này bằng thông báo xác định từ backend, tránh LLM bỏ sót.
- API `DayEdit.allow_optional_removal` mặc định `false`, nên các client cũ vẫn giữ nguyên hành vi bảo toàn địa điểm.

## Kiểm thử

39/39 test trong `test_itinerary_edit_acceptance.py` PASS. Ba ca mới kiểm tra thu hẹp giờ, yêu cầu giữ toàn bộ điểm và bảo toàn điểm bắt buộc. LLM và định tuyến được mock; thuật toán, kiểm tra lịch và lưu dữ liệu dùng triển khai thật trên dữ liệu tổng hợp. Đây không phải xác nhận mọi lịch trên catalog thực đều khả thi.

Regression toàn bộ: 415/415 PASS (`ai/evaluation/edit-window-regression.log`). Ca thu hẹp giờ còn được chạy lại riêng với đúng câu “Ngày 2 tôi chỉ muốn tham quan từ 9h đến 18h.” trên lịch tổng hợp có 3 điểm × 180 phút, PASS: chỉ sửa ngày 2, bỏ điểm tùy chọn không vừa và thông báo tên điểm bị bỏ (`ai/evaluation/edit-window-exact.log`).
