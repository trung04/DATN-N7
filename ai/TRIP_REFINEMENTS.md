# Bổ sung trải nghiệm và ăn uống vào lịch đang có

Cập nhật chế độ thực thi: nút bổ sung gửi `áp dụng nếu phù hợp`; AI-service đặt `auto_apply_addition=true`, tính phương án, kiểm định rồi áp dụng ngay trong cùng lượt, không yêu cầu xác nhận lặp lại. Yêu cầu tự do thêm ngay được Gemini trích xuất cờ này. Khi khách nói rõ chỉ tham khảo/chưa áp dụng, cờ là false và vẫn dùng luồng đề xuất/xác nhận bên dưới. Quyền tự áp dụng chỉ dùng cho addition/experience_rebuild; không mở rộng sang thay/xóa điểm. Mọi thao tác vẫn kiểm tra chủ sở hữu, phiên bản và tính hợp lệ trước ghi.

Frontend hiển thị hai nhóm câu hỏi sau khi có điểm dừng trong lịch: trải nghiệm và ăn uống. Lựa chọn mẫu gửi một yêu cầu đề xuất, ghi rõ chưa áp dụng. “Khác” đưa ngữ cảnh câu hỏi xuống ô chat chính; gửi xong sẽ xóa ngữ cảnh đó.

Luồng dùng API chat và các tool hiện có, không có endpoint hoặc schema database mới:

1. Nút mẫu và câu trả lời “Khác” gửi lệnh đề xuất có cấu trúc câu xác định. Sau Input Guardrails, AI-service chuyển trực tiếp sang `propose_itinerary_change` mà không gọi Gemini. Nếu người dùng viết yêu cầu tự do hoặc thêm điều kiện ngoài mẫu, Gemini đề xuất tool và trích xuất `fields.add_text`, `modification_day` khi có.
2. `addition_proposal.py` đọc bản nháp theo chủ sở hữu và kiểm tra phiên bản. Nhu cầu ăn uống cụ thể dùng `search_places`; trải nghiệm dùng `recommend_places`. Truy xuất loại các điểm đã có và điểm bị loại trừ, giữ thành phố hiện tại.
3. Phân biệt `addition_kind=experience` (bổ sung sở thích) và `venue` (địa điểm cụ thể). Khi trải nghiệm mới không giới hạn riêng một ngày và khách đã chốt giờ, hợp nhất sở thích rồi dùng `PlanningEngine.build` tạo phương án mới trong các ràng buộc cũ. Điểm bắt buộc, loại trừ, giờ ăn, giới hạn hoạt động và thời lượng chỉ định vẫn được giữ. Nếu khách yêu cầu giữ mọi điểm (`preserve_existing_places=true`), không dùng nhánh thay điểm này.
4. Khi chèn thêm điểm, ưu tiên `PlanningEngine.edit` giữ toàn bộ điểm cũ và các ngày khác. Thử khung hiện tại trước; nếu không vừa, tự thử tăng giờ kết thúc riêng ngày đó 60 rồi 120 phút, tối đa 22:00, không đổi giờ bắt đầu. Áp dụng cả khung mặc định và khung đã chọn, trừ khi yêu cầu hiện tại nói rõ giữ nguyên/không mở rộng khung giờ. Không tăng giới hạn hoạt động khách đặt; chỉ tính lại ngân sách hoạt động khi chế độ là `auto`. Phản hồi và `trip.warnings` ghi rõ giờ cũ/giờ mới. Nếu dựng lại theo trải nghiệm không vừa giờ cũ, chuyển sang thử chèn với cơ chế này.
5. Bật `rebalance_visit_durations` riêng cho phương án bổ sung. Thời lượng adaptive ước tính có thể giảm từng 5 phút, giảm điểm ưu tiên thấp trước, tối thiểu 30 phút/điểm tham quan hoặc 45 phút/nhà hàng. Đây là giả định thuật toán, không phải dữ liệu xác minh. Không giảm thời lượng catalog riêng (khác 60 phút mặc định), override của khách hoặc `min_visit_minutes`. Sau khi xếp vừa, phân bổ thời gian dư theo trọng số. Mọi lần thử vẫn kiểm tra giờ mở cửa, bữa ăn, routing và giới hạn ngày.
6. Lưu request và kết quả phương án đã kiểm định với ID bản nháp, phiên bản, ngày và thời điểm tạo; trả `proposal_ready`, nói rõ thay điểm, rút ngắn thời lượng hoặc mở rộng giờ. Các nút Áp dụng/Giữ lịch hiện tại sử dụng cơ chế action hiện có.
7. Xác nhận kiểm tra lại chủ sở hữu, phiên bản và thời hạn 30 phút, kiểm định lại rồi lưu đúng snapshot đã đề xuất thành phiên bản mới, không chạy lại để sinh một phương án khác. Hủy không sửa bản nháp. Phương án thay điểm cũ vẫn tương thích cơ chế `modify_itinerary`.

