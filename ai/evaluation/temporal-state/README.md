# Sửa V1: ngày khởi hành, thời lượng và lời hỏi bổ sung

Bản cập nhật `feature/ai` này chỉ gồm V1 và Guardrails. Số 376 test bên dưới là kết quả workspace đầy đủ có cả V2 thử nghiệm; bản phát hành V1 được kiểm thử riêng, xem `release-validation.json`. Raw planner-audit trong workspace không được đóng gói vào commit này. V2 và giao diện demo giữ ở local.

Kết quả đúng bản phát hành: **310/310 PASS, 0 FAIL/ERROR/SKIP**. Nhóm kiểm thử tập trung V1/Guardrails/ngày giờ/câu hỏi làm rõ: **53/53 PASS**. Không có env thật, API key, database hoặc embedding cache trong commit.

Lỗi được báo: chuyến đi 2 ngày biến thành 3 ngày sau câu “khởi hành 3 ngày nữa”; ngày DD/MM bị đảo; lời trả lời xác nhận sai state và hứa tạo lịch khi chưa đủ dữ liệu; câu “không” ở lựa chọn ưu tiên thời gian bị hiểu rời rạc.

Nguyên nhân và thay đổi:

- `temporal_requirements.py` phân biệt khoảng đợi đến ngày khởi hành với thời lượng chuyến đi. Offset tính bằng ngày hiện tại theo Asia/Ho_Chi_Minh. Ngày số có năm DD/MM/YYYY hoặc ISO là bằng chứng trực tiếp, được ưu tiên hơn trường LLM mâu thuẫn. Câu chỉ bổ sung giờ/ngày không tự thay số ngày đã xác nhận. Yêu cầu tăng thời lượng “ở thêm…” không bị biến thành ngày khởi hành.
- `RequirementExtractor` áp dụng cùng cơ chế sau khi nhận structured fields, trước hợp nhất vào draft. Giữ các kiểm tra ngày không hợp lệ/ngày quá khứ. Không lấy phép tính ngày giờ từ lời văn LLM.
- `DraftPlanningWorkflow` dùng draft đã hợp nhất để xác định thông tin nào đã có, không chỉ xem trường mới của lượt hiện tại. Câu hỏi thu thập chỉ được dùng khi khớp các trường còn thiếu; bỏ phần tường thuật/xác nhận chưa kiểm chứng. Không ghép lời hứa tạo lịch của bước hiểu yêu cầu vào kết quả tool.
- `ChatWorkflow` hiểu “không/không có/tự phân bổ” là không ưu tiên thêm khi **đang chờ duration_focus**; không áp dụng cách hiểu này cho các câu hỏi khác. Không gọi LLM để trích xuất lại tùy chọn rõ ràng này; vẫn có thể gọi LLM trình bày sau khi planner thành công.
- Prompt V1 nhấn mạnh phân biệt offset và duration, DD/MM/YYYY, giữ nguyên trường không thay đổi và không tuyên bố thực thi trước validator.

Với đồng hồ test 03/12/2026, chuỗi:

1. “Lập lịch trình Đà Nẵng 2 ngày cho 2 người, ưu tiên biển và ẩm thực”.
2. “Khởi hành 3 ngày nữa và di chuyển bằng ô tô”.
3. “8h–22h”.
4. “Không” ở câu hỏi ưu tiên thời gian.

Phải tạo **2 ngày**, từ **06/12/2026**, mỗi ngày **08:00–22:00**, duration_focus rỗng. Test cố ý cho LLM trả days=3, ngày đảo hoặc lời “đang tạo lịch” sai để xác nhận backend vẫn giữ dữ liệu đúng. Routing và LLM mock; planner, validator và persistence chạy thật trên catalog test cô lập.

Chuỗi sửa ngày: `12/06/2026` được nhận đúng là 12 tháng 6 và bị báo quá khứ; `06/12/2026` sau đó luôn là 6 tháng 12 dù LLM còn trả ngày cũ. Các trường khác được giữ. Không tự chuyển DD/MM thành MM/DD để né kiểm tra ngày quá khứ.

Test: `tests/test_temporal_conversation_regression.py`; raw hồi quy: `../planner-audit/temporal-state-final.json`. Không dùng mock PASS làm bằng chứng Gemini luôn hiểu đúng. Không chạy thêm Gemini thật do đợt trước gặp quota 429. Bản lịch cũ đã bị tạo sai không tự bị sửa/xóa; người dùng có thể yêu cầu lại đúng số ngày hoặc thử bằng hội thoại mới.

Kết quả cuối: **376/376 PASS**, không FAIL/ERROR/SKIP. Nhóm temporal/natural-chat/time-window đạt **30/30 PASS**; nhóm kiểm tra giữ câu hỏi làm rõ thật và không hỏi lại field đã biết đạt **14/14 PASS**. Đã build/restart riêng AI; kiểm tra trực tiếp helper trong container không gọi LLM. Lần hồi quy trước có một lỗi ở nhánh semantic ambiguity do bỏ qua yêu cầu làm rõ khi state đã có ngày; đã sửa để chỉ bỏ câu hỏi lặp khi lượt hiện tại thực sự cung cấp field hoặc backend đang chờ một field khác, giữ nguyên assertion bảo toàn state và không gọi planner.
