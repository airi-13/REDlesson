(() => {
"use strict";
const $=id=>document.getElementById(id);
const form=$("courseForm"), load=$("loadMessage");
let courses=[], current=null;
const ruleIntro=$("ruleIntro"), ruleAcknowledged=$("ruleAcknowledged"), ruleConfirm=$("ruleConfirm");
const timeSlots=[{id:"①",time:"15:00～15:40"},{id:"②",time:"15:45～16:25"},{id:"③",time:"16:30～17:10"},{id:"④",time:"17:15～17:55"},{id:"⑤",time:"18:00～18:40"}];
const week=["日","月","火","水","木","金","土"];
const grades=["小4以下","小5・6","中1・2","中3・高1","高2・高3"];
const fmt=s=>{const d=new Date(s+"T00:00:00");return d.getFullYear()+"年"+(d.getMonth()+1)+"月"+d.getDate()+"日（"+week[d.getDay()]+"）";};
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function jsonp(url){return new Promise((resolve,reject)=>{const cb="courseConfig_"+Date.now();const script=document.createElement("script");const timer=setTimeout(()=>{cleanup();reject(new Error("講習情報を取得できませんでした。"));},12000);function cleanup(){clearTimeout(timer);script.remove();delete window[cb];}window[cb]=v=>{cleanup();resolve(v);};script.onerror=()=>{cleanup();reject(new Error("講習情報を取得できませんでした。"));};script.src=url+"&callback="+cb+"&_="+Date.now();document.head.appendChild(script);});}
function priceGradeKey(){return $("grade").value;}
function updateGradeLessonNotice(){
 $("gradeLessonNotice").classList.toggle("hidden", $("grade").value!=="小4以下");
}
function normalSubjects(){return selectedSubjects().filter(x=>!x.startsWith("QUREO"));}
function qureoSubject(){return selectedSubjects().find(x=>x==="QUREO初級"||x==="QUREO中級")||"";}
function hasQureoSubject(){return !!qureoSubject();}
function selectedSet(selectId){return $(selectId).value;}
function isUnlimited(value){return value==="通い放題";}
function setAmount(value,key){return Number(current&&current.prices&&current.prices[String(value)]&&current.prices[String(value)][key]||0);}
function priceTotal(){
 const normal=normalSubjects().length?setAmount(selectedSet("normalSetCount"),$("grade").value):0;
 const q=qureoSubject()?setAmount(selectedSet("qureoSetCount"),qureoSubject()):0;
 return normal+q;
}
function renderIntroPriceTables(){
 if(!current)return;
 const priceKeys=Object.keys(current.prices||{}).filter(x=>x!=="0").sort((a,b)=>a==="通い放題"?1:b==="通い放題"?-1:Number(a)-Number(b));
 const courseGrades=[...grades,"QUREO初級","QUREO中級"].filter(g=>priceKeys.some(k=>current.prices[k]&&current.prices[k][g]!==undefined));
 const makeTable=(rows,columns,getValue,firstLabel)=>"<div class='table-wrap'><table class='course-price-table'><thead><tr><th>"+firstLabel+"</th>"+columns.map(g=>"<th>"+esc(g)+"</th>").join("")+"</tr></thead><tbody>"+rows.map(row=>"<tr><th>"+esc(row.label)+"</th>"+columns.map(g=>{const n=Number(getValue(row.key,g)||0);return "<td>"+(n?n.toLocaleString("ja-JP")+"円":"－")+"</td>";}).join("")+"</tr>").join("")+"</tbody></table></div>";
 const courseRows=priceKeys.map(k=>({key:k,label:k==="通い放題"?"通い放題":k+"セット"}));
 $("ruleCoursePriceTable").innerHTML=courseRows.length&&courseGrades.length?makeTable(courseRows,courseGrades,(k,g)=>current.prices[k]&&current.prices[k][g],"セット数"):"<p class='muted'>講習料金は現在設定されていません。</p>";
 const campKeys=["1日参加","全日参加"].filter(k=>current.campPrices&&current.campPrices[k]);
 const campGrades=grades.filter(g=>campKeys.some(k=>Number(current.campPrices[k]&&current.campPrices[k][g]||0)>0));
 $("ruleCampPriceTable").innerHTML=campKeys.length&&campGrades.length?makeTable(campKeys.map(k=>({key:k,label:k})),campGrades,(k,g)=>current.campPrices[k]&&current.campPrices[k][g],"参加区分"):"<p class='muted'>合宿料金は現在設定されていません。</p>";
}
function campFeeAmount(){
 if(!current||!$("grade").value)return 0;
 const mode=selectedCampParticipation(),key=mode==="one_day"?"1日参加":mode==="all_days"?"全日参加":"";
 return key?Number((current.campPrices&&current.campPrices[key]||{})[$("grade").value]||0):0;
}
function updatePriceDisplay(){
 const display=$("priceDisplay");
 if(!current||!$("grade").value){display.textContent="学年・科目・セット数を選択すると料金が表示されます。";return;}
 const courseFee=priceTotal(),campFee=campFeeAmount(),total=courseFee+campFee;
 display.innerHTML="<strong>"+current.type+"の合計料金："+total.toLocaleString("ja-JP")+"円</strong>";
}
function hasQureoSubject(){return selectedSubjects().some(x=>x==="QUREO初級"||x==="QUREO中級");}
function renderSetOptions(){
 const counts=current?current.availableSetCounts||[]:[];
 const normalMin=normalSubjects().length;
 const normalCounts=counts.filter(k=>k==="通い放題"||Number(k)>=normalMin);
 const optionsFor=list=>'<option value="">選択してください</option>'+list.map(k=>'<option value="'+esc(k)+'">'+(k==="通い放題"?"通い放題":k+"セット")+'</option>').join("");
 const normalEl=$("normalSetCount"),normalPrev=normalEl.value;
 normalEl.innerHTML=optionsFor(normalCounts);
 if(normalCounts.includes(normalPrev))normalEl.value=normalPrev;
 const qureoEl=$("qureoSetCount"),qureoPrev=qureoEl.value;
 qureoEl.innerHTML=optionsFor(counts);
 if(counts.includes(qureoPrev))qureoEl.value=qureoPrev;
}
function updateSetMode(){
 const normal=normalSubjects().length>0,q=!!qureoSubject(),absence=!normal&&!q&&$("setCount").value==="0";
 $("normalSetWrap").classList.toggle("hidden",!normal);
 $("qureoSetWrap").classList.toggle("hidden",!q);
 $("absenceSetWrap").classList.toggle("hidden",normal||q);
 $("slotDays").classList.toggle("hidden",absence);
 $("slotSection").classList.toggle("hidden",absence);
 $("priceSection").classList.toggle("hidden",absence);
 $("slotsCount").classList.toggle("hidden",absence);
 $("slotsError").classList.toggle("hidden",absence);
 $("absenceReasonWrap").classList.toggle("hidden",!absence);
 if(absence)$("slotDays").querySelectorAll("input:checked").forEach(x=>x.checked=false);
}
function selectedSubjects(){return [...$("subjects").querySelectorAll("input:checked")].map(x=>x.value);}
function selectedSlotInputs(){return [...document.querySelectorAll(".slot-choice input:checked")];}
function slotSelectionIsValid(){
 const byDate={};
 selectedSlotInputs().forEach(x=>(byDate[x.dataset.date]||(byDate[x.dataset.date]=[])).push(Number(x.dataset.index)));
 return Object.values(byDate).every(indices=>{
  indices.sort((a,b)=>a-b);
  let run=1;
  for(let i=1;i<indices.length;i++){
   if(indices[i]===indices[i-1]+1)run++;
   else {if(run%2!==0)return false;run=1;}
  }
  return run%2===0;
 });
}
function selectedSlots(){
 const byDate={};
 selectedSlotInputs().forEach(x=>(byDate[x.dataset.date]||(byDate[x.dataset.date]=[])).push(Number(x.dataset.index)));
 const result=[];
 Object.entries(byDate).forEach(([date,indices])=>{
  indices.sort((a,b)=>a-b);
  let run=[];
  const flush=()=>{for(let i=0;i+1<run.length;i+=2)result.push({date,pair:timeSlots[run[i]].id+timeSlots[run[i+1]].id});run=[];};
  indices.forEach((n,i)=>{if(i&&n!==indices[i-1]+1)flush();run.push(n);});
  flush();
 });
 return result;
}
function renderCourse(){
 const type=$("courseType").value;current=courses.find(c=>c.type===type)||null;
 $("coursePeriod").innerHTML=current?current.ranges.map(r=>"<strong>"+esc(r.label)+"</strong>："+fmt(r.startDate)+"～"+fmt(r.endDate)).join("　／　"):"";
 renderSetOptions();updatePriceDisplay();$("slotDays").innerHTML="";$("campDays").innerHTML="";if(!current)return;
 current.ranges.forEach(range=>{const group=document.createElement("div");group.className="course-range";group.innerHTML="<h3>"+esc(range.label)+"</h3>";range.dates.forEach(date=>{const day=document.createElement("section");day.className="slot-day";day.innerHTML="<h4>"+fmt(date)+"</h4><div class='slot-grid'>"+timeSlots.map((slot,i)=>"<label class='slot-choice'><input type='checkbox' value='"+slot.id+"' data-index='"+i+"' data-date='"+date+"'><span>"+slot.id+"<small>"+slot.time+"</small></span></label>").join("")+"</div>";group.appendChild(day);});$("slotDays").appendChild(group);});
 $("campSection").classList.toggle("hidden",!current.campDates.length);
 
 const campSchedule=current.campSchedule||[];
 const visibleCampDays=campSchedule.filter(item=>item.date);
 $("campScheduleHeading").classList.toggle("hidden",!visibleCampDays.length);
 $("campSchedule").innerHTML=visibleCampDays.map(item=>"<p><strong>"+item.day+"日目：</strong>"+fmt(item.date)+(item.time?"　"+esc(item.time):"")+"</p>").join("");
 $("campDays").innerHTML=visibleCampDays.map(item=>"<label class='camp-choice'><input type='checkbox' checked value='"+item.date+"'><span><strong>"+item.day+"日目</strong>　"+fmt(item.date)+(item.time?"　"+esc(item.time):"")+"</span></label>").join("");
 updateCampSelection();
 $("slotDays").querySelectorAll("input").forEach(x=>x.addEventListener("change",()=>{
  validate();
 }));
}
function selectedCampDates(){return [...$("campDays").querySelectorAll("input:checked")].map(x=>x.value);}
function selectedCampParticipation(){
 const count=selectedCampDates().length,total=current?current.campDates.length:0;
 if(!count)return "none";
 if(count===1)return "one_day";
 if(count===total&&total>1)return "all_days";
 return "invalid";
}
function updateCampSelection(){updateCampPrice();}
function updateCampPrice(){
 updatePriceDisplay();
}
function required(){
 const n=selectedSet("normalSetCount"),q=selectedSet("qureoSetCount");
 return (isUnlimited(n)?0:Number(n||0)*Number(current&&current.lessonsPerSet||0))+(isUnlimited(q)?0:Number(q||0)*Number(current&&current.lessonsPerSet||0));
}
function hasUnlimitedSet(){return isUnlimited(selectedSet("normalSetCount"))||isUnlimited(selectedSet("qureoSetCount"));}
function validate(){
 const id=$("studentId").value.trim(),name=$("studentName").value.trim(),email=$("email").value.trim(),grade=$("grade").value;
 updateSetMode();
 const normal=normalSubjects(),q=qureoSubject(),absence=!normal.length&&!q&&$("setCount").value==="0";
 const normalSet=selectedSet("normalSetCount"),qureoSet=selectedSet("qureoSetCount"),normalValid=!normal.length||!!normalSet&&(normalSet==="通い放題"||Number(normalSet)>=normal.length)&&setAmount(normalSet,grade)>0,qureoValid=!q||!!qureoSet&&setAmount(qureoSet,q)>0;
 const normalEnough=!normal.length||isUnlimited(normalSet)||Number(normalSet)>=normal.length;
 const qureoEnough=!q||isUnlimited(qureoSet)||Number(qureoSet)>=1;
 const needed=required(),chosen=selectedSlots().length,rawChosen=selectedSlotInputs().length,slotPairsValid=slotSelectionIsValid(),unlimited=hasUnlimitedSet();
 const absenceReason=$("absenceReason").value.trim();
 const additionalTextPurchase=document.querySelector('input[name="additionalTextPurchase"]:checked')?.value||"";
 $("normalSetError").textContent=normalSet&&!normalEnough?"通常教科の選択科目数以上のセット数を選択してください。":"";
 $("qureoSetError").textContent=qureoSet&&!qureoEnough?"QUREOは1セット以上を選択してください。":"";
 $("setCountError").textContent="";
 const slotCountMessage=absence?"欠席登録のためコマ選択は不要です。":unlimited?"選択："+rawChosen+"枠（"+chosen+"コマ分・通い放題を含む）":"選択："+rawChosen+"枠（"+chosen+"コマ分）／必要："+needed+"コマ"+(chosen>needed?"　セット数を追加してください":chosen<needed?"　受講希望コマを選択してください":"");
 $("slotsCount").textContent=slotCountMessage;
 $("studentIdError").textContent=id&&/^1139\d{5}$/.test(id)?"":"生徒番号は1139で始まる9桁の半角数字で入力してください。";
 $("studentNameError").textContent=name?"":"氏名を入力してください。";
 $("emailError").textContent=email&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)?"":"メールアドレスを正しく入力してください。";
 $("courseTypeError").textContent=current?"":"講習種別を選択してください。";
 $("gradeError").textContent=grade?"":"学年区分を選択してください。";
 $("subjectsError").textContent=!absence&&!normal.length&&!q?"受講する科目を1つ以上選択してください。":"";
 $("absenceReasonError").textContent=absence&&!absenceReason?"欠席理由を入力してください。":"";
 $("additionalTextPurchaseError").textContent=!absence&&!additionalTextPurchase?"追加テキストの購入有無を選択してください。":"";
 $("priceAcknowledgedError").textContent=!$("priceAcknowledged").checked?"合計料金を確認してください。":"";
 $("slotsError").textContent=absence?"":!normalEnough||!qureoEnough?"セット数を追加してください。":!slotPairsValid?"1コマは連続する2枠を選択してください。":!unlimited&&needed&&chosen>needed?"選択コマ数が必要コマ数を超えています。":needed&&chosen<needed?"あと"+Math.max(0,needed*2-rawChosen)+"枠選択してください。":"";
 const priceValid=absence||(normalValid&&qureoValid&&normalEnough&&qureoEnough&&priceTotal()>0);
 const campMode=selectedCampParticipation(),campKey=campMode==="one_day"?"1日参加":campMode==="all_days"?"全日参加":"",campFee=campKey?Number((current&&current.campPrices&&current.campPrices[campKey]||{})[grade]||0):0,campValid=!current||!current.campDates.length||campMode==="none"||(campMode!=="invalid"&&campFee>0);
 updateCampPrice();
 const ok=!!current&&/^1139\d{5}$/.test(id)&&!!name&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)&&!!grade&&(absence||$("priceAcknowledged").checked)&&(absence||!!additionalTextPurchase)&&priceValid&&(absence?!!absenceReason:slotPairsValid&&chosen>=needed&&(unlimited||needed>0&&chosen===needed))&&campValid;
 const blockers=[];
 if(!current)blockers.push("講習種別を取得できていません。");
 if(!/^1139\d{5}$/.test(id))blockers.push("生徒番号（1139で始まる9桁）");
 if(!name)blockers.push("氏名");
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))blockers.push("メールアドレス");
 if(!grade)blockers.push("学年区分");
 if(!absence){
  if(!normal.length&&!q)blockers.push("受講科目");
  if(normal.length&&!normalSet)blockers.push("通常教科のセット数");
  if(normal.length&&normalSet&&!normalValid)blockers.push("通常教科の料金設定（選択した学年・セット数）");
  if(q&&!qureoSet)blockers.push("QUREOのセット数");
  if(q&&qureoSet&&!qureoValid)blockers.push("QUREOの料金設定（選択した学年・セット数）");
  if(!additionalTextPurchase)blockers.push("追加テキストの購入有無");
  if(!$("priceAcknowledged").checked)blockers.push("合計料金の確認チェック");
  if(!slotPairsValid)blockers.push("受講枠は同じ日で連続する2枠ずつ選択");
  if(chosen<needed)blockers.push("受講コマ数が不足（あと"+Math.max(0,needed-chosen)+"コマ）");
  if(!unlimited&&needed>0&&chosen>needed)blockers.push("受講コマ数がセット数を超過");
  if(!normalValid||!qureoValid||!normalEnough||!qureoEnough||priceTotal()<=0)blockers.push("講習料金を計算できません。学年・科目・セット数の料金設定を確認してください。");
 }else if(!absenceReason)blockers.push("欠席理由");
 if(!campValid)blockers.push(campMode==="invalid"?"合宿の日程は「1日参加」または「全日参加」になるよう選択してください。":"選択した合宿参加区分の料金設定がありません。");
 $("validationSummary").innerHTML=ok?"":"確認が必要な項目：<br>"+blockers.map(x=>"・"+x).join("<br>");
 if(!ok&&blockers.length===0)blockers.push("入力内容の判定に不一致があります。ページを再読み込みして、もう一度お試しください。");
 $("validationSummary").innerHTML=ok?"":"確認が必要な項目：<br>"+blockers.map(x=>"・"+x).join("<br>");
 $("validationSummary").classList.toggle("hidden",ok);
 $("confirmButton").disabled=false;
 return ok;
}
function collect(){
 const grade=$("grade").value,normalSet=selectedSet("normalSetCount"),qureoSet=selectedSet("qureoSetCount"),absence=!normalSubjects().length&&!qureoSubject()&&$("setCount").value==="0";
 const totalPrice=absence?0:priceTotal(),absenceReason=$("absenceReason").value.trim(),normalNotes=$("notes").value.trim(),additionalTextPurchase=document.querySelector('input[name="additionalTextPurchase"]:checked')?.value||"購入しない";
 return {action:"course",grade:grade,additionalTextPurchase:additionalTextPurchase,totalPrice:totalPrice,studentId:$("studentId").value.trim(),studentName:$("studentName").value.trim(),email:$("email").value.trim(),courseType:current.type,subjects:selectedSubjects(),setCount:absence?"0":"",normalSetCount:normalSet,qureoSetCount:qureoSet,slots:selectedSlots(),campParticipation:selectedCampParticipation(),campDates:selectedCampDates(),absenceReason:absenceReason,notes:normalNotes};
}
function showConfirm(){
 const d=collect(),camp=d.campParticipation==="none"?"不参加":(d.campParticipation==="one_day"?"1日参加":"全日参加")+"："+d.campDates.map(x=>fmt(x)).join("、");
 const campKey=d.campParticipation==="one_day"?"1日参加":d.campParticipation==="all_days"?"全日参加":"",campFee=campKey?Number((current.campPrices&&current.campPrices[campKey]||{})[d.grade]||0):0;
 const absence=d.setCount==="0",normalSet=d.normalSetCount||"未選択",qureoSet=d.qureoSetCount||"未選択",needed=required();
 const rows=[["生徒番号",d.studentId],["生徒氏名",d.studentName],["講習種別",d.courseType],["講習日程",current.ranges.map(r=>r.label+"："+fmt(r.startDate)+"～"+fmt(r.endDate)).join("／")],["学年区分",d.grade],["受講科目",d.subjects.join("、")||"なし"],["通常教科セット数",normalSubjects().length?(normalSet==="通い放題"?"通い放題":normalSet+"セット"):"対象なし"],["QUREOセット数",qureoSubject()?(qureoSet==="通い放題"?"通い放題":qureoSet+"セット"):"対象なし"],["最低必要コマ数",absence?"欠席登録":hasUnlimitedSet()?"通い放題を含むため指定なし":needed+"コマ"],...(absence?[["欠席理由",d.absenceReason]]:[["登録コマ",d.slots.map(x=>fmt(x.date)+" "+x.pair).join("／")||"登録なし"]]),["合宿参加",camp],[d.courseType+"の合計料金",(d.totalPrice+campFee).toLocaleString("ja-JP")+"円"],["追加テキストの購入",d.additionalTextPurchase],["連絡事項",d.notes||"なし"],["メールアドレス",d.email]];
 $("confirmationItems").innerHTML=rows.map(([k,v])=>"<div class='confirmation-item'><div class='confirmation-label'>"+esc(k)+"</div><div class='confirmation-value'>"+esc(v)+"</div></div>").join("");
 form.classList.add("hidden");$("confirmation").classList.remove("hidden");window.scrollTo({top:0,behavior:"smooth"});
}
async function submit(){
 $("submitButton").disabled=true;$("backButton").disabled=true;$("loading").classList.remove("hidden");
 try{const data=collect();await RED.submitApplication(data);$("textbookPurchaseLinkWrap").classList.toggle("hidden",data.additionalTextPurchase!=="購入する");$("textbookPurchaseLink").classList.toggle("hidden",data.additionalTextPurchase!=="購入する");$("confirmation").classList.add("hidden");$("success").classList.remove("hidden");window.scrollTo({top:0,behavior:"smooth"});}
 catch(e){alert(e.message||"申請できませんでした。");$("submitButton").disabled=false;$("backButton").disabled=false;$("loading").classList.add("hidden");}
}
async function init(){
 try{
 const r=await jsonp(RED.GAS_URL+"?action=course_config");
 if(!r||!r.success)throw new Error(r&&r.message||"講習情報を取得できませんでした。");
 courses=r.courses||[];
 if(!courses.length){load.textContent=r.configured?"現在、受付中の講習はありません。":"講習設定がまだ完了していません。教室へお問い合わせください。";return;}
 const today=new Date();today.setHours(0,0,0,0);const todayKey=[today.getFullYear(),String(today.getMonth()+1).padStart(2,"0"),String(today.getDate()).padStart(2,"0")].join("-");
 const ranked=courses.map(c=>({course:c,active:c.ranges.some(r=>r.startDate<=todayKey&&r.endDate>=todayKey),next:c.ranges.map(r=>r.startDate).filter(d=>d>=todayKey).sort()[0]||"",latest:c.ranges.map(r=>r.endDate).sort().reverse()[0]||""}));
 ranked.sort((a,b)=>Number(b.active)-Number(a.active)||(a.next&&b.next?a.next.localeCompare(b.next):a.next?-1:b.next?1:b.latest.localeCompare(a.latest)));
 current=ranked[0].course;$("courseType").value=current.type;$("courseTypeDisplay").textContent=current.type;
 renderIntroPriceTables();
  renderCourse();
 load.classList.add("hidden");ruleIntro.classList.remove("hidden");
 }catch(e){load.textContent=e.message||"講習情報を取得できませんでした。";}
}