Để giới hạn latency, truy xuất tối đa 6 ứng viên. Nhánh dựng lại thử tối đa 2 ứng viên; nhánh chèn xét 2 ngày ít điểm nhất (hoặc ngày chỉ định), tối đa 3 cặp ứng viên/ngày, mỗi cặp thử giờ hiện tại rồi khung tạm mở rộng nếu được phép. Không tìm được phương án trong phạm vi này không đồng nghĩa bài toán vô nghiệm. Không tự áp dụng thay đổi hoặc bỏ điểm bắt buộc.

Guard chỉ cho phép tool đề xuất gọi thêm hai tool truy xuất chỉ đọc, không cấp quyền tự áp dụng chỉnh sửa. Thay đổi thông tin chuyến đi hoặc điều kiện chưa rõ trong cùng đề xuất cần được làm rõ trước. Chức năng vẫn phụ thuộc chất lượng trích xuất của Gemini và dữ liệu giờ mở cửa/định tuyến hiện có.

Khi Gemini hết lượt thử lại do 503 hoặc lỗi kết nối, chat trả `status=temporarily_unavailable`, `failure_code=LLM_UNAVAILABLE`. Backend ánh xạ thành `AI_GEMINI_UNAVAILABLE` với thông báo an toàn, phân biệt với lỗi định tuyến và catalog. Lịch hiện tại được giữ nguyên.

Workflow khởi tạo và lưu mã hội thoại trước khi xử lý lượt đầu, để phản hồi lỗi vẫn tham chiếu được hội thoại hợp lệ. Intent bắt đầu chuyến mới được chuyển sang phạm vi tool tạo lịch; không dùng quyền của tool hội thoại để thực thi và không sửa bản lịch cũ. Xung đột được ghi nhận trong log để phân biệt sai phiên bản với sai điều phối tool.


## ??i nh?p ?? sau khi c? l?ch

Y?u c?u ??i nh?p ?? r? r?ng (Th? th?/C?n b?ng/Kh?m ph? t?i ?a), g?m c?u do l?a ch?n UI t?o ra, c?p nh?t y?u c?u to?n chuy?n ?i. ??y kh?ng ph?i thao t?c thay m?t ??a ?i?m. Backend quy ??i l?n l??t 240/360/480 ph?t ho?t ??ng m?i ng?y, t?nh l?i b?ng optimizer v? validator r?i c?p nh?t c?ng draft ID v?i version t?ng; gi? ?i?m ??n, s? ng?y, s? th?ch, khung gi? v? c?c r?ng bu?c b?t bu?c. C?c ?i?m g?i ? c? th? gi?m/t?ng theo nh?p ?? m?i. X?a m?c n?i ho?t ??ng theo ng?y ph?t sinh t? l?n th?m tr??c ?? l?a ch?n nh?p ?? m?i c? hi?u l?c. Y?u c?u ch? tham kh?o ho?c nhi?u thao t?c v?n ?i qua hi?u ng? ngh?a; kh?ng t? ?p d?ng. L?i ho?c phi?n b?n c? kh?ng ghi ?? l?ch h?p l?. Kh?ng g?i Gemini ri?ng cho l?a ch?n nh?p ?? ??n m?c ti?u t? UI.


