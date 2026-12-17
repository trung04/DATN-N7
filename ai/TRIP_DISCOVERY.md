# Search và Recommendation trong màn hình lịch trình

Frontend giữ bố cục Chat → Bản đồ → Nội dung. Cột nội dung có tab **Lịch trình** và **Kết quả tìm kiếm**. `/search` và `/recommend` gọi API discovery hiện có, không thực thi planner và không đổi lịch đang làm.

## API

`POST /api/v1/ai/explore/chat` trên backend nhận thêm trường tùy chọn `city`:

```json
{"message":"/search Món ăn địa phương","mode":"search","city":"Đà Nẵng","conversationId":"discovery-conversation"}
```

Backend gắn danh tính từ phiên đăng nhập hoặc guest session, chuyển `city` qua `context` đến `POST /api/v1/chat` của AI. Thành phố chuyến đi là ngữ cảnh mặc định; thành phố được nêu rõ trong truy vấn được Gemini trích xuất và ưu tiên. Search thiếu thành phố sẽ hỏi lại, giữ nhu cầu trong hội thoại discovery. Danh tính và phiên bản bản nháp không do Gemini quyết định.

AI gọi `search_places` / `recommend_places`, trả `discovery.pois`. Backend ánh xạ ID và hydrate bằng catalog web để trả hợp đồng `result.type=recommendation`, `result.pois`. Gemini chỉ diễn đạt kết quả có thật. Không lấy địa điểm bằng cách phân tích lại lời đáp.

## Hiển thị và lịch sử

- Dùng lại `ExplorePoiCard`, `PoiResultsMap` và mapper của trang Khám phá.
- Tự mở tab kết quả, cập nhật marker theo đúng lượt đang xem. Kết quả rỗng hoặc lỗi không giữ danh sách/marker của lượt trước.
- Mũi tên `‹ 2 / 3 ›` chuyển giữa các lượt truy vấn đã lưu; không gọi API. “Xem thêm địa điểm” mở thêm thẻ trong cùng lượt.
- `trip-discovery` lưu tối đa 10 lượt trong sessionStorage, tách theo chủ sở hữu và bản nháp. “Mới” xóa lịch sử discovery của chuyến đang làm. Không lưu vào database và không thay đổi schema.
- Chọn “Thêm vào lịch” rồi chọn ngày gửi `/add Tên địa điểm vào ngày N` qua planner hiện có. Không chèn điểm trực tiếp ở frontend. Planner kiểm tra phiên bản, giờ mở cửa, tuyến đường và giới hạn thời gian; chỉ áp dụng preview hợp lệ.
- Thêm thất bại vẫn giữ lịch. Khi nhận preview mới thành công, chuyển về tab Lịch trình.

## Kiểm tra

Unit/integration dùng mock cho Gemini và nghiệp vụ; có kiểm tra city context, quyền người dùng, giữ nguyên lịch khi tìm kiếm, kết quả rỗng, chuyển lịch sử không gọi lại API và gửi yêu cầu thêm theo ngày.

## Tri?n khai ??ng b?

Tri?n khai frontend v? AI-service c?ng phi?n b?n ?? n?t th?m theo ID ho?t ??ng. Backend c?n thay ??i t?y ch?n `city` c?a ExploreChatRequest v? chuy?n n? v?o context; API chat planner gi? nguy?n h?p ??ng message hi?n t?i.

- Kh?ng ??a `.env`, d? li?u database/vector, `outputs/`, c?c worktree `.handoff-*`, log ho?c embedding cache l?n Git.
- Kh?ng c?n reindex, kh?ng ??i ID ??a ?i?m, kh?ng thay schema database cho nh?ng s?a ??i n?y. `day_activity_limits` ???c l?u b?n trong JSON y?u c?u c?a b?n nh?p.
- Khi th?m ?i?m: th? l?ch hi?n t?i, chia l?i th?i l??ng ??c t?nh, th? m? r?ng gi? t?i ?a 2 ti?ng ??n 22h; n?u gi?i h?n ??n t? nh?p ?? preset th? th? n?i ri?ng ng?y ??. Gi? gi? ??ng c?a, d? li?u tuy?n ???ng, th?i l??ng ch? ??nh v? gi?i h?n s? gi? ng??i d?ng n?u r?. Kh?ng ghi thay ??i n?u validator t? ch?i.
- Khi thay ?i?m: h? tr? m?t ?i?m th?nh nhi?u ?i?m; s? l??ng c? th? ph?i ???c ??p ?ng. Gi? c?c ng?y kh?c; x?p l?ch v? validator d?ng c?ng c?ch t?nh gi? ngh?.
- Ki?m tra `/remove` v?i t?n ch?a th?nh ph?, th?m t? Search/Recommendation, thay m?t th?nh nhi?u ?i?m, ??i nh?p ?? v? x?a b?n nh?p sau deploy.
- C?c k?t qu? ki?m tra g?n nh?t: 20 test th?m t? discovery/t?n catalog; 24 test th?m/n?i nh?p ??/ph?n b? th?i l??ng; 56 test ch?nh s?a l?ch. C?c nh?m c? th? tr?ng test, kh?ng c?ng th?nh t?ng s? test duy nh?t. Ch?a ch?y l?i test trong ??t chu?n b? push n?y.

## Gi?i h?n k?t qu? discovery

Search v? Recommendation trong chatbot y?u c?u Top-200 (t?i ?a 200 ?i?m ph? h?p, c? th? ?t h?n n?u b? l?c ho?c relevance guard lo?i ?ng vi?n). Ch?nh s?ch backend ghi ?? limit=10 c?n l?u ? h?i tho?i c? ho?c Gemini tr? v?. Pool MMR c?a lu?ng n?y l? 500; kh?ng thay gi?i h?n ?ng vi?n c?a Trip Planner. `/recommendation` l? alias c?a `/recommend`.

Backend ch?p nh?n t?i ?a 200 m?c discovery. Frontend v?n hi?n th? t?ng nh?m 6 th? qua ?Xem th?m ??a ?i?m?; ?? nh?n to?n b? danh s?ch c?a l??t ??, kh?ng g?i Gemini l?i. LLM ch? nh?n t?i ?a 5 m?c ?? di?n ??t, kh?ng nh?n to?n b? 200 ??a ?i?m.

C?n tri?n khai ??ng th?i AI-service, backend v? frontend. Backend c? c? gi?i h?n 12 m?c discovery s? t? ch?i ph?n h?i 200 m?c. Kh?ng c?n migration hay indexing l?i.
