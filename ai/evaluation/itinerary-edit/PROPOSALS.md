# SC13–SC15: Tư vấn, đề xuất và xác nhận sửa lịch

## Nguyên nhân

V1 nhận diện yêu cầu chưa thực thi bằng `readonly_edit_request`, nhưng ánh xạ trực tiếp sang `view_trip`. Nhánh này đọc `result.summary` của lần sửa trước, nên trả lời “Đã cập nhật riêng ngày…” dù người dùng đang yêu cầu đề xuất.

## Thay đổi

- `edit_proposal.py`: đề xuất chỉ tính thử, không ghi `trip_previews`; tra cứu ứng viên từ catalog, kiểm tra tính khả thi và validator hiện có.
- Yêu cầu điểm tâm linh cần bằng chứng trong tên, loại, thẻ hoặc mô tả địa điểm, thông qua bộ từ đồng nghĩa miền du lịch. Không chỉ dựa vào điểm tương đồng.
- Lưu đúng một phương án chờ: ngày, điểm cũ, điểm mới, chủ sở hữu qua conversation, draft ID, phiên bản và tham số chỉnh sửa đã kiểm tra.
- Xác nhận chỉ áp dụng đúng phương án đó qua `ToolRegistry.update_trip`; kiểm tra quyền sở hữu, phiên bản, validator và cơ chế ghi nguyên tử hiện có vẫn được sử dụng. Tính lại khi thực thi vì dữ liệu/định tuyến có thể đã thay đổi.
- Lịch đã đổi, chưa có phương án hoặc không tìm được ứng viên phù hợp: hỏi làm rõ, giữ lịch.
- Hủy thao tác sẽ xóa phương án chờ. Đề xuất mới vô hiệu phương án cũ trước khi truy xuất, kể cả khi tool thất bại.
- Câu hỏi tham khảo không còn đọc lại thông báo thành công của lần sửa trước.

## Kiểm thử

- Bộ sửa lịch: 42/42 PASS trước khi thêm ca ứng viên rỗng; mock LLM/ORS, planner/storage thật trên dữ liệu tổng hợp.
- Regression cuối: 419/419 PASS (`edit-proposal-regression-final.log`). Ca không có ứng viên còn được chạy riêng sau khi bổ sung vô hiệu hóa phương án cũ trước khi truy xuất: PASS (`edit-proposal-empty.log`).
- Gemini thật: `python ai/scripts/evaluate_itinerary_edits.py --proposal`; PASS luồng 2 lượt trên catalog tổng hợp, ORS mock. Kiểm tra đề xuất không ghi lịch, xác nhận chỉ tăng 1 phiên bản, áp dụng đúng điểm, giữ nguyên ngày khác. Kết quả chi tiết: `live-proposal.json`.
- Đây là kiểm chứng luồng điều phối, không phải phép đo độ chính xác tổng quát của LLM hay dữ liệu định tuyến thực.
