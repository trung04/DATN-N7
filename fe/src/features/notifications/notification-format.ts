export function formatNotificationText(text: string): string {
  return text.replace(/\bbooking\b/gi, word =>
    word === 'Booking' ? 'Đơn đặt phòng' : 'đơn đặt phòng',
  )
}
