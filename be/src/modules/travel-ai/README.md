# Travel chat trên giao diện lập lịch

`POST /api/v1/ai/chat` yêu cầu phiên đăng nhập du khách. Client gửi:

```json
{"message":"Lập lịch Đà Nẵng 3 ngày","conversationId":"UUID nếu đang tiếp tục","draftId":"UUID nếu đang sửa lịch","expectedVersion":1}
```

Lượt đầu chỉ cần `message`; bỏ các trường tùy chọn chưa có. Backend lấy `user_id` từ phiên đăng nhập, không nhận danh tính/service key do frontend cung cấp. Client AI dùng `AI_BASE_URL`, `AI_API_KEY`, `AI_TIMEOUT_MS`; với chat và định tuyến nên đặt timeout 120000 ms. Gemini/ORS được cấu hình trong AI service.

Phản hồi công khai có `conversationId`, `message`, `status`, `saved` và `plan` nếu tạo/chỉnh lịch thành công. Runtime contract kiểm tra chủ sở hữu, thứ tự ngày/giờ, tọa độ và số lượng trước khi trả dữ liệu cho frontend. Không chuyển tiếp extraction, vector hay khóa nội bộ.

Frontend ánh xạ `plan` vào mẫu lịch hiện tại: tab ngày, địa điểm, giờ bắt đầu/kết thúc, cảnh báo. Giá chưa biết giữ `null`; không suy ra chi phí. Lượt hỏi bổ sung hoặc lỗi không thay bản lịch đã có.

Nút **Lưu lịch AI** gửi yêu cầu lưu qua chatbot; hiện lưu trong kho lịch AI, chưa tự tạo bản ghi tại danh sách Chuyến đi PostgreSQL. Các thao tác lưu lịch backend cũ vẫn dùng API itinerary hiện có.

Kiểm thử: `travel-chat.contract.spec.ts`, `test/travel-ai.e2e-spec.ts`; frontend: `planner-chat.test.ts` và `planner-chat-panel.test.tsx`.
