# Bổ sung trải nghiệm và ăn uống vào lịch đang có

Cập nhật chế độ thực thi: nút bổ sung gửi `áp dụng nếu phù hợp`; AI-service đặt `auto_apply_addition=true`, tính phương án, kiểm định rồi áp dụng ngay trong cùng lượt, không yêu cầu xác nhận lặp lại. Yêu cầu tự do thêm ngay được Gemini trích xuất cờ này. Khi khách nói rõ chỉ tham khảo/chưa áp dụng, cờ là false và vẫn dùng luồng đề xuất/xác nhận bên dưới. Quyền tự áp dụng chỉ dùng cho addition/experience_rebuild; không mở rộng sang thay/xóa điểm. Mọi thao tác vẫn kiểm tra chủ sở hữu, phiên bản và tính hợp lệ trước ghi.

Frontend hiển thị hai nhóm câu hỏi sau khi có điểm dừng trong lịch: trải nghiệm và ăn uống. Lựa chọn mẫu gửi một yêu cầu đề xuất, ghi rõ chưa áp dụng. “Khác” đưa ngữ cảnh câu hỏi xuống ô chat chính; gửi xong sẽ xóa ngữ cảnh đó.

Luồng dùng API chat và các tool hiện có, không có endpoint hoặc schema database mới:

1. Nút mẫu và câu trả lời “Khác” gửi lệnh đề xuất có cấu trúc câu xác định. Sau Input Guardrails, AI-service chuyển trực tiếp sang `propose_itinerary_change` mà không gọi Gemini. Nếu người dùng viết yêu cầu tự do hoặc thêm điều kiện ngoài mẫu, Gemini đề xuất tool và trích xuất `fields.add_text`, `modification_day` khi có.
2. `addition_proposal.py` đọc bản nháp theo chủ sở hữu và kiểm tra phiên bản. Nhu cầu ăn uống cụ thể dùng `search_places`; trải nghiệm dùng `recommend_places`. Truy xuất loại các điểm đã có và điểm bị loại trừ, giữ thành phố hiện tại.
3. Phân biệt `addition_kind=experience` (bổ sung sở thích) và `venue` (địa điểm cụ thể). Khi trải nghiệm mới không giới hạn riêng một ngày và khách đã chốt giờ, hợp nhất sở thích rồi dùng `PlanningEngine.build` tạo phương án mới trong các ràng buộc cũ. Điểm bắt buộc, loại trừ, giờ ăn, giới hạn hoạt động và thời lượng chỉ định vẫn được giữ. Nếu khách yêu cầu giữ mọi điểm (`preserve_existing_places=true`), không dùng nhánh thay điểm này.
4. Chưa chốt giờ: `planning_assumptions.daily_window` xác định giờ mặc định; ưu tiên `PlanningEngine.edit` thêm một điểm, giữ toàn bộ điểm cũ và các ngày khác. Thử khung hiện tại trước; nếu không vừa, thử mở rộng riêng ngày đó đến 22:00, không qua đêm. Không tăng giới hạn hoạt động khách đặt; chỉ tính lại ngân sách hoạt động khi chế độ là `auto`. Giờ cũ không rõ nguồn gốc được coi là đã chốt để tránh nới ràng buộc nhầm.
5. Bật `rebalance_visit_durations` riêng cho phương án bổ sung. Thời lượng adaptive ước tính có thể giảm từng 5 phút, giảm điểm ưu tiên thấp trước, tối thiểu 30 phút/điểm tham quan hoặc 45 phút/nhà hàng. Đây là giả định thuật toán, không phải dữ liệu xác minh. Không giảm thời lượng catalog riêng (khác 60 phút mặc định), override của khách hoặc `min_visit_minutes`. Sau khi xếp vừa, phân bổ thời gian dư theo trọng số. Mọi lần thử vẫn kiểm tra giờ mở cửa, bữa ăn, routing và giới hạn ngày.
6. Lưu request và kết quả phương án đã kiểm định với ID bản nháp, phiên bản, ngày và thời điểm tạo; trả `proposal_ready`, nói rõ thay điểm, rút ngắn thời lượng hoặc mở rộng giờ. Các nút Áp dụng/Giữ lịch hiện tại sử dụng cơ chế action hiện có.
7. Xác nhận kiểm tra lại chủ sở hữu, phiên bản và thời hạn 30 phút, kiểm định lại rồi lưu đúng snapshot đã đề xuất thành phiên bản mới, không chạy lại để sinh một phương án khác. Hủy không sửa bản nháp. Phương án thay điểm cũ vẫn tương thích cơ chế `modify_itinerary`.

Để giới hạn latency, truy xuất tối đa 6 ứng viên. Nhánh dựng lại thử tối đa 2 ứng viên; nhánh chèn xét 2 ngày ít điểm nhất (hoặc ngày chỉ định), tối đa 3 cặp ứng viên/ngày, mỗi cặp thử giờ hiện tại rồi khung tạm mở rộng nếu được phép. Không tìm được phương án trong phạm vi này không đồng nghĩa bài toán vô nghiệm. Không tự áp dụng thay đổi hoặc bỏ điểm bắt buộc.

Guard chỉ cho phép tool đề xuất gọi thêm hai tool truy xuất chỉ đọc, không cấp quyền tự áp dụng chỉnh sửa. Thay đổi thông tin chuyến đi hoặc điều kiện chưa rõ trong cùng đề xuất cần được làm rõ trước. Chức năng vẫn phụ thuộc chất lượng trích xuất của Gemini và dữ liệu giờ mở cửa/định tuyến hiện có.

Khi Gemini hết lượt thử lại do 503 hoặc lỗi kết nối, chat trả `status=temporarily_unavailable`, `failure_code=LLM_UNAVAILABLE`. Backend ánh xạ thành `AI_GEMINI_UNAVAILABLE` với thông báo an toàn, phân biệt với lỗi định tuyến và catalog. Lịch hiện tại được giữ nguyên.

Workflow khởi tạo và lưu mã hội thoại trước khi xử lý lượt đầu, để phản hồi lỗi vẫn tham chiếu được hội thoại hợp lệ. Intent bắt đầu chuyến mới được chuyển sang phạm vi tool tạo lịch; không dùng quyền của tool hội thoại để thực thi và không sửa bản lịch cũ. Xung đột được ghi nhận trong log để phân biệt sai phiên bản với sai điều phối tool.
