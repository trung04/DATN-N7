# Gợi ý hành động sau câu trả lời

Giao diện chính hiển thị **AI có thể giúp gì tiếp?** dưới câu trả lời gần nhất.
AI-service tạo gợi ý từ trạng thái thật, không dùng LLM để sinh nút hoặc phân tích
lại câu lệnh khi bấm. Chat gõ tự do vẫn hoạt động như trước.

## Hành vi

- Đang thu thập yêu cầu: chọn ngày, số ngày/người, phương tiện, sở thích, khung giờ hoặc ưu tiên thời lượng.
- Đã có lịch: chọn điểm xem chi tiết; chọn 2–5 điểm so sánh; chọn ngày và giờ để cập nhật; tối ưu toàn chuyến/một ngày.
- Có phương án chờ: áp dụng chính phương án đó hoặc giữ lịch hiện tại.
- Có phiên bản trước: hiện hoàn tác lần sửa cuối.

Mỗi lượt tối đa 4 gợi ý. Tra cứu/so sánh không sửa lịch. Đổi giờ giữ nguyên điểm và
các ngày khác; không xếp vừa thì giữ bản hợp lệ. Thay đổi chỉ cập nhật bản nháp,
vẫn dùng nút Lưu hiện có để lưu lịch chính thức. Chỉnh tay trên FE phải đồng bộ qua
chat trước khi dùng nút cũ.

## API hiện có

AI `POST /api/v1/chat` trả thêm:

```json
{
  "suggested_actions": [{
    "id": "UUID-server-issued",
    "label": "Chi tiết địa điểm",
    "kind": "select",
    "options": [{"id": "UUID-choice", "label": "Ngày 1 · 1. Bãi biển Mỹ Khê"}],
    "minSelections": 1,
    "maxSelections": 1
  }]
}
```

Các kind: `button`, `select`, `compare`, `window`, `date`. `window` có thể kèm
`start`, `end` mặc định. Backend kiểm tra cấu trúc và chuyển `suggested_actions`
thành `suggestedActions` cho FE, không gửi API key hoặc tên tool cho trình duyệt.

FE gọi backend `POST /api/v1/ai/chat`:

```json
{
  "requestId": "UUID-v4-new-for-click",
  "intent": "trip_planning",
  "message": "Chi tiết địa điểm",
  "conversationId": "conversation-id",
  "draftId": "draft-id",
  "expectedVersion": 1,
  "actionId": "UUID-server-issued",
  "actionValues": {"selectedIds": ["UUID-choice"]}
}
```

Backend xác thực và gắn `user_id`; chuyển `actionId`/`actionValues` thành
`action_id`/`action_values`. Giá trị lựa chọn giữ `selectedIds`, `start`, `end`, `date`.
Nút `button` không cần giá trị; đổi giờ truyền `selectedIds` của ngày cùng `start`,
`end` dạng HH:MM; chọn ngày truyền `date` dạng YYYY-MM-DD.
Phản hồi `preview=null` phải giữ lịch đang hiển thị. Bản nháp trả về cần cập nhật
`draftId`/`draftVersion` trước thao tác kế tiếp.

## Kiểm soát và lưu trữ

- Token ngẫu nhiên lưu trong JSON hội thoại PostgreSQL, gắn chủ sở hữu, draft,
  phiên bản và hạn 30 phút. Không cần migration hoặc bảng mới.
- Trình duyệt chỉ gửi ID hành động/lựa chọn đã cấp; không gửi tên tool, user ID
  hoặc tham số tùy ý. Server dựng và kiểm tra contract tool hiện có.
- Nút cũ hết hiệu lực sau khi có bộ gợi ý mới hoặc lịch đổi phiên bản. Lỗi trả
  `needs_clarification` và cấp lại gợi ý theo trạng thái mới nhất.
- Khóa lượt hội thoại và `requestId` chống thao tác đồng thời/chạy lặp.
- Click gọi trực tiếp workflow/registry, không gọi Gemini, kể cả bước diễn đạt.
  Nội dung đọc dùng dữ liệu catalog và nêu rõ phần chưa có.

Code: `tools/suggested_actions.py`, `workflows/chat_workflow.py`,
`fe/src/features/ai-assistant/action-suggestions.tsx`, backend module `travel-ai`.
Kiểm thử: `ai/tests/test_suggested_actions.py`, FE action/workspace tests,
BE `chat-actions.spec.ts` và `travel-ai.e2e-spec.ts`.

Kết quả kiểm tra: 65 test hồi quy AI PASS, sau đó 8 test nút trực tiếp PASS
(spy chặn mọi lời gọi Gemini); backend 3 test contract và 22 test HTTP PASS;
frontend 4 test nút, 3 test workspace và 4 test API PASS. Business routing được
mock khi cần, dữ liệu kiểm thử tách biệt với dữ liệu ứng dụng.
Smoke HTTP thực qua frontend proxy → backend đăng nhập → AI cũng PASS với
chào hỏi → nút chọn thành phố → nút chọn ngày; các phản hồi có `messageSource=workflow`
và giữ `preview=null` khi chưa đủ yêu cầu, không gọi Gemini.
