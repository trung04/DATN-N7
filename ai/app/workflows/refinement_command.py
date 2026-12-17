"""Parse the explicit read-only command envelope emitted by refinement buttons.

This grammar extracts any topic, not a list of canned query answers. Extra
instructions fall back to normal LLM orchestration instead of being discarded.
"""
import re

_COMMAND = re.compile(
    r'\AĐề xuất thêm\s+(.{1,300}?)\s+vào lịch trình hiện tại, (?:chưa áp dụng|áp dụng nếu phù hợp)\. '
    r'Giữ các (?:(?:địa điểm|điểm) đang có|ràng buộc đã chốt) và kiểm tra khung giờ trước khi đề xuất\.\s*\Z',
    re.I | re.S,
)


def refinement_query(message):
    match = _COMMAND.fullmatch(message.strip())
    return match[1].strip() if match else None