ruleAcknowledged.addEventListener("change",()=>{ruleConfirm.disabled=!ruleAcknowledged.checked;});
ruleConfirm.addEventListener("click",()=>{if(!ruleAcknowledged.checked)return;ruleIntro.classList.add("hidden");form.classList.remove("hidden");window.scrollTo({top:0,behavior:"smooth"});});
$("grade").addEventListener("change",()=>{updateGradeLessonNotice();renderSetOptions();updatePriceDisplay();$("campSection").classList.toggle("hidden",!current||!current.campDates.length);updateCampSelection();validate();});
$("campDays").addEventListener("change",()=>{updateCampPrice();validate();});
$("subjects").addEventListener("change",()=>{const qChecks=[...$("subjects").querySelectorAll("input:checked")].filter(x=>x.value==="QUREO初級"||x.value==="QUREO中級");if(qChecks.length>1){qChecks.slice(0,-1).forEach(x=>x.checked=false);alert("QUREOは初級・中級のどちらか一方を選択してください。");}renderSetOptions();updateSetMode();updatePriceDisplay();$("campSection").classList.toggle("hidden",!current||!current.campDates.length);updateCampSelection();validate();});
["normalSetCount","qureoSetCount"].forEach(id=>$(id).addEventListener("change",()=>{updatePriceDisplay();validate();}));
$("setCount").addEventListener("change",()=>{updateSetMode();validate();});
form.addEventListener("input",validate);form.addEventListener("change",validate);
$("confirmButton").addEventListener("click",e=>{e.preventDefault();if(validate())showConfirm();});
form.addEventListener("submit",e=>{e.preventDefault();});
$("backButton").addEventListener("click",()=>{$("confirmation").classList.add("hidden");form.classList.remove("hidden");window.scrollTo({top:0,behavior:"smooth"});});
$("submitButton").addEventListener("click",submit);
init();
})();