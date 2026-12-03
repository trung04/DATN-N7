from PIL import Image,ImageDraw,ImageFont
from pathlib import Path
out=Path('docs/diagrams');out.mkdir(parents=True,exist_ok=True)
W,H=1920,2260
im=Image.new('RGB',(W,H),'#ffffff');d=ImageDraw.Draw(im)
font='C:/Windows/Fonts/arial.ttf';bold='C:/Windows/Fonts/arialbd.ttf'
f=lambda size,b=False:ImageFont.truetype(bold if b else font,size)
def text(x,y,s,size=24,b=False,color='#16334d',anchor=None):d.text((x,y),s,font=f(size,b),fill=color,anchor=anchor)
def box(x,y,w,h,label,fill='#eef5fa',size=24):
 d.rounded_rectangle((x,y,x+w,y+h),radius=12,fill=fill,outline='#8ca6b9',width=2)
 lines=label.split('\n');lineh=size+10
 for i,line in enumerate(lines):text(x+w/2,y+h/2+(i-(len(lines)-1)/2)*lineh,line,size,True,anchor='mm')
def arrow(a,b,y,label,color='#2377aa',dash=False):
 x1,x2=xs[a],xs[b]
 if dash:
  lo,hi=sorted((x1,x2))
  for x in range(lo,hi,16):d.line((x,y,min(x+9,hi),y),fill=color,width=3)
 else:d.line((x1,y,x2,y),fill=color,width=3)
 direction=1 if x2>x1 else -1
 d.polygon([(x2,y),(x2-direction*15,y-7),(x2-direction*15,y+7)],fill=color)
 tw=d.textbbox((0,0),label,font=f(23))[2]
 mid=(x1+x2)/2;d.rectangle((mid-tw/2-8,y-39,mid+tw/2+8,y-9),fill='white')
 text(mid,y-24,label,23,anchor='mm')
def selfbox(lane,y,label,w=310,h=68):box(xs[lane]-w/2,y,w,h,label,'#f0f5f8',23)
def frame(y1,y2,label,color='#e1edf4'):
 
 if y1==750:d.rounded_rectangle((70,y1,1850,1860),radius=10,outline='#b6c8d5',width=2)
 elif y1==975:d.line((70,y1,1850,y1),fill='#b6c8d5',width=2)
 else:d.rounded_rectangle((70,y1,1850,y2),radius=10,outline='#b6c8d5',width=2)
 d.rectangle((71,y1+1,1849,y1+45),fill=color)
 text(90,y1+22,label,22,True,anchor='lm')
text(W/2,48,'SEQUENCE DIAGRAM — CHATBOT LẬP LỊCH TRÌNH',36,True,anchor='mm')
text(W/2,94,'Backend xác thực • AI-service quản lý ngữ cảnh • PostgreSQL chính lưu trạng thái',24,anchor='mm')
xs=[190,570,950,1330,1710]
for i,name in enumerate(['Frontend','Backend','AI-service','PostgreSQL','Gemini']):
 box(xs[i]-130,135,260,78,name,size=28)
 for yy in range(213,2145,19):d.line((xs[i],yy,xs[i],yy+10),fill='#a8b9c6',width=2)
arrow(0,1,285,'1. Tin nhắn + conversationId (nếu có)')
selfbox(1,320,'2. Xác thực phiên đăng nhập\nLấy userId từ phiên',350,86)
arrow(1,2,465,'3. message + userId + conversationId')
arrow(2,3,545,'4. Đọc theo userId + conversationId')
arrow(3,2,615,'5. Yêu cầu đã xác nhận + lịch + pending action',dash=True)
selfbox(2,650,'6. Input / Domain / Security Guardrails',530,68)
frame(750,940,'alt  BLOCK / DIRECT_RESPONSE — không gọi Gemini','#e6f3e9')
selfbox(2,817,'Chuẩn bị phản hồi trực tiếp\nKhông gọi Gemini / tool\nGiữ nguyên trạng thái chuyến đi',620,120)
frame(975,1860,'else  ALLOW / UNCERTAIN — tiếp tục phân tích','#e7effa')
arrow(2,4,1075,'7. Tin nhắn + trạng thái + lịch sử liên quan')
arrow(4,2,1145,'8. Intent + Entities (Structured Output)',dash=True)
selfbox(2,1185,'9. Kiểm tra schema, tham số, quyền\nĐủ thông tin và được yêu cầu thực thi?',570,88)
box(115,1320,690,110,'Thiếu dữ liệu / tham chiếu mơ hồ / chỉ hỏi\n→ Chuẩn bị câu hỏi hoặc lời tư vấn\n→ Không tự tạo hoặc sửa lịch',fill='#fff6df',size=23)
box(865,1320,925,172,'Đủ dữ liệu + có yêu cầu thực thi\nOrchestrator gọi các tool cần thiết:\nSearch / Recommendation → Planner → Validator\nKhông bắt buộc gọi mọi tool trong mỗi lượt',fill='#e8f4ef',size=23)
d.line((xs[2],1273,xs[2],1315),fill='#2377aa',width=3)
text(112,1530,'Tool dùng dữ liệu thật từ PostgreSQL / Qdrant; thời gian và khoảng cách từ ORS.',23)
text(112,1570,'Chỉ báo tạo/sửa thành công khi tool và Validator xác nhận. Lỗi thì giữ lịch hợp lệ cũ.',23)
d.rounded_rectangle((865,1620,1790,1815),radius=10,outline='#b6c8d5',width=2)
text(885,1645,'opt  Cần LLM diễn đạt kết quả',22,True)
arrow(2,4,1722,'Kết quả tool đã rút gọn + yêu cầu người dùng')
arrow(4,2,1790,'Lời phản hồi tự nhiên, không thêm dữ liệu',dash=True)
selfbox(2,1890,'10. Output Guardrails',400,65)
arrow(2,3,2010,'11. Lưu cập nhật nếu có (kiểm tra revision)')
arrow(3,2,2075,'Xác nhận phiên bản; ngăn ghi đè đồng thời',dash=True)
arrow(2,1,2140,'12. message + status + preview + version')
arrow(1,0,2205,'13. Hiển thị chat + lịch trình + Mapbox')
im.save(out/'chatbot-sequence-postgres.png')
print(str((out/'chatbot-sequence-postgres.png').resolve()))
