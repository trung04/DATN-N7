"""Brief grounded fallback when optional LLM presentation is unavailable."""
def plan_message(trip):
    paragraphs=[]
    for day in trip.get('days',[]):
        names=[a['name'] for a in day.get('activities',[]) if a.get('name')]
        if not names:
            text='Chưa xếp được địa điểm phù hợp trong khung giờ này.'
        elif len(names)==1:text=f"Bạn sẽ ghé {names[0]}."
        elif len(names)<=3:text='Bạn sẽ ghé '+', '.join(names[:-1])+' và '+names[-1]+'.'
        else:text='Hành trình bắt đầu tại '+names[0]+', tiếp tục ghé '+', '.join(names[1:3])+' và kết thúc tại '+names[-1]+'. Các điểm dừng còn lại có trong lịch bên cạnh.'
        paragraphs.append(f"**Ngày {day['day']}**\n{text}")
    return '\n\n'.join(paragraphs)
