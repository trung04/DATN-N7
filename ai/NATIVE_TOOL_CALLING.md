# Gemini đề xuất tool, AI-service kiểm tra và thực thi

`GEMINI_TOOL_CALLING=true` bật native `functionDeclarations` / `functionCall`.
`false` giữ Structured Output cũ để đối chứng; không tự fallback khi native lỗi.
Cần cấu hình `GEMINI_API_KEY`, `GEMINI_MODEL`, `AI_DATABASE_URL`, ORS và Qdrant theo AI README.
Không commit `.env` hoặc gửi khóa xuống frontend.

## Bộ công cụ

| Tool | Hành vi |
|---|---|
| `get_current_plan` | Đọc bản nháp thuộc người dùng, không ghi lịch. |
| `create_itinerary` | Thu thập và kiểm tra yêu cầu, tạo bản nháp bằng Planner hiện có khi đủ thông tin. |
| `modify_itinerary` | Giải quyết ngày/địa điểm, chạy edit và validator trước khi ghi phiên bản mới. Thay đổi yêu cầu chung dùng lại workflow cập nhật. |
| `propose_itinerary_change` | Tìm và chạy thử phương án thay thế; chỉ lưu pending action, chưa sửa lịch. |
| `confirm_pending_change` | Áp dụng chính DayEdit đã lưu nếu đúng chủ sở hữu, draft, phiên bản và chưa quá 30 phút. |
| `cancel_pending_change` | Xóa đề xuất/thao tác đang chờ, giữ nguyên lịch. |
| `undo_last_change` | Khôi phục bản trước thành phiên bản mới tăng dần; không thay lịch đã lưu bên backend. |
| `reoptimize_itinerary` | Tối ưu toàn chuyến hoặc một ngày, giữ địa điểm của từng ngày và các điều kiện. Chỉ ghi sau khi mọi ngày thành công. |
| `get_place_details` | Tra cứu thông tin một địa điểm theo tên hoặc tham chiếu trong lịch; dữ liệu thiếu được ghi rõ, không sửa lịch. |
| `compare_places` | So sánh 2–5 địa điểm theo mô tả, giờ mở cửa, thời lượng, rating, tiện ích, địa chỉ, chủ đề hoặc đối tượng phù hợp. Không hỗ trợ chi phí. |

Gemini còn thấy `continue_conversation` để giao tiếp/hỏi rõ/bắt đầu chuyến đi mới.
Chưa có lịch vẫn mở hai tool tra cứu/so sánh để tư vấn xây dựng chuyến đi, cùng `create_itinerary` và `continue_conversation`.
Search, Recommendation và routing là công cụ nội bộ của Planner.

## Tham số và API tích hợp

LLM chỉ truyền thay đổi yêu cầu, tên địa điểm, chế độ tương tác và lời trả lời.
LLM không truyền danh tính, draft ID hay phiên bản. Orchestrator lấy các giá trị này
từ caller xác thực và conversation PostgreSQL, giải quyết tham chiếu rồi gọi registry.

```python
registry.execute('get_current_plan', {'draft_id': draft_id})
registry.execute('create_itinerary', {'request': validated_trip_request})
registry.execute('modify_itinerary', {'draft_id': draft_id, 'day': 2, 'edit': validated_day_edit})
registry.execute('propose_itinerary_change', {'body': owner_bound_chat_request, 'fields': requirement_changes})
registry.execute('confirm_pending_change', {'body': owner_bound_chat_request})
registry.execute('cancel_pending_change', {'body': owner_bound_chat_request})
registry.execute('undo_last_change', {'draft_id': draft_id, 'expected_version': version})
registry.execute('reoptimize_itinerary', {'draft_id': draft_id, 'expected_version': version, 'day': 2})
registry.execute('get_place_details', {'place_name': 'Bãi biển Mỹ Khê', 'city': 'Đà Nẵng'})
registry.execute('get_place_details', {'draft_id': draft_id, 'day': 1, 'position': 1})
registry.execute('compare_places', {'place_names': ['Bãi biển Mỹ Khê', 'Chùa Linh Ứng'], 'city': 'Đà Nẵng', 'criteria': ['rating', 'duration_minutes']})
```

