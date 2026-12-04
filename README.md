# ExcelInsight Studio

Ứng dụng web chạy **100% trực tiếp trên trình duyệt** (không cần cài đặt, không gửi file lên server) giúp biến mọi file Excel (`.xlsx`, `.xls`) hoặc `.csv` thành báo cáo phân tích thống kê, Insight kinh doanh và Dashboard tương tác chuẩn quản trị.

## Tính năng nổi bật

- **Workbook Audit & Tự chọn Sheet chính:** Tự động quét toàn bộ các sheet trong file Excel, đánh giá mật độ dữ liệu bảng và tự mở sheet dữ liệu chính.
- **Làm sạch dữ liệu không phá hủy (Clean Copy Studio):** Xóa dòng trùng lặp, chuẩn hóa chữ hoa/thường & dấu cách thừa, điền ô trống (Median/Mean/Mode/Không xác định) trên **bản sao riêng**, bảo toàn 100% dữ liệu gốc và cho phép chuyển đổi qua lại bất kỳ lúc nào.
- **Schema Override:** Cho phép đổi nhanh kiểu dữ liệu từng cột (`Numeric / Categorical / Datetime / ID`) ngay trên giao diện.
- **Dashboard tương tác chuẩn BI:**
  - KPI tổng quan kèm **tăng trưởng MoM / YoY** và điểm sức khỏe dữ liệu (`0–100`).
  - **Bộ lọc kép:** Lọc theo khoảng ngày tháng (*30 ngày / 90 ngày / 12 tháng / Tùy chọn*) kết hợp bộ lọc phân loại thời gian thực.
  - Chọn độ mịn trục thời gian (**Ngày / Tuần / Tháng / Quý / Năm**).
  - Hệ biểu đồ **Apache ECharts 5**: Chuỗi thời gian có nhãn điểm cốt lõi & đơn vị đo, Biểu đồ tăng trưởng MoM/QoQ %, **Pareto 80/20** (cột + đường % tích lũy mốc 80%), Cơ cấu tối giản (**Donut ≤ 4 lát cắt**, tự chuyển **Treemap** khi ≥ 5 nhóm), **Histogram + đường mật độ KDE**, Scatter hồi quy tuyến tính OLS và Boxplot.
- **Tự động sinh Insight & Trả lời câu hỏi "TẠI SAO biến động?":**
  - Khung **BLUF** (What – Why – Action) và **SCR** (Situation – Complication – Resolution).
  - **Root-Cause Driver Attribution:** Tự phân rã đóng góp theo từng chiều để chỉ rõ nhóm nào quyết định bao nhiêu % mức tăng/giảm.
  - Phát hiện tính mùa vụ theo quý, Pareto 80/20 chính xác, tương quan Pearson, Outliers (`1.5×IQR`) và tùy chọn hỏi đáp **Gemini AI**.
- **Xuất báo cáo đa định dạng:** **Dashboard HTML độc lập (1 file `.html` tương tác)**, In/Lưu PDF, Excel 3 sheet (`.xlsx`), CSV (UTF-8), Markdown (`.md`) và ảnh PNG từng biểu đồ.

## Cách sử dụng

1. Nhấp đúp [start.bat](start.bat) hoặc mở [index.html](index.html) bằng trình duyệt Chrome / Edge.
2. Kéo thả file `.xlsx`, `.xls`, `.csv` vào khung tải lên (hoặc nhấn chọn 1 trong 2 bộ dữ liệu mẫu để trải nghiệm ngay).
