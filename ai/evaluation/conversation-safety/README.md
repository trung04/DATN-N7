# Kiểm thử và tối ưu hội thoại V1

## Kết quả thực tế

| Phép kiểm tra | Trước | Sau |
|---|---:|---:|
| 16 ca đối chứng điều phối, LLM/ORS mock | 12/16 | 16/16 |
| Toàn bộ ma trận mở rộng, LLM/ORS mock | Không chạy trước trên toàn bộ tập | 33/33 |
| 7 hội thoại với Gemini thật, ORS mock | Vòng tối ưu đầu 5/7 | Vòng thứ hai 7/7 |
| 8 ca giữ riêng mới, kiểm tra điều phối bằng mock | Không dùng chỉnh prompt | 8/8 |
| 2 ca mới với Gemini thật | 1/2 lần đầu | 2/2 sau sửa backend và replay |
| Regression toàn bộ repository AI | 419 test trước lần mở rộng | 452/452 PASS, 130,841 giây |

Tất cả planner, validator và persistence trong các ca mới đều chạy thật trên catalog tổng hợp và SQLite cô lập. Đây không phải 100% độ chính xác chatbot trên mọi người dùng. Hai ca mới đã dùng để sửa lỗi backend thì kết quả chạy lại không còn là holdout độc lập. Không lấy số đo mock làm Intent Accuracy hoặc Extraction F1 của LLM.

Kết quả chi tiết có input, nhóm, split, trạng thái và traceback: `baseline.json`, `optimized-development.json`, `final.json`, `holdout-fresh.json`. Kết quả Gemini có structured interpretation, tool calls, câu trả lời, token và latency: `live.json`, `live-CS25-CS29.json`. Các lần chạy sau được lưu riêng trong `runs/`. Regression toàn bộ lưu ở `regression-final.log`; `metrics.json` tổng hợp số đo từ kết quả thực tế.

## Nguyên nhân lỗi và phần sửa

| Ca | Nguyên nhân | Tầng sửa |
|---|---|---|
| CS02 | Chỉ coi là đề xuất nếu có câu chưa áp dụng | `edit_references.py`, nhận diện read-only |
| CS06 | Xác nhận chỉ được nhận bằng một số mẫu câu; LLM tái tạo lệnh thay vì xác nhận phương án đã có | `Understanding.interaction_mode`, system prompt và context |
| CS07–08 | Hủy bằng cách nói khác không xóa phương án chờ | Structured mode `cancel`, backend xóa pending action |
| CS22 | Từ đề xuất trong lời xác nhận làm bộ chặn nhầm sang read-only | Backend phân biệt xin đề xuất với xác nhận đề xuất cũ |
| CS25 | LLM lặp đúng điểm cũ/mới nhưng backend tưởng đó là điều kiện mới | So sánh trường với phương án đã lưu, không nới validator |
| CS09–10/19/27 | Xác nhận kèm sửa điều kiện có nguy cơ áp dụng một phần | Hỏi làm rõ trước khi ghi, không tự thực hiện phần còn lại |
| CS32 | Phương án có thể tồn tại quá lâu | Hết hạn 30 phút; vẫn kiểm tra phiên bản và quyền truy cập |

Không thêm từng câu test vào prompt. Chỉ bổ sung quy tắc chung về mục đích tương tác, chấp thuận phương án và các trường thay đổi. Có hai vòng chỉnh prompt, sau đó sửa lỗi so sánh ở backend.

## Luồng sau tối ưu

1. Guardrails trước LLM giữ nguyên.
2. Một lượt structured understanding trả intent, các trường yêu cầu và `interaction_mode`: `execute`, `consult`, `propose`, `confirm`, `cancel`.
3. Context gửi LLM có phương án đang chờ dưới dạng ngắn: ngày, điểm cũ/mới, phiên bản; không gửi vector hoặc toàn bộ dữ liệu địa điểm.
4. Consult/propose không ghi lịch. Backend vẫn có hàng rào read-only khi người dùng nói rõ chưa thực thi, kể cả nếu model phân loại sai.
5. Confirm phải khớp phương án hiện có, không thêm điều kiện mới, chưa hết hạn, đúng draft/người dùng/phiên bản. Các trường LLM nhắc lại đúng phương án không bị coi là thay đổi.
6. Thực thi qua ToolRegistry và kiểm tra lịch hiện có. Không hạ điều kiện khả thi để đạt PASS. Thất bại giữ lịch hợp lệ trước đó.

Schema mới tương thích cách khởi tạo cũ vì interaction_mode tùy chọn. Các client vẫn dùng `POST /api/v1/chat`; không cần đổi frontend/backend. Không thêm model, không huấn luyện trọng số, không mở thêm nghiệp vụ chi phí.

## Chạy lại

Tại thư mục gốc, PowerShell:

```powershell
$env:PYTHONPATH='ai;ai/tests'
python ai/scripts/audit_conversation_safety.py --split all --name rerun
python -m unittest discover -s ai/tests -q
```

Gemini thật, chỉ dùng dữ liệu tổng hợp; script nạp cấu hình hiện có từ `.env`, không in API key:

```powershell
$env:PYTHONIOENCODING='utf-8'
python ai/scripts/evaluate_conversation_modes.py
```

Danh mục rộng hơn và phần chưa bảo đảm: [COVERAGE.md](COVERAGE.md). System prompt cuối: `prompt-final.txt`. Không coi danh mục kiểm thử là tuyên bố đã hỗ trợ mọi tổ hợp nghiệp vụ.
