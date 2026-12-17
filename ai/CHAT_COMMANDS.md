# Lệnh chat và câu trả lời Search / Recommendation

Frontend giữ nguyên lệnh trong `message`. AI-service đọc lệnh trước nhận diện ý định tự do. Gemini trích xuất tham số theo schema của tool được phép; orchestrator kiểm tra quyền sở hữu, phiên bản, ràng buộc và kết quả trước khi thực thi. Câu không có `/` vẫn dùng luồng hội thoại hiện tại.

| Lệnh | Intent | Tool / tác dụng |
| --- | --- | --- |
| `/plan Đà Nẵng 2 ngày` | CREATE_TRIP | `create_itinerary`; nếu đang có lịch thì mở hội thoại mới, giữ lịch cũ |
| `/edit Ngày 2 từ 9h đến 18h` | MODIFY_TRIP | `modify_itinerary` |
| `/add Chùa Linh Ứng vào ngày 1` | ADD_PLACE | `propose_itinerary_change`; kiểm tra và áp dụng nếu phù hợp; chỉ giữ phương án chờ nếu người dùng yêu cầu chưa áp dụng |
| `/remove Điểm đầu tiên ngày 1` | REMOVE_PLACE | `modify_itinerary`; chỉ cho phép thao tác xóa |
| `/replace Điểm đầu ngày 1 bằng một ngôi chùa` | REPLACE_PLACE | `modify_itinerary`; cần rõ cả mục tiêu và phương án thay |
| `/optimize Ngày 2` | OPTIMIZE_ROUTE | `reoptimize_itinerary`; giữ địa điểm và ràng buộc |
| `/compare Mỹ Khê và Mân Thái` | COMPARE_PLACES | `compare_places`, chỉ đọc |
| `/detail Điểm đầu tiên ngày 1` | PLACE_DETAIL | `get_place_details`, chỉ đọc |
| `/summarize` | SUMMARIZE_TRIP | `get_current_plan`, chỉ đọc |
| `/help` | HELP | Trả hướng dẫn trực tiếp, không gọi Gemini |
| `/search Quán cà phê yên tĩnh ở Đà Nẵng` | SEARCH_PLACES | `search_places`, Hybrid BGE-M3 + BM25 |
| `/recommend Nơi yên tĩnh gần biển ở Đà Nẵng` | RECOMMEND_PLACES | `recommend_places`, chế độ auto theo hồ sơ/lịch sử hiện có |

Các lệnh sửa/tối ưu/tóm tắt cần có lịch đang làm việc. Thiếu nội dung, chưa có lịch hoặc lệnh không hỗ trợ thì hỏi lại trước khi gọi Gemini. `/optimize` không có tham số tối ưu toàn lịch; `/summarize` không cần LLM diễn giải tham số. Prompt injection vẫn qua kiểm tra bảo mật trước LLM. Model không được tự đổi sang tool khác hoặc cung cấp user ID, draft ID và phiên bản.

### Phân biệt thao tác `/add`

`/replace` hỗ trợ thay một điểm bằng nhiều điểm. Schema riêng có `count` là số điểm mới chính xác khách yêu cầu (1–10); không nêu số lượng thì thuật toán thử 1–3 điểm phù hợp trong khung giờ hiện tại. Số lượng không vừa hoặc thiếu ứng viên thì giữ nguyên lịch, không tự hạ số lượng. Các điểm giữ lại, các ngày khác, giờ mở cửa và giới hạn hoạt động vẫn phải hợp lệ. Phản hồi nêu tên toàn bộ điểm đã thay vào, lấy trực tiếp từ kết quả được xác nhận.

Lệnh `/add` dùng schema nhỏ riêng cho Gemini, không gửi lại toàn bộ schema ngày/giờ của chuyến đi. Các trường chính: `kind`, `place_name`, `query`, `experiences`, `place_type`, `day`, `apply`, `preserve_existing_places`. Orchestrator chuyển về các field của planner và sử dụng tool hiện có; không có API hoặc bảng mới.

