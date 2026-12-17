# Search: bộ đánh giá catalog hiện tại

Runner: `scripts/audit_search_benchmark.py`. Không thay đổi luồng Search production.

## Dữ liệu và nhãn

Snapshot hiện tại có 7.599 địa điểm. Bộ chính gồm 120 truy vấn khám phá, chia đều Đà Nẵng, Hội An và Huế: 45 câu trực tiếp, 45 câu diễn đạt lại, 30 câu nhiều điều kiện. Từng truy vấn có bộ lọc thành phố và loại hình. Những cách diễn đạt cùng nhu cầu nằm cùng split.

Kịch bản được chọn bằng bằng chứng có sẵn trong catalog, thứ tự hash cố định và luân phiên loại địa điểm, trước khi chạy ranker. Không chọn bằng điểm của model. Không yêu cầu phải có đủ 20 đáp án: nhu cầu hiếm vẫn được giữ.

Nhãn silver 0–3 được tạo cho toàn bộ địa điểm hợp lệ trong phạm vi bộ lọc:

- 3: tất cả khái niệm có bằng chứng ở tên/danh mục/thẻ/tiện ích.
- 2: đủ tất cả khái niệm khi bổ sung bằng chứng mô tả.
- 1: chỉ có một phần điều kiện bắt buộc.
- 0: không có bằng chứng trong catalog; không khẳng định địa điểm ngoài đời không đáp ứng.

Quy tắc mới bỏ đoạn địa chỉ trong câu mô tả sinh theo mẫu, tránh coi quán ở Cầu Đôi là cây cầu. Không dùng từ “cổ” đơn lẻ để kết luận địa điểm là di tích, tránh sai với Cổ Cò. Bằng chứng từng trường được xuất cùng nhãn để rà soát. Chưa có thẩm định nhãn độc lập bởi con người.

## Phương pháp đo

MiniLM và BGE-M3 dùng cosine chính xác với vector chuẩn hóa. BM25 dùng k1=1.2, b=0.75. Hybrid hợp nhất Top-100 mỗi nhánh bằng RRF, c=60. Tất cả dùng cùng cột mô tả và cùng tập ứng viên hợp lệ. Không thêm Bayesian Rating, MMR, hay rule tăng hạng tên.

Đây là phép đo offline có kiểm soát; không gọi endpoint Cloud để lấy kết quả xếp hạng. Không đồng nhất thời gian chấm điểm từ vector cache với latency API thực tế. BGE tái sử dụng snapshot vector description-v1; 17 vector thiếu/sai phiên bản được tính riêng cho benchmark, không ghi Qdrant. Lượt kiểm tra riêng đã đối chiếu model và hash mô tả của 7.582 vector Cloud hợp lệ.

Precision@K chia cho K, kể cả trả thiếu kết quả. Recall@K chia cho tổng nhãn >=2. MRR@K lấy nghịch đảo hạng liên quan đầu tiên. nDCG dùng gain `2**grade-1`. Câu không có nhãn liên quan có Recall/MRR không xác định; các báo cáo cũ lưu mẫu số riêng. Không thay chúng thành 1 hay chia theo số kết quả trả về.

## Chạy và xuất kết quả

Trong image AI có model cache sẵn, mount repository vào `/workspace` và cache Hugging Face vào đúng thư mục; có thể tắt mạng hoàn toàn:

```powershell
python ai/scripts/audit_search_benchmark.py --compare-old
```

Runner mặc định đọc snapshot trong `outputs/evaluation-v3-7599`, ghi vào `outputs/search-audit-v4`. `--prepare-only` chỉ tạo kịch bản và nhãn. `--old-only` tiếp tục riêng phép đo đối chứng bộ cũ nếu bộ mới đã hoàn thành.

Đầu ra gồm báo cáo Markdown/HTML, hai bảng mô hình/phương án tại K=5/10/20, CSV chỉ số, truy vấn, nhãn có bằng chứng, ID xếp hạng từng câu và ZIP đóng gói theo danh sách cho phép. Cache vector chỉ phục vụ đánh giá. Không đóng gói `.env`, thông tin đăng nhập, hay lịch sử người dùng.

Giữ bộ hỗn hợp cũ và kết quả tính lại trong `old-query-audit.csv`, `old-metrics-reconciled.csv`. Khi dùng `--compare-old`, `old-controlled/` chứa kết quả chạy bộ cũ với cùng cách truy xuất offline để xem ảnh hưởng của thiết kế bộ đánh giá. Bộ cũ có 22 câu không có đáp án và 30 câu tìm tên; không xóa dấu vết hoặc thay kết quả cũ.

Không so trực tiếp bảng mới với bảng lịch sử trên 6.261 địa điểm để kết luận model cải thiện. Phải ghi rõ phiên bản dữ liệu, phạm vi truy vấn, nhãn silver, đầu vào mô tả, split và cách đo. Mục tiêu của audit là sửa phép đo và nhãn, không bảo đảm các chỉ số tăng.