Đây là hàm nội bộ, không phải endpoint công khai mới. FE/BE dùng API chat hiện tại.
AI trả `conversation_id`, `status`, `message`, `trip` khi có lịch.
Lấy `trip.version` mới cho lượt sau; phản hồi không có `trip` thì giữ lịch đang hiển thị.
Trạng thái: `needs_clarification`, `proposal_ready`, `cancelled`, `preview_created`,
`preview_updated`, `preview_viewed`, `temporarily_unavailable`.

Hai tool thông tin trả `status=answered`, `result.facts` (danh sách thông tin công khai),
`result.total`; so sánh có thêm `result.comparison_criteria`. Mỗi địa điểm có `missing_fields`;
`null` là chưa có dữ liệu, không được coi là không có tiện ích. Tên không tìm thấy hoặc
trùng tên trả `needs_clarification`, có thể kèm `candidates` (tên/thành phố/địa chỉ).
Không trả vector, ID nội bộ hay giá. `draft_id` tùy chọn được server gắn, kiểm tra chủ sở hữu
trước khi dùng tham chiếu như “điểm đầu tiên ngày 1”. Ngoài lịch, tên được đối chiếu
chính xác sau chuẩn hóa dấu/chữ hoa; trong lịch dùng bộ giải quyết tham chiếu hiện có.
Với câu hỏi về vị trí trong lịch, dùng `day` và `position` (đều bắt đầu từ 1), không
đoán tên từ tóm tắt lịch. Tên và vị trí mâu thuẫn sẽ hỏi rõ. Tool tra cứu không cần
xác nhận trước khi đọc. Phản hồi chỉ hứa “sẽ kiểm tra” bị loại và thay bằng dữ liệu
catalog hiện có. Phần diễn đạt cũng kiểm tra địa điểm thuộc đúng ngày.

Đã kiểm tra Gemini thật trên hai lượt hội thoại giả lập: yêu cầu xem điểm đầu ngày 1
và câu xác nhận sau một lời hứa tra cứu chưa hoàn thành; cả hai chọn
`get_place_details(day=1, position=1)` và không thay đổi lịch. Không gửi lịch sử thật trong phép thử này.

Kiểm tra bổ sung: 39 test về tra cứu/so sánh, native routing, registry và diễn đạt PASS;
LLM mock, chưa coi là benchmark chọn tool bằng Gemini thật. Code: `tools/place_consultation_tools.py`;
test: `tests/test_place_consultation_tools.py`.

Mỗi lượt tối đa một functionCall trong allowlist. Tham số sai/tên lạ/nhiều call bị từ chối.
Gate phân biệt đọc/đề xuất/ghi; scope reset sau request. Repository kiểm tra quyền và CAS
độc lập với prompt. Xác nhận dùng chính phương án đã lưu, không tái tạo từ LLM.
Lỗi provider/thuật toán/validator giữ bản hợp lệ. Response agent chỉ diễn đạt kết quả.
Lưu chính thức vẫn bằng nút Lưu; chưa mở native save tool.

## Phạm vi và kiểm thử

Đề xuất hiện hỗ trợ **thay một địa điểm bằng phương án khác**. Đề xuất chưa biểu diễn
được sẽ hỏi rõ và không ghi lịch. Tối ưu lại giữ ngày của từng điểm; muốn đổi điểm/ngày
dùng `modify_itinerary`.

- `tests/test_itinerary_tools.py`: contracts, danh tính, context, phiên bản, provider lỗi và bảo toàn lịch.
- `tests/test_native_tool_calling.py`: payload Gemini, allowlist, schema, gate, bổ sung yêu cầu.
- `tests/test_itinerary_edit_acceptance.py`: Planner/storage thực trên fixture; LLM/ORS mock;
  đọc → tối ưu → hoàn tác, đề xuất → hủy/xác nhận, stale/expired và các regression chỉnh lịch.

Kết quả mock không chứng minh độ chính xác chọn tool của Gemini thật.
Kiểm tra ngày 03/12/2026: 64 test native/registry/chỉnh lịch PASS trong 54,249 giây;
sau chỉnh sửa giữ số điểm `fill_day`, chạy thêm 12 test liên quan PASS trong 3,484 giây
(có 1 tình huống mới và các test kiểm tra lại). LLM và ORS được mock, không tiêu quota API.
Code chính: `tools/itinerary_tools.py`, `tools/function_proposals.py`, `tools/llm_selection.py`,
`tools/tool_registry.py`, `workflows/chat_workflow.py`, `workflows/draft_planning_workflow.py`,
`workflows/edit_proposal.py`. Giữ các tool tên cũ để tương thích caller nội bộ.
