# Đánh giá LLM và Trip Planner

Mở `/planner-evaluation`, nhập service key và chọn chạy hoặc xem kết quả đã lưu. Mục tiêu ≥95% / 100% là ngưỡng đề xuất, không phải số liệu cài sẵn. JSON báo cáo nằm trong volume AI `data/module-evaluations`, không commit lên Git. Chỉ một job chạy tại một thời điểm.

## LLM

20 case trong `cases.py`, gold do người viết bộ test đặt trước khi chạy. Gemini thật; catalog/vector fixture nhỏ và routing giả lập trong subprocess riêng. Không patch/mock process đang phục vụ chatbot, không gọi ORS hoặc ghi catalog thật. Ngày cố định 24/11/2026. Các case có context kiểm tra đổi số ngày/thành phố, giờ ăn, ưu tiên thời gian; kết quả ghi entity, state, tool và tham số, câu trả lời, token usage thật từ provider và latency.

- Intent Accuracy = số intent đúng / số lượt có kết quả LLM hợp lệ; không tính lượt bypass như phép tính trực tiếp hoặc chặn bí mật là model đã phân loại đúng. Lỗi và số lượt bypass được đếm riêng.
- Slot micro F1: `2TP / (2TP+FP+FN)`, precision/recall cũng xuất trong JSON. Slot là atom `(đường dẫn field, giá trị)`; list tách thành tập giá trị. Chuẩn hóa chữ thường/bỏ dấu; bỏ các field context được echo nhưng không đổi. Chỉ đánh giá các slot nghiệp vụ khai báo trong `metrics.FIELDS`; không tính flag nội bộ như fill_day là thông tin khách cung cấp. Đây là nhãn strict, paraphrase ngoài chuẩn hóa có thể bị chấm sai; cần duyệt nhãn khi làm báo cáo chính thức.
- Tool Calling Accuracy: đúng tool, không gọi tool thừa, tham số gold là subset của request; planner chỉ được gọi một lần. Không có yêu cầu tool thì không gọi tool mới đúng. Tính trên response hợp lệ.
- Task Success Rate: đúng intent, toàn bộ slot gold không thiếu/thừa, tool và tham số đúng, status đúng, có câu trả lời/kết quả (và assertion câu trả lời khi được gán). Mẫu số là toàn bộ 20 case; job chưa hoàn tất không được kết luận đạt mục tiêu.
- Average Token Usage: trung bình trên lượt có usage metadata hoặc bypass LLM hợp lệ (=0). Lượt lỗi không có usage được ghi `null` và loại khỏi mẫu số token, không giả định tiêu tốn 0. Số lượt có/không có phép đo được hiển thị riêng; token split gốc được lưu.
- Average Latency: thời gian HTTP orchestration trên fixture, gồm LLM/retry/tool local, không gồm khoảng giãn 6 giây giữa test. Không phải latency planner trên ORS thật.

Không dùng LLM tự chấm chính mình. Các tiêu chí tự động không đo đầy đủ tính tự nhiên/đồng cảm hoặc mọi dạng hallucination. Nếu 3 lượt liên tiếp provider lỗi, dừng partial để tránh lãng phí quota. Bộ test này chưa có holdout riêng: không dùng nó để vừa tối ưu prompt vừa tuyên bố khả năng tổng quát; bộ TC31–TC85/holdout trước vẫn là bộ riêng.

## Planner

6 kịch bản × 3 thuật toán: nearest_neighbor, greedy_insertion, greedy_2opt. Corpus fixture có gold tags thủ công, cùng directed matrix cố định, BGE thật cho relevance; tất cả thuật toán nhận cùng ứng viên, ma trận và ràng buộc. Không khẳng định fixture là địa điểm thật hoặc travel time là ORS.

- Feasibility Rate: lịch hợp lệ / 5 case kỳ vọng khả thi cho từng thuật toán. Kiểm tra lại độc lập ràng buộc giờ ngày, giờ mở cửa, thứ tự/di chuyển, nghỉ, bữa ăn, chợ đêm/hoàng hôn, điểm bắt buộc, trùng, giới hạn chặng và ngân sách. P06 cố ý không khả thi tách riêng, phải nhận ra thiếu điểm bắt buộc, xem thêm task_success_rate.
- Average Relevance Score: trung bình cosine BGE thô `[-1,1]` giữa vector nhu cầu và địa điểm được chọn, rồi macro-average các case khả thi; không dùng tổng ranking score làm relevance, không phải xác suất.
- Preference Coverage: số gold preference tags có ít nhất một điểm đáp ứng / tổng preference tags của case. Macro-average 5 case. Có nhãn hoàng hôn không thay thế kiểm tra thời điểm; feasibility kiểm tra riêng.
- Total Travel Time: tổng phút di chuyển từng lịch, bảng tổng hợp hiển thị trung bình theo case khả thi, chi tiết giữ từng tổng. Không kết luận thuật toán tốt hơn chỉ vì ít đi lại nếu nó chọn ít điểm hơn.
- Number of Visited Places: số place ID duy nhất mỗi lịch; bảng tổng hợp hiển thị trung bình. Tối đa số điểm không phải mục tiêu duy nhất, phải xét relevance/coverage/feasibility.
- Runtime: chỉ thời gian `PlanningEngine.build`, không gồm tạo corpus, embedding hoặc gọi routing. Preparation time hiển thị riêng. Một lần chạy chưa đủ suy luận thống kê về hiệu năng; có thể chạy lại nhiều lượt và xuất JSON để so sánh.

API: `GET /api/v1/module-evaluations/cases`, `POST /api/v1/module-evaluations {kind:llm|planner}`, `GET /api/v1/module-evaluations`, `GET /api/v1/module-evaluations/{uuid}`. Tất cả yêu cầu `X-API-Key`, trang HTML không chứa key. Không cần ENV mới; LLM dùng Gemini key/model hiện có. Planner dùng model embedding đang nạp. Không tự push các thay đổi UI/báo cáo này lên dev.

## Xem lịch sử không chạy lại

Mở `/planner-evaluation`, nhập service key và chọn **Xem kết quả đã lưu** hoặc **Tải lịch sử**. Bảng lịch sử hiển thị 30 bộ gần nhất, thời gian lưu, loại đánh giá, trạng thái, số test đạt và các chỉ số tóm tắt. Lọc theo LLM/Trip Planner rồi bấm **Mở kết quả** để xem bảng chỉ số và chi tiết từng test; có thể xuất JSON hoặc in PDF.

Tải lịch sử và mở kết quả chỉ gọi GET, không gọi Gemini, không chạy thuật toán và không dùng quota LLM. Kết quả nằm trong thư mục `module-evaluations` bên cạnh database recommendation và tồn tại qua lần khởi động lại khi giữ volume. Bộ cũ chưa có timestamp dùng thời gian sửa file. Các nút chạy test mới được thu gọn riêng trong mục tùy chọn.
