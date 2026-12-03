(() => {
"use strict";
const $=id=>document.getElementById(id);
const form=$("courseForm"), load=$("loadMessage");
let courses=[], current=null;
const ruleIntro=$("ruleIntro"), ruleAcknowledged=$("ruleAcknowledged"), ruleConfirm=$("ruleConfirm");
const pairs=[{id:"①②",label:"①＋②",time:"15:00～16:25",slots:["①","②"]},{id:"②③",label:"②＋③",time:"15:45～17:10",slots:["②","③"]},{id:"③④",label:"③＋④",time:"16:30～17:55",slots:["③","④"]},{id:"④⑤",label:"④＋⑤",time:"17:15～18:40",slots:["④","⑤"]}];
const week=["日","月","火","水","木","金","土"];
const grades=["小4以下","小5・6","中1・2","中3・高1","高2・3","QUREO初級","QUREO中級"];
const fmt=s=>{const d=new Date(s+"T00:00:00");return d.getFullYear()+"年"+(d.getMonth()+1)+"月"+d.getDate()+"日（"+week[d.getDay()]+"）";};
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function jsonp(url){return new Promise((resolve,reject)=>{const cb="courseConfig_"+Date.now();const script=document.createElement("script");const timer=setTimeout(()=>{cleanup();reject(new Error("講習情報を取得できませんでした。"));},12000);function cleanup(){clearTimeout(timer);script.remove();delete window[cb];}window[cb]=v=>{cleanup();resolve(v);};script.onerror=()=>{cleanup();reject(new Error("講習情報を取得できませんでした。"));};script.src=url+"&callback="+cb+"&_="+Date.now();document.head.appendChild(script);});}
function updatePriceDisplay(){
 if(!current){$("priceDisplay").textContent="講習を選択すると料金案内が表示されます。";return;}
 const grade=$("grade").value,setKey=$("setCount").value,price=Number((current.prices[setKey]||{})[grade]||0);
 const keys=["0",...Object.keys(current.prices||{}).filter(x=>x!=="0").sort((x,y)=>{if(x==="通い放題")return 1;if(y==="通い放題")return -1;return Number(x)-Number(y);})];
 const rows=keys.map(key=>{const row=current.prices[key]||{},label=key==="通い放題"?"通い放題":key+"セット";return "<tr><th>"+label+"</th>"+grades.map(g=>"<td>"+(key==="0"?"0円":Number(row[g]||0)?Number(row[g]).toLocaleString("ja-JP")+"円":"－")+"</td>").join("")+"</tr>";}).join("");
 const table="<div class='table-wrap'><table class='course-price-table'><thead><tr><th>セット回数</th>"+grades.map(g=>"<th>"+esc(g)+"</th>").join("")+"</tr></thead><tbody>"+rows+"</tbody></table></div>";
 const selected=grade&&setKey?(setKey==="0"?"<br><br><strong>"+esc(grade)+"・0セット（欠席登録）：0円</strong>":price?"<br><br><strong>"+esc(grade)+"・"+(setKey==="通い放題"?"通い放題":setKey+"セット")+"："+price.toLocaleString("ja-JP")+"円</strong>":"<br><br>この学年・セット回数の料金は未設定です。"):"<br><br>学年区分とセット数を選択すると該当料金が表示されます。";
 $("priceDisplay").innerHTML="<strong>"+esc(current.type)+" 料金表</strong>"+table+selected;
}
function renderSetOptions(){
 const select=$("setCount"),previous=select.value,grade=$("grade").value;
 const subjectCount=selectedSubjects().length;
 const counts=["0",...(current&&current.availableSetCounts||[]).filter(key=>{
  const available=grade?Number((current.prices[String(key)]||{})[grade]||0)>0:grades.some(g=>Number((current.prices[String(key)]||{})[g]||0)>0);
  return available&&(key==="通い放題"||Number(key)>=subjectCount);
 })];
 select.innerHTML='<option value="">選択してください</option>'+counts.map(key=>'<option value="'+esc(key)+'">'+(key==="通い放題"?"通い放題":key==="0"?"0セット":key+"セット")+'</option>').join("");
 if(counts.includes(previous))select.value=previous;else select.value="";
}
function updateSetMode(){
 const isAbsence=$("setCount").value==="0";
 $("slotDays").classList.toggle("hidden",isAbsence);
 $("slotsCount").classList.toggle("hidden",isAbsence);
 $("slotsError").classList.toggle("hidden",isAbsence);
 $("absenceReasonWrap").classList.toggle("hidden",!isAbsence);
 if(isAbsence)$("slotDays").querySelectorAll("input:checked").forEach(x=>x.checked=false);
}
function selectedSubjects(){return [...$("subjects").querySelectorAll("input:checked")].map(x=>x.value);}
function selectedSlots(){return [...document.querySelectorAll(".pair-choice input:checked")].map(x=>({date:x.dataset.date,pair:x.value}));}
function renderCourse(){
 const type=$("courseType").value;current=courses.find(c=>c.type===type)||null;
 $("coursePeriod").innerHTML=current?current.ranges.map(r=>"<div><strong>"+esc(r.label)+"</strong>："+fmt(r.startDate)+"～"+fmt(r.endDate)+"</div>").join(""):"";
 renderSetOptions();updatePriceDisplay();$("slotDays").innerHTML="";$("campDays").innerHTML="";if(!current)return;
 current.ranges.forEach(range=>{const group=document.createElement("div");group.className="course-range";group.innerHTML="<h3>"+esc(range.label)+"</h3>";range.dates.forEach(date=>{const day=document.createElement("section");day.className="slot-day";day.innerHTML="<h4>"+fmt(date)+"</h4><div class='pair-grid'>"+pairs.map(p=>"<label class='pair-choice'><input type='checkbox' value='"+p.id+"' data-date='"+date+"'><span>"+p.label+"<small>"+p.time+"</small></span></label>").join("")+"</div>";group.appendChild(day);});$("slotDays").appendChild(group);});
 const q=$("grade").value==="QUREO初級"||$("grade").value==="QUREO中級";
 $("campSection").classList.toggle("hidden",q||!current.campDates.length);
 $("campParticipation").querySelectorAll("input").forEach(x=>x.checked=x.value==="none");
 $("campDays").innerHTML=current.campDates.length?current.campDates.map((date,i)=>"<label class='camp-choice'><input type='checkbox' value='"+date+"'><span><strong>"+(i+1)+"日目</strong>　"+fmt(date)+"　13:30～20:10</span></label>").join(""):"<p class='muted'>この講習の合宿日程は設定されていません。</p>";
 updateCampSelection();
 function refresh(){const occupied=new Set();selectedSlots().forEach(x=>pairs.find(p=>p.id===x.pair).slots.forEach(s=>occupied.add(x.date+"|"+s)));$("slotDays").querySelectorAll("input").forEach(input=>{if(input.checked){input.disabled=false;return;}input.disabled=pairs.find(p=>p.id===input.value).slots.some(s=>occupied.has(input.dataset.date+"|"+s));});}
 $("slotDays").querySelectorAll("input").forEach(x=>x.addEventListener("change",()=>{refresh();validate();}));
}
function selectedCampParticipation(){return document.querySelector("input[name='campParticipation']:checked")?.value||"none";}
function updateCampSelection(){const mode=selectedCampParticipation(),boxes=[...$("campDays").querySelectorAll("input")];boxes.forEach(x=>{x.checked=mode==="all_days";x.disabled=mode==="none";});if(mode==="one_day")boxes.forEach(x=>x.disabled=false);updateCampPrice();}
function updateCampPrice(){if(!current)return;const grade=$("grade").value,mode=selectedCampParticipation(),q=grade==="QUREO初級"||grade==="QUREO中級",selected=[...$("campDays").querySelectorAll("input:checked")],key=mode==="one_day"?"1日参加":mode==="all_days"?"全日参加":"",amount=q||!key?0:Number((current.campPrices&&current.campPrices[key]||{})[grade]||0);$("campPriceDisplay").textContent=q?"QUREOは合宿対象外です。":!key?"合宿不参加：0円":key+"："+(amount?amount.toLocaleString("ja-JP")+"円":"料金未設定")+(mode==="one_day"&&selected.length!==1?"（参加日を1日選択してください）":"");}
function required(){const key=$("setCount").value;if(key==="通い放題"||key==="0")return 0;return Number(key||0)*Number(current&&current.lessonsPerSet||0);}
function validate(){
 const id=$("studentId").value.trim(),name=$("studentName").value.trim(),email=$("email").value.trim(),grade=$("grade").value;
 const needed=required(),chosen=selectedSlots().length;
 const unlimited=$("setCount").value==="通い放題",setKey=$("setCount").value;
 const absence=setKey==="0";
 const enoughSets=absence||unlimited||(!!setKey&&Number(setKey)>=selectedSubjects().length);
 updateSetMode();
 const absenceReason=$("absenceReason").value.trim();
 $("minimumCount").textContent=absence?"0セット：講習コマの登録は不要です。欠席理由を入力してください。":unlimited?"通い放題：最低必要コマ数の指定はありません。希望する授業コマを登録してください。":needed?"最低必要コマ数："+needed+"コマ（"+setKey+"セット×"+current.lessonsPerSet+"回）":"受講科目数以上のセット数を選択すると必要コマ数が表示されます。";
 $("setCountError").textContent=setKey&&!enoughSets?"選択科目数（"+selectedSubjects().length+"科目）以上のセット数を選択してください。":"";
 $("slotsCount").textContent=absence?"欠席登録のためコマ選択は不要です。":unlimited?"選択："+chosen+"コマ（通い放題・最低数の指定なし）":"選択："+chosen+"コマ／必要："+needed+"コマ";
 $("studentIdError").textContent=id&&/^1139\d{5}$/.test(id)?"": "生徒番号は1139で始まる9桁の半角数字で入力してください。";
 $("studentNameError").textContent=name?"":"氏名を入力してください。";
 $("emailError").textContent=email&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)?"":"メールアドレスを正しく入力してください。";
 $("courseTypeError").textContent=current?"":"講習種別を選択してください。";
 $("gradeError").textContent=grade?"":"学年区分を選択してください。";
 $("subjectsError").textContent=selectedSubjects().length?"":"受講科目を1つ以上選択してください。";
 $("absenceReasonError").textContent=absence&&!absenceReason?"欠席理由を入力してください。":"";
 $("slotsError").textContent=!absence&&!unlimited&&needed&&chosen<needed?"あと"+(needed-chosen)+"コマ選択してください。":"";
 const price=Number(current&&current.prices&&current.prices[setKey]&&current.prices[setKey][grade]||0);
 const priceValid=absence?true:price>0;
 const campMode=selectedCampParticipation(),q=grade==="QUREO初級"||grade==="QUREO中級",campN=[...$("campDays").querySelectorAll("input:checked")].length,campValid=q||!current||!current.campDates.length||campMode==="none"||(campMode==="one_day"?campN===1:campN===current.campDates.length&&campN>0);updateCampPrice();
 const ok=!!current&&/^1139\d{5}$/.test(id)&&!!name&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)&&!!grade&&!!setKey&&priceValid&&selectedSubjects().length>0&&enoughSets&&campValid&&(absence?!!absenceReason:unlimited||needed>0&&chosen>=needed);
 $("confirmButton").disabled=!ok;
 return ok;
}
function collect(){const grade=$("grade").value,setCount=$("setCount").value,totalPrice=Number((current.prices[String(setCount)]||{})[grade]||0),absenceReason=$("absenceReason").value.trim(),normalNotes=$("notes").value.trim();return {action:"course",grade:grade,totalPrice:totalPrice,studentId:$("studentId").value.trim(),studentName:$("studentName").value.trim(),email:$("email").value.trim(),courseType:current.type,subjects:selectedSubjects(),setCount:setCount,slots:selectedSlots(),campParticipation:($("grade").value==="QUREO初級"||$("grade").value==="QUREO中級")?"none":selectedCampParticipation(),campDates:($("grade").value==="QUREO初級"||$("grade").value==="QUREO中級")?[]:[...$("campDays").querySelectorAll("input:checked")].map(x=>x.value),absenceReason:absenceReason,notes:normalNotes};}
function showConfirm(){
 const d=collect(),camp=d.campParticipation==="none"?"不参加":(d.campParticipation==="one_day"?"1日参加":"全日参加")+"："+d.campDates.map(x=>fmt(x)).join("、");
 const campKey=d.campParticipation==="one_day"?"1日参加":d.campParticipation==="all_days"?"全日参加":"",campFee=campKey?Number((current.campPrices&&current.campPrices[campKey]||{})[d.grade]||0):0;
 const rows=[["生徒番号",d.studentId],["生徒氏名",d.studentName],["講習種別",d.courseType],["講習日程",current.ranges.map(r=>r.label+"："+fmt(r.startDate)+"～"+fmt(r.endDate)).join("／")],["学年区分",d.grade],["受講科目",d.subjects.join("、")],["セット数",d.setCount==="通い放題"?"通い放題":d.setCount==="0"?"0セット（欠席）":d.setCount+"セット"],["最低必要コマ数",d.setCount==="通い放題"?"指定なし":required()+"コマ"],...(d.setCount==="0"?[["欠席理由",d.absenceReason]]:[["登録コマ",d.slots.map(x=>fmt(x.date)+" "+x.pair).join("／")||"登録なし"]]),["合宿参加",camp],["講習料金",d.totalPrice.toLocaleString("ja-JP")+"円"],["合宿料金",campFee.toLocaleString("ja-JP")+"円"],["合計料金",(d.totalPrice+campFee).toLocaleString("ja-JP")+"円"],["連絡事項",d.notes||"なし"],["メールアドレス",d.email]];
 $("confirmationItems").innerHTML=rows.map(([k,v])=>"<div class='confirmation-item'><div class='confirmation-label'>"+esc(k)+"</div><div class='confirmation-value'>"+esc(v)+"</div></div>").join("");
 form.classList.add("hidden");$("confirmation").classList.remove("hidden");window.scrollTo({top:0,behavior:"smooth"});
}
async function submit(){
 $("submitButton").disabled=true;$("backButton").disabled=true;$("loading").classList.remove("hidden");
 try{await RED.submitApplication(collect());$("confirmation").classList.add("hidden");$("success").classList.remove("hidden");window.scrollTo({top:0,behavior:"smooth"});}
 catch(e){alert(e.message||"申請できませんでした。");$("submitButton").disabled=false;$("backButton").disabled=false;$("loading").classList.add("hidden");}
}
async function init(){
 try{
 const r=await jsonp(RED.GAS_URL+"?action=course_config");
 if(!r||!r.success)throw new Error(r&&r.message||"講習情報を取得できませんでした。");
 courses=r.courses||[];
 if(!courses.length){load.textContent=r.configured?"現在、受付中の講習はありません。":"講習設定がまだ完了していません。教室へお問い合わせください。";return;}
 $("courseType").innerHTML='<option value="">選択してください</option>'+courses.map(c=>'<option value="'+esc(c.type)+'">'+esc(c.type)+'</option>').join("");
 load.classList.add("hidden");ruleIntro.classList.remove("hidden");
 }catch(e){load.textContent=e.message||"講習情報を取得できませんでした。";}
}
$("courseType").addEventListener("change",()=>{renderCourse();validate();});
ruleAcknowledged.addEventListener("change",()=>{ruleConfirm.disabled=!ruleAcknowledged.checked;});
ruleConfirm.addEventListener("click",()=>{if(!ruleAcknowledged.checked)return;ruleIntro.classList.add("hidden");form.classList.remove("hidden");window.scrollTo({top:0,behavior:"smooth"});});
$("grade").addEventListener("change",()=>{renderSetOptions();updatePriceDisplay();const q=$("grade").value==="QUREO初級"||$("grade").value==="QUREO中級";$("campSection").classList.toggle("hidden",q||!current||!current.campDates.length);updateCampSelection();validate();});
document.querySelectorAll("input[name='campParticipation']").forEach(x=>x.addEventListener("change",()=>{updateCampSelection();validate();}));
$("campDays").addEventListener("change",e=>{if(selectedCampParticipation()==="one_day"&&e.target.matches("input"))$("campDays").querySelectorAll("input").forEach(x=>{if(x!==e.target)x.checked=false;});updateCampPrice();validate();});
$("subjects").addEventListener("change",()=>{renderSetOptions();updatePriceDisplay();validate();});$("setCount").addEventListener("change",()=>{updatePriceDisplay();updateSetMode();validate();});
form.addEventListener("input",validate);form.addEventListener("change",validate);
form.addEventListener("submit",e=>{e.preventDefault();if(validate())showConfirm();});
$("backButton").addEventListener("click",()=>{$("confirmation").classList.add("hidden");form.classList.remove("hidden");window.scrollTo({top:0,behavior:"smooth"});});
$("submitButton").addEventListener("click",submit);
init();
})();