'use strict';
(()=>{
 const names={rating_only:'Bayesian Rating',tfidf:'TF-IDF',semantic:'Semantic BGE-M3',content_rating:'BGE + Rating',personalized_mmr:'Hành vi + Rating + MMR'};
 const panel=make('section',null,'panel'),head=make('div',null,'panel-heading'),intro=make('div');
 intro.append(make('p','RECOMMENDATION BENCHMARK','eyebrow'),make('h2','So sánh các phương pháp gợi ý địa điểm'));
 const button=make('button','Xem kết quả Recommendation');button.type='button';button.id='viewRecommendationResults';button.setAttribute('aria-expanded','false');
 const output=make('div');output.id='recommendationResults';output.hidden=true;button.setAttribute('aria-controls',output.id);
 const status=make('p',null,'muted');status.setAttribute('role','status');
 head.append(intro,button);panel.append(head,make('p','Bộ test dùng chung, tách địa điểm lịch sử khỏi địa điểm chấm điểm. Bấm xem báo cáo đã đo, không chạy lại model.','muted'),status,output);
 document.getElementById('workspace').before(panel);
 const fmt=(v,d=4)=>typeof v==='number'&&Number.isFinite(v)?v.toLocaleString('vi-VN',{minimumFractionDigits:d,maximumFractionDigits:d}):'Chưa đo';
 function table(target,headers,rows){
  const wrap=make('div',null,'table-wrap'),t=make('table'),thead=make('thead'),hr=make('tr'),body=make('tbody');
  headers.forEach(x=>hr.append(make('th',x)));thead.append(hr);
  rows.forEach(values=>{const row=make('tr');values.forEach(x=>row.append(make('td',x)));body.append(row);});
  t.append(thead,body);wrap.append(t);target.append(wrap);
 }
 function renderOptimization(target,optimization){
  if(!optimization)return;
  const section=make('section');section.id='recommendationOptimization';
  const methods={semantic:'Semantic BGE-M3',legacy_personalized:'Hành vi + Rating + MMR trước tối ưu',guarded_personalized:'Hành vi + Rating + MMR có chặn lệch sở thích'};
  section.append(make('p','ĐỐI CHỨNG SAU TỐI ƯU','eyebrow'),make('h3','Kết quả riêng trên tập test chưa dùng chọn tham số'));
  section.append(make('p',optimization.test_profiles+' hồ sơ có lịch sử thuộc test · '+optimization.repeats+' lượt/hồ sơ/phương pháp. Tham số được chọn trên validation trước khi chấm test. Đây là nhóm khác với bảng 44 hồ sơ phía trên; chỉ so sánh các hàng trong cùng bảng này.','notice'));
  if(optimization.protocol_note)section.append(make('p','Chỉ có 5 hồ sơ validation để chọn tham số, nên đây là kết quả thăm dò. Các hồ sơ test không tham gia lần chọn tham số này, nhưng đã xuất hiện trong báo cáo tổng hợp trước; chưa phải bộ xác nhận hoàn toàn mới.','muted'));
  table(section,['Phương pháp','K','Precision@K','Recall@K','MRR@K','nDCG@K','ILD@K'],(optimization.reports||[]).flatMap(r=>(r.quality_metrics||[]).map(m=>[methods[r.method]||r.method,m.k,...['precision','recall','mrr','ndcg','ild'].map(k=>fmt(m[k]))])));
  section.append(make('h3','Latency trong process trên cùng tập test (ms)'));
  table(section,['Phương pháp','Trung bình','P95'],(optimization.reports||[]).map(r=>[methods[r.method]||r.method,fmt(r.latency_ms?.mean,2),fmt(r.latency_ms?.p95,2)]));
  section.append(make('p','Không gồm HTTP; không so trực tiếp với latency của bảng 44 hồ sơ. Số đo chỉ phản ánh nhãn silver và lịch sử mô phỏng, chưa bảo đảm kết quả đúng với mọi người dùng thật.','muted'));
  const parameters=optimization.selection?.parameters||{},labels={preference_alpha:'Alpha sở thích khai báo',personalized_content_weight:'Trọng số nội dung',mmr_lambda:'MMR lambda',mmr_relevance_tolerance:'Biên độ lệch độ phù hợp'};
  section.append(make('h3','Cấu hình đã chọn trên validation'));
  table(section,['Tham số','Giá trị'],Object.entries(parameters).map(([key,value])=>[labels[key]||key,typeof value==='number'?fmt(value):String(value)]));
  const ci=make('details');ci.append(make('summary','Xem khoảng tin cậy trước/sau trên tập test'));
  table(ci,['A − B','Chỉ số tại K=10','Chênh lệch TB','CI thấp','CI cao'],(optimization.paired_comparisons||[]).map(r=>[(methods[r.a]||r.a)+' − '+(methods[r.b]||r.b),r.metric_at_10,fmt(r.difference),fmt(r.paired_bootstrap_95_ci?.[0]),fmt(r.paired_bootstrap_95_ci?.[1])]));
  ci.append(make('p','CI chứa 0 thì chưa đủ bằng chứng về chênh lệch rõ; không coi các lượt chạy lặp là người dùng độc lập.','muted'));section.append(ci);
  target.append(section);
 }
 let data=null;
 button.onclick=async()=>{
  if(data){output.hidden=!output.hidden;button.textContent=output.hidden?'Xem kết quả Recommendation':'Ẩn kết quả Recommendation';button.setAttribute('aria-expanded',String(!output.hidden));return;}
  button.disabled=true;status.textContent='Đang tải kết quả Recommendation…';
  try{
   const loaded=await api('/reports/recommendation-benchmark'),report=loaded.report;
   output.replaceChildren();
   output.append(make('p',report.dataset.catalog_count+' địa điểm · '+report.profile_count+' hồ sơ · '+report.repeats+' lượt/hồ sơ/phương pháp · '+report.reports.reduce((n,r)=>n+(r.successful_requests||0),0)+' lượt đo thành công.','notice'));
   output.append(make('p','Nhãn silver/nháp và lịch sử mô phỏng, chưa phải người dùng thật. Mọi phương pháp dùng cùng tập ứng viên và nhãn; điểm trong lịch sử không thuộc tập chấm. Không dùng kết quả này để khẳng định một phương pháp luôn tốt nhất.','notice'));
   const label=make('label','Nhóm hồ sơ đánh giá');label.htmlFor='recommendationCohort';
   const cohort=make('select');cohort.id='recommendationCohort';
   for(const [value,text] of [['warm','Có lịch sử mô phỏng (22 hồ sơ)'],['cold','Chưa có lịch sử (22 hồ sơ)'],['all','Cả hai nhóm (44 hồ sơ)']])cohort.append(new Option(text,value));
   output.append(label,cohort);
   const quality=make('div');quality.id='recommendationQuality';output.append(quality);
   function renderQuality(){
    quality.replaceChildren(make('h3','Chất lượng gợi ý tại K = 5, 10, 20'));
    table(quality,['Phương pháp','K','Hồ sơ','Precision@K','Recall@K','MRR@K','nDCG@K','ILD@K','Độ phủ catalog','Top K có nhãn'],report.reports.flatMap(r=>r.quality_metrics.filter(m=>m.cohort===cohort.value).map(m=>[names[r.method],m.k,m.profiles,...['precision','recall','mrr','ndcg','ild','catalog_coverage','judged_coverage'].map(k=>fmt(m[k]))])));
   }
   cohort.onchange=renderQuality;renderQuality();
   output.append(make('p','Precision/Recall/MRR/nDCG càng cao càng tốt về mức phù hợp. ILD càng cao nghĩa là danh sách đa dạng hơn, không đồng nghĩa phù hợp hơn. Relevant: nhãn ≥2; nDCG dùng gain 2^grade−1; ILD đo trong cùng không gian BGE.','muted'));
   output.append(make('h3','Thời gian xử lý (ms) — trung bình cả hai nhóm'));
   table(output,['Phương pháp','Trung bình','P50','P95','Lớn nhất','Warmup','Lượt thành công','Lỗi'],report.reports.map(r=>[names[r.method],...['mean','p50','p95','max'].map(k=>fmt(r.latency_ms[k],2)),fmt(r.warmup_ms,2),r.successful_requests,r.failed_requests]));
   output.append(make('p','Đo trong process, có tính tạo embedding sở thích; không gồm HTTP, tải model và fit TF-IDF sau warmup. Không so trực tiếp với latency HTTP ở bảng tìm kiếm.','muted'));
   output.append(make('h3','RAM / VRAM (MiB)'));
   table(output,['Phương pháp','RSS ban đầu','RSS peak lấy mẫu','RSS HWM','VRAM cấp phát','Thiết bị'],report.reports.map(r=>[names[r.method],...['rss_baseline_mib','rss_sampled_peak_mib','rss_lifetime_high_water_mib'].map(k=>fmt(r.resources[k],2)),fmt(r.resources.vram_mib,2),r.resources.device]));
   output.append(make('p','RAM thuộc process đánh giá dùng chung BGE + TF-IDF, không phải footprint độc lập từng thuật toán. Lấy mẫu mỗi 50 ms; HWM tính từ lúc process chạy. Encoder trong phép đo dùng CPU, không cấp phát VRAM.','muted'));
   const ci=make('details');ci.append(make('summary','Xem khoảng tin cậy 95% của chênh lệch tại K=10'));
   table(ci,['Nhóm','A − B','Chỉ số','Chênh lệch TB','CI thấp','CI cao'],loaded.paired_comparisons.map(r=>[r.cohort,names[r.a]+' − '+names[r.b],r.metric_at_10,fmt(r.mean_difference),fmt(r.paired_bootstrap_95_ci[0]),fmt(r.paired_bootstrap_95_ci[1])]));
   ci.append(make('p','Paired bootstrap 2.000 lần theo hồ sơ, seed 42; CI chứa 0 thì chưa đủ bằng chứng chênh lệch rõ. Phân tích thăm dò, chưa điều chỉnh nhiều phép so sánh.','muted'));output.append(ci);
   output.append(make('p','Bảng trên giữ nguyên số đo phiên bản ban đầu trên 44 hồ sơ. Phần đối chứng bên dưới cho biết số đo mới của nhánh cá nhân hóa sau tối ưu; không so trực tiếp các hàng khác phạm vi.','notice'));
   renderOptimization(output,loaded.optimization);
   const raw=make('details');raw.append(make('summary','Xem báo cáo đầy đủ và hash bộ dữ liệu'));
   const pre=make('pre',JSON.stringify(loaded,null,2));pre.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;max-height:420px;overflow:auto';raw.append(pre);output.append(raw);
   const save=make('button','Tải báo cáo Recommendation JSON');save.type='button';save.onclick=()=>download('recommendation-benchmark.json',JSON.stringify(loaded,null,2),'application/json');output.append(save);
   data=loaded;output.hidden=false;button.textContent='Ẩn kết quả Recommendation';button.setAttribute('aria-expanded','true');status.textContent='Đã tải 5 phương pháp từ bộ đánh giá chung.';
  }catch(error){status.textContent=error.message;status.className='error';}
  finally{button.disabled=false;}
 };
})();