## S? ?i?m m?c ti?u theo nh?p ??

- Th? th?: 2?3 ?i?m/ng?y; C?n b?ng: 4?5; Kh?m ph? t?i ?a: 5?7. ?i?m g?m c?c ??a ?i?m tham quan v? ?n u?ng trong l?ch, kh?ng t?nh ch?ng di chuy?n/ngh?.
- Optimizer d?ng kho?ng m?m ?? ph?n b? gi?a c?c ng?y v? d?ng th?m ?i?m g?i ? khi ??t ??u tr?n. Gi? gi?i h?n ho?t ??ng 240/360/480 ph?t v? c?c gi?i h?n gi?/??nh tuy?n. N?u kh?ng ?? ?ng vi?n ho?c th?i gian th? tr? l?ch ?t ?i?m h?n k?m c?nh b?o, kh?ng ch?n ?i?m kh?ng h?p l? ?? ?? s? l??ng.
- S? ?i?m c? th? do ng??i d?ng cung c?p ???c ?u ti?n. C?c ?i?m b?t bu?c kh?ng b? lo?i ch? v? v??t kho?ng nh?p ??. L?nh th?m/x?a/thay d?ng s? ?i?m y?u c?u c?a thao t?c, kh?ng b? ch?n b?i kho?ng m?c ??nh; v?n ph?i qua validator. C? ch? n?i nh?p ?? khi th?m ti?p t?c ?p d?ng ri?ng ng?y ???c s?a.


## Khung gi? m?c ??nh theo nh?p ??

| Nh?p ?? | Khung gi? m?c ??nh | ?i?m m?c ti?u | Ng?n s?ch ho?t ??ng |
| --- | --- | --- | --- |
| Th? th? | 09:00?18:00 | 2?3 | 240 ph?t |
| C?n b?ng (ng?m ??nh) | 09:00?20:00 | 4?5 | 360 ph?t |
| Kh?m ph? t?i ?a | 08:00?22:00 | 5?7 | 480 ph?t |

Khung gi? ch? l? kho?ng ???c ph?p x?p l?ch, kh?ng y?u c?u l?p k?n. Input gate ghi provenance trong planning_assumptions.daily_window. ??i nh?p ?? c?p nh?t gi? khi gi? hi?n t?i v?n tr?ng gi? ??nh ch?a ???c x?c nh?n. Gi? ng??i d?ng ?? nh?p (k? c? tr?ng gi? m?c ??nh), gi? ri?ng t?ng ng?y ho?c d? li?u c? kh?ng c? provenance ??u ???c gi?. Ch?a ch?n nh?p ?? th? d?ng C?n b?ng.


## Gi?m nh?p ?? c? ?i?m b?t bu?c bu?i t?i

Th?i gian tr?ng tr??c ho?t ??ng ??u ti?n kh?ng chi?m ng?n s?ch 4/6/8 gi? c?a nh?p ??. Optimizer c? th? d?i gi? b?t ??u th?c t? trong khung cho ph?p ?? gh?p ?i?m ban ng?y v? bu?i t?i; kh?ng b?a tuy?n ho?c gi? m? c?a. Gi? ch? gi?a c?c ?i?m v?n t?nh v?o ng?n s?ch; scheduler v? validator c?ng d?ng quy t?c n?y.

N?u nh?p ?? th?p l?m khung gi? m?c ??nh k?t th?c tr??c ?i?m b?t bu?c bu?i t?i, ch? th? n?i k?t th?c m?c ??nh th?m 60/120 ph?t (kh?ng qu? 22:00), kh?ng t?ng ng?n s?ch ho?t ??ng m?i. Kh?ng n?i gi? ?? ???c x?c nh?n ho?c c?c override theo ng?y. Ch? ghi c?ng b?n nh?p khi ??y ?? ?i?m b?t bu?c v? validator ch?p nh?n; th?ng b?o r? gi? m?c ??nh ???c n?i.
