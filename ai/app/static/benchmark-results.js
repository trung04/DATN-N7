'use strict';
(()=>{
 const panel=make('section',null,'panel'),head=make('div',null,'panel-heading'),intro=make('div');
 intro.append(make('p','BỘ ĐÁNH GIÁ ĐÃ ĐO','eyebrow'),make('h2','So sánh kết quả các phương pháp tìm kiếm'));
 const button=make('button','Xem kết quả bộ đánh giá');button.type='button';button.id='viewBenchmarkResults';button.setAttribute('aria-expanded','false');
 const out=make('div');out.id='benchmarkResults';out.hidden=true;button.setAttribute('aria-controls',out.id);
 const status=make('p',null,'muted');status.setAttribute('role','status');
 head.append(intro,button);panel.append(head,make('p','Mở các báo cáo đã đo trên bộ test có sẵn. Không chạy lại model và không cần gán nhãn lại.','muted'),status,out);
 document.getElementById('workspace').before(panel);
 const names={bm25:'BM25',bge:'BGE-M3',hybrid:'BGE-M3 + BM25 (Hybrid)',minilm:'MiniLM',hybrid_minilm:'MiniLM + BM25 (Hybrid)'};
 const fmt=(v,n=4)=>typeof v==='number'&&Number.isFinite(v)?v.toLocaleString('vi-VN',{maximumFractionDigits:n,minimumFractionDigits:n}):'Chưa đo';
 function table(headers,rows,target=out){
  const wrap=make('div',null,'table-wrap'),t=make('table'),thead=make('thead'),hr=make('tr'),body=make('tbody');
  headers.forEach(h=>hr.append(make('th',h)));thead.append(hr);
  rows.forEach(values=>{const row=make('tr');values.forEach(v=>row.append(make('td',v)));body.append(row);});
  t.append(thead,body);wrap.append(t);target.append(wrap);
 }
 let loaded=false;
 button.onclick=async()=>{
  if(loaded){out.hidden=!out.hidden;button.setAttribute('aria-expanded',String(!out.hidden));button.textContent=out.hidden?'Xem kết quả bộ đánh giá':'Ẩn kết quả';return;}
  button.disabled=true;status.textContent='Đang tải báo cáo…';
  try{
   const data=await api('/reports/benchmark'),reports=data.reports;
   if(!reports.length)throw Error('Chưa có báo cáo đã đo.');
   out.replaceChildren();
   out.append(make('p',data.same_dataset?'Đã kiểm tra: các báo cáo dùng cùng hash corpus, truy vấn và nhãn.':'Cảnh báo: bộ dữ liệu giữa các báo cáo không trùng khớp; không so sánh trực tiếp.','notice'));
   out.append(make('p','Nhãn silver/nháp, chưa phải nhãn chuẩn do người đánh giá duyệt. Hybrid còn ưu tiên tên khớp chính xác. Kết quả chỉ phản ánh bộ thử nghiệm này.','notice'));
   table(['Phương pháp','Ngày đo','Số query','Lượt/query','Split','Request thành công','Request lỗi'],reports.map(r=>[names[r.method]||r.method,new Date(r.created_at).toLocaleString('vi-VN'),r.query_count,r.repeats,r.split,r.successful_requests,r.failed_requests]));
   out.append(make('h3','Chất lượng xếp hạng trên toàn bộ truy vấn'));
   const quality=r=>(r.quality_metrics||[]).map(m=>[names[r.method]||r.method,m.category,m.k,m.queries,fmt(m.recall),fmt(m.mrr),fmt(m.ndcg),fmt(m.judged_coverage)]);
   const headers=['Phương pháp','Nhóm query','K','Số query','Recall@K','MRR@K','nDCG@K','Tỷ lệ Top K đã có nhãn'];
   table(headers,reports.flatMap(r=>quality(r).filter(row=>row[1]==='all')));
   const detail=make('details'),summary=make('summary','Xem chất lượng theo từng nhóm truy vấn');detail.append(summary);
   table(headers,reports.flatMap(r=>quality(r).filter(row=>row[1]!=='all')),detail);out.append(detail);
   out.append(make('h3','Latency HTTP sau warmup (ms)'));
   table(['Phương pháp','Trung bình','P50','P95','Lớn nhất','Số lượt warmup'],reports.map(r=>[names[r.method]||r.method,...['mean','p50','p95','max'].map(k=>fmt(r.latency_ms?.[k],2)),r.warmup_ms?.length??'Chưa đo']));
   out.append(make('h3','RAM / VRAM (MiB)'));
   table(['Phương pháp','RSS ban đầu','RSS peak lấy mẫu','RSS HWM từ khi chạy','Peak container','VRAM riêng AI','Trạng thái VRAM','Số mẫu RAM'],reports.map(r=>{
    const s=r.resources||{};return [names[r.method]||r.method,...['rss_baseline_mib','rss_sampled_peak_mib','rss_lifetime_high_water_mib','container_sampled_peak_mib'].map(k=>fmt(s[k],2)),fmt(s.vram_mib,2),s.vram_status||'Chưa đo',s.samples??'Chưa đo'];
   }));
   out.append(make('p','RAM là toàn process AI/container, không phải bộ nhớ độc lập từng thuật toán; HWM tính từ lúc process khởi động. Chưa đo không có nghĩa là 0. BGE/MiniLM trong cấu hình thử nghiệm chạy CPU; VRAM GPU toàn máy có thể gồm ứng dụng khác.','muted'));
   const raw=make('details');raw.append(make('summary','Thông số đầy đủ, hash dữ liệu và giới hạn phép đo'));
   const pre=make('pre',JSON.stringify(data,null,2));pre.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;max-height:420px;overflow:auto';raw.append(pre);out.append(raw);
   const exportButton=make('button','Tải báo cáo so sánh JSON');exportButton.type='button';exportButton.onclick=()=>download('search-benchmark-comparison.json',JSON.stringify(data,null,2),'application/json');out.append(exportButton);
   loaded=true;out.hidden=false;button.textContent='Ẩn kết quả';button.setAttribute('aria-expanded','true');status.textContent='Đã tải '+reports.length+' phương pháp từ báo cáo đã lưu.';
  }catch(error){status.textContent=error.message;status.className='error';}
  finally{button.disabled=false;}
 };
})();
