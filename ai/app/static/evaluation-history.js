'use strict';
(()=>{
  const section=n('section',undefined,'panel');section.id='historyPanel';
  section.append(n('h2','Lịch sử các bộ đã test'),n('p','Mở lại kết quả đã lưu, không chạy lại LLM hay thuật toán và không tiêu tốn quota.','muted'));
  const filters=n('div',undefined,'toolbar'),filter=n('select');filter.id='historyKind';filter.setAttribute('aria-label','Lọc loại bộ test');
  for(const [value,label] of [['all','Tất cả bộ test'],['llm','LLM Orchestration'],['planner','Trip Planner'],['trip_constraints','TP071–TP150 · Yêu cầu chuyến đi']]){const o=n('option',label);o.value=value;filter.append(o);}
  const reload=n('button','Tải lịch sử');reload.id='reloadHistory';filters.append(filter,reload);
  const count=n('p','Nhập service key rồi bấm Tải lịch sử.','muted'),rows=n('div',undefined,'scroll');rows.id='historyRows';
  section.append(filters,count,rows);$('status').before(section);
  $('connection').querySelector('h2').textContent='Kết nối & xem kết quả';
  const runBox=n('details'),runTitle=n('summary','Chạy một bộ test mới (tùy chọn)');runBox.append(runTitle);
  const runButtons=n('div',undefined,'toolbar');runButtons.style.marginTop='14px';runButtons.append($('planner'),$('llm'));runBox.append(runButtons);
  $('connection').append(runBox);
  let history=[];
  const statuses={completed:'Đã hoàn tất',partial:'Chưa chạy đủ',failed:'Có lỗi',running:'Đang chạy'};
  function draw(){
    const selected=history.filter(r=>filter.value==='all'||r.kind===filter.value);
    count.textContent=`${selected.length} bộ test đã lưu · Thời gian hiển thị theo máy của bạn.`;
    rows.replaceChildren();
    if(!selected.length){rows.append(n('p','Chưa có kết quả phù hợp. Không cần chạy lại nếu bộ test đã nằm trong loại khác.','muted'));return;}
    rows.append(table(['Thời gian lưu','Bộ đánh giá','Trạng thái','Test đạt / đã chạy','Tóm tắt kết quả',''],selected.map(r=>{
      let brief='Chưa có số liệu';
      if(r.kind==='llm'&&r.summary)brief=`Intent ${percent(r.summary.intent_accuracy)} · Slot F1 ${percent(r.summary.slot_f1)} · Task ${percent(r.summary.task_success_rate)}`;
      if(r.kind==='planner'&&Array.isArray(r.summary))brief=r.summary.map(s=>`${s.algorithm}: khả thi ${percent(s.feasibility_rate)}`).join(' · ');
      if(r.kind==='trip_constraints'&&r.summary)brief=Object.entries(r.summary.counts||{}).map(([key,value])=>`${key}: ${value}`).join(' · ');
      const open=n('button','Mở kết quả');open.dataset.reportId=r.id;open.className='primary';
      open.onclick=async()=>{clearInterval(timer);timer=null;active=r.id;$('saved').value=r.id;await refresh();$('resultPanel').scrollIntoView({behavior:'smooth',block:'start'});};
      return [r.saved_at?new Date(r.saved_at).toLocaleString('vi-VN'):'Không có thời gian',(r.name||(r.kind==='llm'?'LLM':r.kind==='trip_constraints'?'TP071–TP150':'Trip Planner'))+' · '+r.id.slice(0,8),statuses[r.status]||r.status,`${r.passed??0}/${r.case_count??0}`,brief,open];
    })));
  }
  async function load(){try{
    count.textContent='Đang tải lịch sử…';const d=await api('');history=d.items;
    $('saved').replaceChildren();history.forEach(r=>{const o=n('option',`${r.kind} · ${statuses[r.status]||r.status} · ${r.id.slice(0,8)}`);o.value=r.id;$('saved').append(o);});
    draw();$('status').textContent='Đã tải lịch sử. Chọn Mở kết quả; thao tác này chỉ đọc dữ liệu đã lưu.';
  }catch(e){count.textContent=e.message;}}
  filter.onchange=draw;reload.onclick=load;$('load').onclick=load;
  $('key').addEventListener('keydown',e=>{if(e.key==='Enter')load();});
  const originalRender=render;
  render=function(d){
    if(d.kind!=='trip_constraints')return originalRender(d);
    lastReport=d;$('resultPanel').hidden=false;$('heading').textContent='TP071–TP150 · Đáp ứng yêu cầu người dùng';
    $('state').textContent=d.status;$('scope').textContent=d.scope;$('summary').replaceChildren();$('rows').replaceChildren();
    const s=d.summary||{},counts=s.counts||{};
    $('summary').append(n('p',Object.entries(counts).map(([k,v])=>`${k}: ${v}`).join(' · ')));
    $('summary').append(table(['Chỉ số','Kết quả'],[
      ['Task Success Rate / '+(s.total||80)+' test',percent(s.task_success_rate)],
      ['Task Success / test đánh giá được',percent(s.evaluated_task_success_rate)],
      ['Feasibility / lịch đã trả',percent(s.feasibility_rate)+' · n='+s.feasibility_denominator],
      ['Preference Coverage',percent(s.preference_coverage)+' · n='+s.preference_coverage_denominator],
      ['Hard Constraint Satisfaction',percent(s.hard_constraint_satisfaction?.value)],
      ['Soft Constraint Satisfaction',percent(s.soft_constraint_satisfaction?.value)],
      ['Modification Accuracy',percent(s.modification_accuracy?.value)]
    ]));
    $('definitions').textContent='BLOCKED: thiếu dữ liệu hoặc provider lỗi. NOT_IMPLEMENTED: chưa hỗ trợ đầy đủ, không tính PASS dù đã chặn an toàn. Mỗi test có ngữ cảnh cơ sở khai báo trong báo cáo; fixture không đại diện dữ liệu thực tế.';
    $('rows').append(table(['ID','Yêu cầu','Trạng thái','Tầng lỗi','Nguyên nhân / kiểm tra sai','Chi tiết'],(d.rows||[]).map(r=>[r.id,r.input,n('span',r.status,r.status==='PASS'?'good':'bad'),r.failure_layer||'—',[r.reason,...(r.failed_checks||[])].filter(Boolean).join(' · ')||'Đạt các ràng buộc đã kiểm tra',detail(r)])));
    $('export').disabled=false;
  };
})();
