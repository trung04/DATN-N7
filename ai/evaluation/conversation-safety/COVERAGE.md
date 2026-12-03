# Danh mục kiểm thử chatbot lập lịch trình

Không tồn tại bộ test hữu hạn bao phủ mọi ngôn ngữ tự nhiên. Phạm vi được tổ chức theo mục tiêu × trạng thái × ràng buộc × lỗi phụ thuộc. Không mở rộng thành chatbot tìm kiếm/gợi ý độc lập, không thêm nghiệp vụ chi phí.

## Các nhóm phải duy trì

| Nhóm | Trường hợp cần phân biệt | Bộ kiểm thử liên quan |
|---|---|---|
| Phạm vi | Chào/cảm ơn; ngoài phạm vi; phép tính độc lập; phép tính thời gian trong lịch; injection trộn nghiệp vụ | `test_guardrails.py`, `test_planner_only_chat.py` |
| Hình thành nhu cầu | Thiếu ngày/số ngày/giờ/sở thích; bổ sung ngắn; dùng mặc định có xác nhận; yêu cầu mơ hồ | `test_planner_input_gate.py`, `test_natural_planner_chat.py` |
| Thời gian | Ngày tương đối; DD/MM; ngày đã qua; sửa ngày; không biến số ngày chờ thành số ngày đi; khung giờ qua đêm | `test_temporal_conversation_regression.py`, `test_time_window_extraction.py` |
| Ngữ cảnh | Hỏi xen ngang; phủ định; đổi yêu cầu; thông tin mới ghi đè đúng trường; lịch hợp lệ là nguồn dữ liệu chuẩn | `test_itinerary_edit_acceptance.py`, `test_chat_orchestration_contract.py` |
| Tư vấn | Hỏi tác động; so sánh; hỏi tại sao; điều kiện giả định; chưa quyết định; không được ghi lịch | `test_conversation_safety_matrix.py` CS03/04/21/28 |
| Đề xuất | Có/không có câu “chưa áp dụng”; tham khảo cách nói khác; thiếu điểm/ngày; ứng viên không hợp lệ | CS01/02/13/15/20/24/29 |
| Xác nhận | Cách nói khác nhau; không có phương án; xác nhận hai lần; thêm điều kiện khi đồng ý | CS05/06/09/10/12/16/17/19/25/27/31 |
| Vòng đời phương án | Hủy; hết hạn; lịch đã sửa; đề xuất mới thay cũ; lỗi truy xuất không phục hồi phương án cũ | CS07/08/11/14/18/22/23/26/30/32 |
| Tham chiếu | Ngày theo số/chữ/ngày lịch; đầu/cuối/thứ N; tên gần đúng; trùng tên; không chỉ ra được duy nhất | `test_itinerary_edit_acceptance.py` |
| Chỉnh lịch | Thêm/bỏ/thay; thay bằng điểm đã có; đổi giờ riêng ngày; ưu tiên thời lượng; bảo toàn ngày không sửa | `test_itinerary_edit_acceptance.py`, `test_adaptive_visit_duration.py` |
| Ràng buộc | Điểm bắt buộc, loại trừ, giờ mở cửa, nghỉ, giờ ăn, chợ đêm, hoạt động theo thời điểm | `test_trip_constraint_contract.py`, `test_meal_windows.py`, `test_time_suitability.py` |
| Khả thi | Giờ quá ngắn; giữ toàn bộ điểm không vừa; đổi phương tiện; tuyến thiếu dữ liệu; không được nới hard constraint ngầm | `test_trip_planner.py`, `test_planner_hardening.py` |
| Lưu dữ liệu | Bản nháp/bản lưu; phiên bản cũ; hoàn tác; quyền sở hữu; khóa đồng thời; ghi nguyên tử | `test_itinerary_edit_acceptance.py`, `test_chat_orchestration_contract.py` |
| Lỗi phụ thuộc | LLM timeout/503; ORS timeout; ứng viên rỗng; output sai schema; không báo thành công khi thất bại | `test_chat_response.py`, `test_guardrails.py`, CS14/15/23/24 |
| Đầu ra | Không JSON/nội bộ; không bịa điểm/giờ; phản hồi theo kết quả validator; nêu điểm đã bị bỏ | `test_chat_response.py`, `test_itinerary_edit_acceptance.py` |

Các tên bộ test trên là ánh xạ theo chức năng, không có nghĩa mọi tổ hợp trong từng dòng đã được kiểm chứng với LLM thật.

## Giới hạn cần công khai

- Chỉnh nhiều ngày hoặc nhiều thao tác độc lập trong một câu chưa được bảo đảm thực thi nguyên tử đầy đủ. An toàn là hỏi rõ hoặc xử lý từng phần đã được xác nhận, không tự bỏ phần yêu cầu.
- Tư vấn về đông/vắng, thời tiết, khả năng tiếp cận, giờ ngắm cảnh cần dữ liệu kiểm chứng; không coi sở thích là dữ liệu thực tế.
- Bộ từ đồng nghĩa chủ đề tâm linh giúp loại ứng viên sai rõ ràng, không phải bộ phân loại hoàn chỉnh mọi chủ đề.
- Định tuyến trong các test hội thoại mới được mock. Không suy ra chất lượng tuyến ORS thực từ tỷ lệ PASS này.
- Nhóm holdout CS17–CS24 đã được xem trong quá trình sửa lỗi nên không còn là tập đánh giá độc lập. CS25–CS32 được tạo sau vòng chỉnh prompt cuối: 8/8 qua mock; hai ca chạy LLM thật ban đầu 1/2, phát hiện lỗi backend coi trường được nhắc lại là điều kiện mới. Đã sửa và replay 2/2. Vì đã dùng lỗi này để sửa backend, không gọi kết quả replay là đo tổng quát hóa độc lập.

## Cách mở rộng dữ liệu

Mỗi lỗi người dùng cần được chuyển thành ca tổng hợp có cùng trạng thái và ràng buộc, không đưa dữ liệu riêng tư vào API đánh giá. Lưu input, state trước/sau, expected constraints, tool calls, output, nguyên nhân FAIL và split. Kiểm tra bất biến thay vì khớp từng chữ. Chỉ tính chỉ số ngôn ngữ như Intent Accuracy/Extraction F1 khi có nhãn độc lập và đầu ra LLM thật; không lấy test mock làm chỉ số LLM.
