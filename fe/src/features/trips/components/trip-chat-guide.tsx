export function TripChatEmptyGuide() {
  return (
    <div className="rounded-2xl border border-[#D7E3EE] bg-[#EAF0F6]/70 p-3.5 text-xs leading-5 text-slate-700">
      <p className="text-sm font-semibold text-[#1E3A5F]">Mô tả chuyến đi bạn muốn lập</p>
      <p className="mt-1 text-slate-600">Để AI xếp lịch sát nhất, bạn nên cho biết:</p>
      <ul className="mt-1.5 list-disc space-y-1 pl-4 text-slate-700">
        <li>
          <strong>Điểm đến:</strong> thành phố muốn đi (vd: Đà Nẵng, Huế, Đà Lạt)
        </li>
        <li>
          <strong>Thời gian:</strong> số ngày (1–14 ngày), không cần ngày khởi hành
        </li>
        <li>
          <strong>Số người &amp; sở thích:</strong> đi mấy người, ưu tiên biển, ẩm thực hay văn hóa
        </li>
      </ul>
      <p className="mt-2 border-t border-[#D7E3EE] pt-2 text-[11px] text-slate-600">
        Sau khi có lịch, bạn có thể nhắn để thêm/bớt/đổi điểm, chỉnh khung giờ từng ngày hoặc gõ{' '}
        <strong>Hoàn tác thay đổi vừa rồi</strong>.
      </p>
    </div>
  )
}

export function TripChatFooterNote() {
  return (
    <p className="text-[11px] text-slate-500">
      Thay đổi từ AI chỉ áp dụng lên bản nháp hiện tại, không tự lưu cho đến khi bạn bấm <strong>Lưu</strong>.
    </p>
  )
}