- `/add Nhà hàng Madame Lân vào ngày 1`: `kind=venue`, `place_name` là tên người dùng đưa. Search tìm trong thành phố hiện tại; tên không tồn tại/trùng nhau thì hỏi rõ, không tự lấy địa điểm khác chỉ vì tương đồng cao.
- `/add một quán chay vào ngày 2`: `kind=venue`, `query` là tiêu chí, `place_type=Restaurant`. Tìm ứng viên thật rồi thử chèn vào ngày được chọn, giữ điểm ở các ngày khác.
- `/add tôi muốn trải nghiệm thêm về ẩm thực`: `kind=experience`, `experiences=["ẩm thực"]`, `place_type=Restaurant`. Hợp nhất sở thích cũ và mới, không xóa sở thích cũ. Có thể sắp xếp lại điểm tùy chọn theo các ràng buộc đã chốt; nếu yêu cầu giữ mọi điểm thì chỉ thử chèn.
- Thêm `chỉ tham khảo, chưa áp dụng`: giữ phương án chờ, không ghi lịch. Chỉ áp dụng sau validator và kiểm tra chủ sở hữu/phiên bản.

Tương thích phản hồi LLM cũ chỉ chứa `fields.preferences`: khôi phục thành một yêu cầu bổ sung trải nghiệm từ dữ liệu **của lượt hiện tại**. Không lấy sở thích cũ làm trải nghiệm mới. Lỗi hợp đồng `/add` hỏi rõ tên/loại trải nghiệm, không gán nhầm thành lỗi ngày khởi hành hoặc khung giờ.

## API và tích hợp

Giữ endpoint AI hiện tại `POST /api/v1/chat`, ví dụ:

```json
{"user_id":"authenticated-user","conversation_id":"current-conversation","message":"/remove điểm đầu tiên ngày 1","preview_only":true,"use_llm":true}
```

Các trường `draft_id`, `expected_version` tiếp tục dùng cho lịch đang chỉnh sửa. Backend phải gắn danh tính từ phiên đăng nhập, không tin user ID do trình duyệt tự khai.

Frontend dùng API discovery sẵn có của backend cho `/search`, `/recommend`; truyền nguyên lệnh và mode tương ứng. Các lệnh lập/chỉnh lịch dùng API planner hiện có. Search/Recommendation có ngữ cảnh riêng, không thay lịch đang làm.

Kết quả lệnh thêm `command`, `command_intent`; các trường `status`, `conversation_id`, `trip`, `result`, `discovery` giữ hợp đồng hiện tại. Không lấy metadata lệnh làm bằng chứng thành công: chỉ cập nhật giao diện lịch khi trạng thái và dữ liệu tool xác nhận.

## LLM đầu ra Search / Recommendation

Với `use_llm=true`, sau truy xuất, Gemini viết lời giới thiệu ngắn và mô tả tối đa 5 địa điểm theo thứ hạng. Chỉ gửi những trường công khai cần thiết, không gửi toàn catalog hoặc vector. Toàn bộ danh sách kết quả có cấu trúc vẫn được giữ nguyên để frontend hiển thị địa điểm và bản đồ.

- `message_source=gemini`, `degraded=false`: lời diễn đạt LLM đã qua kiểm tra.
- `message_source=template_fallback`, `degraded=true`: Gemini lỗi hoặc phản hồi không hợp lệ; giữ kết quả truy xuất và dùng thông báo dự phòng.
- `use_llm=false`: dùng trích xuất và lời đáp dự phòng, không gọi Gemini. Các lệnh cần diễn giải tham số phức tạp sẽ yêu cầu bật LLM; `/plan` vẫn có bộ trích xuất offline.

Cấu hình qua môi trường hiện có: `GEMINI_API_KEY`, `GEMINI_MODEL`; không ghi khóa thật vào Git. Command routing không phụ thuộc cờ `GEMINI_TOOL_CALLING` vì task đã được lệnh chỉ định. Cờ này tiếp tục điều khiển hội thoại tự do.
