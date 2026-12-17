/** Present preset selections as conversation, keeping the execution envelope internal. */
export function displayChatMessage(text: string): string {
  const match = /^Đề xuất thêm\s+(.+?)\s+vào lịch trình hiện tại, (chưa áp dụng|áp dụng nếu phù hợp)\. Giữ các (?:(?:địa điểm|điểm) đang có|ràng buộc đã chốt) và kiểm tra khung giờ trước khi đề xuất\.$/iu.exec(text.trim())
  if (!match?.[1]) return text
  const topic = match[1].replace(/^một điểm tham quan\s+(?:về\s+)?/iu, '').replace(/^một quán ăn\s+(?:về\s+)?/iu, '')
  const subject = /^một quán ăn/iu.test(match[1]) ? `một quán ${topic}` : `trải nghiệm ${topic}`
  return match[2] === 'chưa áp dụng'
    ? `Gợi ý thêm ${subject} vào lịch giúp tôi, chưa thay đổi lịch nhé.`
    : `Thêm ${subject} vào lịch giúp tôi nhé.`
}
