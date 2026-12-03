# Gemini đề xuất tool, AI-service thực thi

`GEMINI_TOOL_CALLING=true` bật native Gemini `functionDeclarations` / `functionCall`.
`false` giữ tuyến Structured Output cũ để đối chứng, không tự fallback khi native thất bại.

Các hàm Gemini được thấy:

- `optimize_trip`: đề xuất tạo lịch/cập nhật yêu cầu toàn chuyến, có thể mới cung cấp một phần yêu cầu.
- `update_trip`: đề xuất sửa lịch đang có; chỉ xuất hiện khi có lịch đang làm việc.
- `get_trip_details`: đọc lịch hiện tại, không sửa.
- `continue_conversation`: phản hồi/hỏi rõ và các điều khiển hội thoại hiện có; không phải công cụ nghiệp vụ mới.

Đây là schema đề xuất dành cho LLM: `fields` là thay đổi yêu cầu/tên địa điểm, không phải
toàn bộ `TripRequest` hay ID do Gemini tự tạo. Adapter đưa kết quả về workflow hiện có.
Workflow gộp yêu cầu đã xác nhận, xác định ngày/địa điểm, gắn danh tính và phiên bản từ server,
kiểm tra dữ liệu bắt buộc rồi mới gọi `ToolRegistry.execute` với schema nội bộ đã có.
Thiếu thông tin thì hỏi, không tự thực thi Planner. Search/Recommendation/routing vẫn là bước nội bộ.

Mỗi lượt chỉ nhận một functionCall trong allowlist. Tên lạ, nhiều call, tham số sai hoặc
cố chèn danh tính/routing bị từ chối. Quyền sở hữu, optimistic locking, validator và Guardrails vẫn giữ nguyên.
Gate theo từng request chặn thực thi tool ghi khác với đề xuất hoặc khi chỉ consult/propose.
ContextVar được reset sau request; không ảnh hưởng người dùng/lượt khác.

Không có vòng lặp agent tự do. Kết quả tool đã kiểm định tiếp tục đi qua response agent hiện có
để diễn đạt, không được LLM tự sửa địa điểm/thời gian. Frontend/backend giữ API cũ.

`save_trip` chưa được cung cấp như native tool vì endpoint internal backend chưa nối đủ.
Người dùng dùng nút Lưu đã có. Chưa viết lại Planner hoặc thêm tool quản lý mới.

Files: `llm/client.py` (native transport), `tools/function_proposals.py` (declarations/adapter),
`tools/llm_selection.py` (gate), `agents/chat_understanding.py`, `tools/tool_registry.py`,
`workflows/chat_workflow.py`. Test: `tests/test_native_tool_calling.py`.

## Ki?m tra ?? ch?y

- 9/9 test native: payload Gemini, allowlist, nhi?u call/t?n l?, tham s? sai, ph?n t?ch consult/propose, reset scope v? c?u b? sung s? ng?y ng?n.
- 13/13 regression PostgreSQL PASS; kh?ng d?ng SQLite cho runtime.
- Gemini th?t ?? nh?n functionDeclarations v? tr? functionCall optimize_trip; ki?m tra c? adapter hi?u y?u c?u ??y ??.
- Lu?ng th?t FE proxy/backend/AI ? ch? ?? native: t?o preview 27.21s, s?a l?n version 2 trong 27.44s, l?u/??c l?i backend PASS; chuy?n ?i th? ?? x?a.
- ??y l? ki?m tra ch?c n?ng, ch?a ph?i benchmark ?? ch?nh x?c ch?n tool tr?n to?n b? h?i tho?i.
- V?n ?? d? li?u ?ng vi?n l?n ??n v? l? h?nh/cho thu? xe v?n c?n; thay c? ch? tool calling kh?ng t? gi?i quy?t ch?t l??ng catalog.

T?i li?u giao th?c: https://googleapis.github.io/js-genai/release_docs/interfaces/types.FunctionCallingConfig.html
