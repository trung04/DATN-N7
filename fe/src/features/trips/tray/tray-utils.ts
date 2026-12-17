export type DeleteTarget = { kind: 'stop' | 'activity'; id: string; stopId?: string }

export function visibleStopNote(note?: string | null) {
  return (note ?? '')
    .replace(/Thời lượng là ước tính theo độ phù hợp nội dung với sở thích[.;]?/gi, '')
    .replace(/Chưa kiểm tra được giờ mở cửa(?:; cần xác nhận trước khi đi)?[.;]?/gi, '')
    .replace(/Thời lượng là ước tính theo ưu tiên thời gian của bạn[.;]?/gi, '')
    .replace(/Thời lượng ước tính đã được phân bổ lại để vừa lịch; không phải thời lượng bắt buộc của địa điểm[.;]?/gi, '')
    .replace(/Thời lượng tham quan là giả định theo loại địa điểm[.;]?/gi, '')
    .replace(/Chưa có điểm xuất phát; không tính chặng đến địa điểm đầu tiên[.;]?/gi, '')
    .replace(/Thời gian di chuyển là ước tính, không phải tuyến đường được xác minh[.;]?/gi, '')
    .replace(/^[\s;,.·-]+|[\s;,.·-]+$/g, '')
}

export function formatTime24h(value: string) {
  return value.slice(11, 16) || '00:00'
}

export function formatShortDate(isoDate: string) {
  const [y, m, d] = isoDate.split('-')
  if (!y || !m || !d) return isoDate
  return `${d}/${m}/${y.slice(-2)}`
}
