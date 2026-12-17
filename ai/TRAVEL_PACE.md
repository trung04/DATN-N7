# Nhịp độ du lịch

Chat dùng `travel_pace`: `relaxed` (tối đa 240 phút), `balanced` (360), `explore` (480), `custom` (khách nhập giới hạn riêng). Mặc định Cân bằng áp dụng cho yêu cầu chat mới khi chưa có giới hạn hoạt động hoặc chế độ ngân sách riêng. Không ghi đè giới hạn đã thu thập chỉ vì người dùng bổ sung thông tin khác.

`daily_window` là khung giờ được phép xếp lịch; nhịp độ không thay trường này. `max_daily_activity_minutes` và `activity_budget_mode=explicit` giới hạn mức hoạt động. Giữ cách tính của planner hiện tại: thời gian tham quan, di chuyển và chờ nằm trong ngân sách; giờ nghỉ mặc định được xử lý riêng theo cơ chế fill_day. Đây không phải chỉ số phút tham quan thuần túy.

Các khoảng 3–4, 5–6, 7–8 giờ trên giao diện mô tả nhịp độ, không là mức tối thiểu phải lấp đầy. Số điểm 2–3, 3–5, 5–7 chỉ là tham khảo, không chuyển thành hard constraint. Thuật toán vẫn kiểm tra thời lượng, di chuyển, giờ mở cửa, bữa ăn và điểm bắt buộc. Không tạo thêm điểm hoặc nới giờ để ép đạt số lượng.

Khách nhập số phút/giờ rõ ràng trong cùng yêu cầu được ưu tiên hơn preset. `custom` chưa có số giờ thì hỏi số giờ cần thiết, không đoán. Chọn nhịp độ khác là một cập nhật yêu cầu, không chỉ đổi lời trả lời.

Frontend thay nhóm Phân bổ thời gian bằng Thư thả / Cân bằng / Khám phá tối đa / Tùy chỉnh. Tùy chỉnh đưa mục Nhịp độ xuống ô chat; khách nhập số giờ và gửi cùng các lựa chọn. Không đổi endpoint hoặc cấu trúc database; trường mới nằm trong JSON yêu cầu đã có.
