# Audit sửa lịch trình V1

Phạm vi: chatbot V1 với `preview_only=true`, là luồng AI demo và adapter frontend hiện tại. Không sửa frontend/backend hoặc đổi mô hình. Test dùng catalog nhỏ cô lập, ma trận ORS mock; planner, validator, conversation và preview repository chạy thật. Không sửa lịch người dùng thật để làm benchmark.

## Baseline và đối chứng

- Bộ 19 ca ban đầu: **9 PASS / 10 FAIL** trước sửa. `baseline.json` lưu từng test và assertion gốc.
- Sau sửa nhóm đầu: **19/19 PASS**.
- Thêm 6 edge case: **21 PASS / 4 FAIL**; `edge-baseline.json` lưu kết quả trước sửa nhóm này.
- Phát hiện thêm lỗi history ở một nhánh validation trả về sớm: ghi đè câu trả lời trước thay vì thêm lượt mới. Có regression riêng và sửa tại presentation boundary.
- Bộ cuối gồm **28 test sửa lịch, 28/28 PASS**; có thêm kiểm tra phân biệt đổi ngày khởi hành toàn chuyến với tham chiếu ngày cục bộ, và tách “giữ nguyên/không sửa ngày khác” khỏi danh sách ngày cần thực thi. Raw hồi quy toàn hệ thống nằm trong `../planner-audit/itinerary-edit-final.json`.
- Hồi quy cuối **404/404 PASS, 0 FAIL/ERROR/SKIP**. `final.json` tổng hợp kết quả và assertion từng ca sửa lịch. Đã build/restart riêng AI, HTTP smoke V1/V2 thành công; chưa push Git.

Không giảm assertion để đạt PASS. Các kiểm tra quan trọng so sánh ID điểm, số lượng điểm, window, version và nguyên bản các ngày không sửa; không so khớp cứng toàn bộ câu trả lời LLM.

## Nguyên nhân gốc và phần sửa

1. **Ngày lịch bị coi là chỉ số ngày:** `referenced_days` ánh xạ DD/MM/YYYY/ISO sang ngày thật trong lịch, xử lý ngày đầu/cuối. Ngày ngoài chuyến hoặc nhiều ngày sửa cùng lượt yêu cầu làm rõ.
2. **Tham chiếu thứ tự thiếu:** giải được điểm đầu/cuối/thứ N trong đúng ngày đã xác định. Tên vẫn được đối chiếu chính xác/substring/fuzzy duy nhất; mơ hồ không được chọn ngẫu nhiên.
3. **Mất thao tác thêm đang chờ:** pending edit lưu trường thao tác và anchor draft/version. Trả lời ngày không cần lặp lại tên. Không tiếp tục thao tác từ phiên bản cũ sau khi lịch đã bị sửa bên ngoài.
4. **Sửa một ngày thành tạo lại cả chuyến:** daily_window/stops_per_day đi kèm modification_day được chuyển thành day_windows/day_stop_limits; giữ nguyên ngày khác. Phương tiện riêng từng ngày chưa hỗ trợ nên hỏi làm rõ, không tự áp dụng cả chuyến.
5. **Thêm và bỏ trong một lệnh bị xử lý thành chỉ thêm:** resolve điểm cũ và mới trước, thực hiện bằng một DayEdit duy nhất; bất khả thi không persist một nửa.
6. **Thay điểm nhưng không có điểm mới:** query thay thế được tìm ngoài tập chọn ban đầu nhưng vẫn giữ điểm khác; bắt buộc có ít nhất một ứng viên mới thực sự xếp được. Không còn thành công giả bằng cách chỉ bỏ điểm cũ. Điểm thay đã có trong lịch phải được làm rõ, không thêm trùng.
7. **Điều kiện chung bị áp dụng một phần:** nếu cùng lúc đổi điều kiện toàn chuyến và sửa điểm cục bộ, hỏi chọn thao tác trước. Điều kiện loại trừ mâu thuẫn điểm bắt buộc không được tự xóa ràng buộc bắt buộc.
8. **Tên điểm bị hiểu thành sở thích mới:** nhắc tên bãi biển/café trong thao tác sửa không tự thay profile sở thích nếu structured fields không xác nhận thay sở thích.
9. **State sau sửa còn cũ:** thành công phải đồng bộ conversation từ request thực sự đã persist (đặc biệt selected/excluded IDs). Nhánh chỉnh thất bại không ghi điều kiện chưa áp dụng đè lên request hợp lệ.
10. **Tham khảo/negation vẫn làm đổi lịch:** thêm safety fence trước các tác vụ ghi cho câu giả định, chỉ hỏi hoặc chưa áp dụng. LLM vẫn là tầng hiểu intent chính; rule này chỉ hạn chế tác vụ phá hủy khi có tín hiệu rõ ràng chưa cho phép thực thi.
11. **History bị ghi đè khi validation trả sớm:** presentation chỉ thay lời của đúng lượt hiện tại; nếu chưa có lượt đó thì append user/assistant, không sửa câu trả lời cũ.

Các file chính: `app/modules/trip_planner/edit_references.py`, `app/workflows/draft_planning_workflow.py`, `app/workflows/chat_workflow.py`, `app/modules/trip_planner/itinerary_optimizer.py`. Test mới: `tests/test_itinerary_edit_acceptance.py`.

## Gemini thật

`live.json` ghi 4 ca / 5 lượt người dùng (có một ca hỏi tiếp ngày): **4 PASS, 0 FAIL, 0 BLOCKED**. Ghi input, response, tools, attempts, tokens, latency và các điều kiện expected. Các ca là calendar_day, hypothetical, pending_add_day và scoped_window.

Đây là kiểm nghiệm nhỏ, không phải Intent Accuracy trên dữ liệu đại diện. ORS mock và catalog test nên không chứng minh chất lượng semantic replacement hoặc tuyến đường thực tế của toàn bộ dữ liệu hơn 6000 điểm. Đợt live trước bản sửa cuối về history; logic tác vụ của bốn ca không đổi. Bản history cuối có regression offline riêng.

## Giới hạn còn lại

- Nhiều ngày/nhiều thao tác ghi trong một câu được hỏi làm rõ, chưa hỗ trợ batch move/swap tùy ý. Không coi việc hỏi lại an toàn là đã thực hiện batch edit.
- Phương tiện khác nhau từng ngày chưa triển khai.
- Các yêu cầu có điều kiện/hypothetical rõ ràng được giữ ở chế độ tham khảo; người dùng cần yêu cầu áp dụng rõ ràng để thực thi.
- Chất lượng của thay điểm theo mô tả mở phụ thuộc catalog/embedding; chưa có bộ nhãn độc lập chứng minh mọi điểm thay đều đúng sở thích.
- Legacy `preview_only=false` chưa được mở rộng tương đương toàn bộ chức năng sửa preview. Audit này tập trung luồng đang dùng trên giao diện.
- Chưa thử toàn bộ giao diện bằng browser hoặc concurrency nhiều host; các API/invariant và failure paths được kiểm thử riêng.

```powershell
$env:PYTHONPATH='ai;ai/tests'
python -m unittest test_itinerary_edit_acceptance -q
python ai/scripts/audit_planner.py --phase itinerary-edit-final
# Có gọi Gemini thật, chỉ chạy khi cần đo và có quota:
python ai/scripts/evaluate_itinerary_edits.py
```
