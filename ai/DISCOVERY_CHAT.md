# Ba chế độ trong cùng khung chat

Giao diện mở đầu có **Tìm địa điểm · Gợi ý phù hợp · Lập lịch trình**. Hai chế độ
đầu có nhóm lựa chọn thành phố, loại địa điểm, trải nghiệm và mô tả tự do. Gợi ý
có thêm lựa chọn dùng sở thích/lịch sử đã lưu. Không bắt nhập ngày đi hoặc số người
cho Search/Recommendation. Planner giữ nguyên luồng tạo và chỉnh lịch.

## Luồng xử lý

1. FE gửi `chatMode` qua `POST /api/v1/ai/chat`; mặc định `planner` để tương thích.
2. Backend xác thực, gắn danh tính và chuyển `chat_mode` tới AI. Discovery không
   import snapshot hoặc gọi tạo/chỉnh lịch.
3. AI đọc hội thoại của đúng người dùng; giữ `discovery_contexts.search` và
   `discovery_contexts.recommendation` riêng với yêu cầu lịch trình `draft`.
4. Trong mode Search, Gemini chỉ được đề xuất `search_places` hoặc hỏi rõ nhu cầu.
   Trong mode Recommendation, Gemini chỉ được đề xuất `recommend_places` hoặc hỏi rõ.
   Tham số không có user ID, draft ID, API key hay thuật toán do client tùy chọn.
5. Orchestrator kiểm tra schema rồi gọi các tool/module sẵn có:
   Search dùng Hybrid BGE-M3 + BM25; Recommendation dùng `mode=auto`, tự chọn
   content/rating hoặc cá nhân hóa/MMR tùy lịch sử của user đã xác thực.
6. Backend hydrate ID AI sang địa điểm hoạt động trong catalog chính, giữ thứ tự;
   FE hiện thẻ có ảnh và bản đồ. Kết quả rỗng xóa danh sách cũ, không dùng lại kết quả
   của truy vấn trước. Chuyển về Planner vẫn giữ nguyên bản nháp đang làm việc.

Trong hai mode mới, kiểm tra rule về injection, dữ liệu không hợp lệ, toán/lập trình
ngoài phạm vi và chi phí vẫn chạy trước LLM. Bộ ngưỡng embedding cũ được hiệu chỉnh
cho Planner nên không dùng nó để từ chối một yêu cầu discovery; trường hợp chưa rõ
được chuyển đến LLM có allowlist theo mode. Không tuyên bố đã hiệu chỉnh bộ ngưỡng
phân loại ba mode mới.

## Contract

FE → backend (các trường chat cũ vẫn dùng được):

```json
{
  "intent": "trip_planning",
  "chatMode": "search",
  "message": "Tìm quán cà phê yên tĩnh ngắm biển ở Đà Nẵng",
  "conversationId": "optional-existing-conversation"
}
```

`chatMode`: `planner`, `search`, `recommendation`. Backend → AI dùng snake_case
`chat_mode`; `use_llm=true`. Gemini chọn native function và tham số; AI kiểm tra,
gắn user ID rồi mới thực thi registry. Cần env Gemini, PostgreSQL, Qdrant/BGE như
[README](README.md); không cần model mới hoặc index lại dữ liệu.

AI trả thêm `discovery: {mode, pois}`; backend chuyển thành:

```json
{
  "intent": "trip_planning",
  "status": "answered",
  "message": "...",
  "discovery": {"mode": "search", "pois": []},
  "result": {"type": "trip_preview", "preview": null}
}
```

`pois` có cùng schema TravelRecommendation đang dùng (ID địa điểm backend, tên,
ảnh, mô tả, loại, tọa độ, rating và lý do). Tối đa 12 kết quả/lượt chat; mặc định 10.
`preview=null` luôn giữ nguyên lịch; không tự đưa kết quả tìm/gợi ý vào lịch.
Khi cần hỏi rõ hoặc lỗi, không tạo dữ liệu địa điểm thay thế.

Code: `workflows/discovery_chat.py`, module backend `travel-ai`,
`fe/src/features/ai-assistant/discovery-guide.tsx`, `trip-detail-page.tsx`.
Test: `test_discovery_chat_modes.py`, FE guide/workspace, BE facade/contract.
Đã thử Gemini thật trên hai câu giả lập: chọn đúng `search_places` và
`recommend_places`; không gửi hội thoại riêng tư trong phép thử này.

Kiểm chứng ngày 03/12/2026:
- AI discovery: 9/9 PASS; gồm tên thành phố không dấu do LLM trả về.
- FE guide/workspace: 6/6 PASS. BE e2e: 24/24; contract: 4/4 PASS.
- Build AI/backend/frontend thành công. Backend lint: 0 lỗi, 99 cảnh báo.
- Smoke Search qua frontend proxy → backend → Gemini/tool: 9 địa điểm, ID backend,
  `preview=null`, không thay lịch trình.
- Smoke Recommendation sau khi sửa tên thành phố: `answered`, 3 địa điểm được
  backend hydrate vào giao diện, `preview=null`.
- Regression Planner: 22/23 PASS. Test
  `CalendarConversationTests.test_reported_sequence_retains_departure_and_two_trip_days`
  lỗi `KeyError: extraction` khi sửa ngày rồi planner gặp catalog rỗng; chưa được
  khắc phục trong thay đổi giao diện khám phá này. Không kết luận toàn bộ Planner PASS.
