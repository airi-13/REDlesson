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
function updatePriceDisplay(){
 const display=$("priceDisplay"),grade=$("grade").value,normal=normalSubjects(),q=qureoSubject();
 if(!current||!grade||(!normal.length&&!q)){display.innerHTML="";return;}
 const keys=Object.keys(current.prices||{}).filter(x=>x!=="0").sort((x,y)=>x==="通い放題"?1:y==="通い放題"?-1:Number(x)-Number(y));
 const table=(key,selected)=>"<strong>"+esc(key)+" 料金</strong><div class='table-wrap'><table class='course-price-table'><thead><tr><th>セット回数</th><th>料金</th></tr></thead><tbody>"+keys.map(k=>{const amount=setAmount(k,key),label=k==="通い放題"?"通い放題":k+"セット";return "<tr"+(k===selected?" class='selected-price-row'":"")+"><th>"+label+"</th><td>"+(amount?amount.toLocaleString("ja-JP")+"円":"－")+"</td></tr>";}).join("")+"</tbody></table></div>";
 const parts=[];
 if(normal.length)parts.push(table(grade,selectedSet("normalSetCount")));
 if(q)parts.push(table(q,selectedSet("qureoSetCount")));
 display.innerHTML=parts.join("<div class='price-separator'></div>")+"<p><strong>講習料金合計："+priceTotal().toLocaleString("ja-JP")+"円</strong></p>";
}
function hasQureoSubject(){return selectedSubjects().some(x=>x==="QUREO初級"||x==="QUREO中級");}
function updatePriceDisplay(){
 const display=$("priceDisplay"),grade=$("grade").value,priceKey=priceGradeKey(),setKey=$("setCount").value;
 if(!current||!grade||!setKey||setKey==="0"){
  display.innerHTML="";
  return;
 }
 const keys=Object.keys(current.prices||{}).filter(x=>x!=="0").sort((x,y)=>{
  if(x==="通い放題")return 1;
  if(y==="通い放題")return -1;
  return Number(x)-Number(y);
 });
 const rows=keys.map(key=>{
  const row=current.prices[key]||{};
  const amount=Number(row[priceKey]||0);
  const label=key==="通い放題"?"通い放題":key+"セット";
  const selected=key===setKey?" class='selected-price-row'":"";
  return "<tr"+selected+"><th>"+label+"</th><td>"+(amount?amount.toLocaleString("ja-JP")+"円":"－")+"</td></tr>";
 }).join("");
 display.innerHTML="<strong>"+esc(priceKey)+" 料金</strong><div class='table-wrap'><table class='course-price-table'><thead><tr><th>セット回数</th><th>料金</th></tr></thead><tbody>"+rows+"</tbody></table></div>";
}

function renderSetOptions(){
 const counts=current?current.availableSetCounts||[]:[];
 const options='<option value="">選択してください</option>'+counts.map(k=>'<option value="'+esc(k)+'">'+(k==="通い放題"?"通い放題":k+"セット")+'</option>').join("");
 ["normalSetCount","qureoSetCount"].forEach(id=>{const el=$(id),prev=el.value;el.innerHTML=options;if(counts.includes(prev))el.value=prev;});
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
 $("coursePeriod").innerHTML=current?current.ranges.map(r=>"<div><strong>"+esc(r.label)+"</strong>："+fmt(r.startDate)+"～"+fmt(r.endDate)+"</div>").join(""):"";
 renderSetOptions();updatePriceDisplay();$("slotDays").innerHTML="";$("campDays").innerHTML="";if(!current)return;
 current.ranges.forEach(range=>{const group=document.createElement("div");group.className="course-range";group.innerHTML="<h3>"+esc(range.label)+"</h3>";range.dates.forEach(date=>{const day=document.createElement("section");day.className="slot-day";day.innerHTML="<h4>"+fmt(date)+"</h4><div class='slot-grid'>"+timeSlots.map((slot,i)=>"<label class='slot-choice'><input type='checkbox' value='"+slot.id+"' data-index='"+i+"' data-date='"+date+"'><span>"+slot.id+"<small>"+slot.time+"</small></span></label>").join("")+"</div>";group.appendChild(day);});$("slotDays").appendChild(group);});
 const q=hasQureoSubject();
 $("campSection").classList.toggle("hidden",q||!current.campDates.length);
 
 $("campDays").innerHTML=current.campDates.length?current.campDates.map((date,i)=>"<label class='camp-choice'><input type='checkbox' checked value='"+date+"'><span><strong>"+(i+1)+"日目</strong>　"+fmt(date)+"　13:30～20:10</span></label>").join(""):"<p class='muted'>この講習の合宿日程は設定されていません。</p>";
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
 if(!current)return;
 const grade=$("grade").value,q=hasQureoSubject(),count=selectedCampDates().length,total=current.campDates.length,mode=selectedCampParticipation();
 const key=mode==="one_day"?"1日参加":mode==="all_days"?"全日参加":"";
 const amount=key?Number((current.campPrices&&current.campPrices[key]||{})[grade]||0):0;
 $("campPriceDisplay").textContent=q?"QUREOは合宿対象外です。":!count?"合宿不参加":mode==="invalid"?"参加日が一部のみ選択されています。1日参加（1日だけ）または全日参加（すべて）を選択してください。":key+"："+(amount?amount.toLocaleString("ja-JP")+"円":"料金未設定");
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
 const normalSet=selectedSet("normalSetCount"),qureoSet=selectedSet("qureoSetCount"),normalValid=!normal.length||!!normalSet&&setAmount(normalSet,grade)>0,qureoValid=!q||!!qureoSet&&setAmount(qureoSet,q)>0;
 const normalEnough=!normal.length||isUnlimited(normalSet)||Number(normalSet)>=normal.length;
 const qureoEnough=!q||isUnlimited(qureoSet)||Number(qureoSet)>=1;
 const needed=required(),chosen=selectedSlots().length,rawChosen=selectedSlotInputs().length,slotPairsValid=slotSelectionIsValid(),unlimited=hasUnlimitedSet();
 const absenceReason=$("absenceReason").value.trim();
 $("normalSetError").textContent=normalSet&&!normalEnough?"通常教科の選択科目数以上のセット数を選択してください。":"";
 $("qureoSetError").textContent=qureoSet&&!qureoEnough?"QUREOは1セット以上を選択してください。":"";
 $("setCountError").textContent="";
 $("slotsCount").textContent=absence?"欠席登録のためコマ選択は不要です。":unlimited?"選択："+rawChosen+"枠（"+chosen+"コマ分・通い放題を含む）": "選択："+rawChosen+"枠（"+chosen+"コマ分）／必要："+needed+"コマ";
 $("studentIdError").textContent=id&&/^1139\\d{5}$/.test(id)?"":"生徒番号は1139で始まる9桁の半角数字で入力してください。";
 $("studentNameError").textContent=name?"":"氏名を入力してください。";
 $("emailError").textContent=email&&/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)?"":"メールアドレスを正しく入力してください。";
 $("courseTypeError").textContent=current?"":"講習種別を選択してください。";
 $("gradeError").textContent=grade?"":"学年区分を選択してください。";
 $("subjectsError").textContent=!absence&&!normal.length&&!q?"受講する科目を1つ以上選択してください。":"";
 $("absenceReasonError").textContent=absence&&!absenceReason?"欠席理由を入力してください。":"";
 $("slotsError").textContent=absence?"":!slotPairsValid?"1コマは連続する2枠を選択してください。":!unlimited&&needed&&chosen>needed?"選択コマ数が必要コマ数を超えています。":!unlimited&&needed&&chosen<needed?"あと"+(needed-chosen)+"コマ分（"+((needed-chosen)*2-rawChosen%2)+"枠）選択してください。":"";
 const priceValid=absence||(normalValid&&qureoValid&&normalEnough&&qureoEnough&&priceTotal()>0);
 const campMode=selectedCampParticipation(),campKey=campMode==="one_day"?"1日参加":campMode==="all_days"?"全日参加":"",campFee=campKey?Number((current&&current.campPrices&&current.campPrices[campKey]||{})[grade]||0):0,campValid=hasQureoSubject()||!current||!current.campDates.length||campMode==="none"||(campMode!=="invalid"&&campFee>0);
 updateCampPrice();
 const ok=!!current&&/^1139\\d{5}$/.test(id)&&!!name&&/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)&&!!grade&&priceValid&&(absence?!!absenceReason:slotPairsValid&&needed>0&&(unlimited||chosen===needed))&&campValid;
 $("confirmButton").disabled=!ok;
 return ok;
}
function collect(){
 const grade=$("grade").value,normalSet=selectedSet("normalSetCount"),qureoSet=selectedSet("qureoSetCount"),absence=!normalSubjects().length&&!qureoSubject()&&$("setCount").value==="0";
 const totalPrice=absence?0:priceTotal(),absenceReason=$("absenceReason").value.trim(),normalNotes=$("notes").value.trim();
 return {action:"course",grade:grade,totalPrice:totalPrice,studentId:$("studentId").value.trim(),studentName:$("studentName").value.trim(),email:$("email").value.trim(),courseType:current.type,subjects:selectedSubjects(),setCount:absence?"0":"",normalSetCount:normalSet,qureoSetCount:qureoSet,slots:selectedSlots(),campParticipation:hasQureoSubject()?"none":selectedCampParticipation(),campDates:hasQureoSubject()?[]:selectedCampDates(),absenceReason:absenceReason,notes:normalNotes};
}
function showConfirm(){
 const d=collect(),camp=d.campParticipation==="none"?"不参加":(d.campParticipation==="one_day"?"1日参加":"全日参加")+"："+d.campDates.map(x=>fmt(x)).join("、");
 const campKey=d.campParticipation==="one_day"?"1日参加":d.campParticipation==="all_days"?"全日参加":"",campFee=campKey?Number((current.campPrices&&current.campPrices[campKey]||{})[d.grade]||0):0;
 const absence=d.setCount==="0",normalSet=d.normalSetCount||"未選択",qureoSet=d.qureoSetCount||"未選択",needed=required();
 const rows=[["生徒番号",d.studentId],["生徒氏名",d.studentName],["講習種別",d.courseType],["講習日程",current.ranges.map(r=>r.label+"："+fmt(r.startDate)+"～"+fmt(r.endDate)).join("／")],["学年区分",d.grade],["受講科目",d.subjects.join("、")||"なし"],["通常教科セット数",normalSubjects().length?(normalSet==="通い放題"?"通い放題":normalSet+"セット"):"対象なし"],["QUREOセット数",qureoSubject()?(qureoSet==="通い放題"?"通い放題":qureoSet+"セット"):"対象なし"],["最低必要コマ数",absence?"欠席登録":hasUnlimitedSet()?"通い放題を含むため指定なし":needed+"コマ"],...(absence?[["欠席理由",d.absenceReason]]:[["登録コマ",d.slots.map(x=>fmt(x.date)+" "+x.pair).join("／")||"登録なし"]]),["合宿参加",camp],["講習料金",d.totalPrice.toLocaleString("ja-JP")+"円"],["合宿料金",campFee.toLocaleString("ja-JP")+"円"],["合計料金",(d.totalPrice+campFee).toLocaleString("ja-JP")+"円"],["連絡事項",d.notes||"なし"],["メールアドレス",d.email]];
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
 const today=new Date();today.setHours(0,0,0,0);const todayKey=[today.getFullYear(),String(today.getMonth()+1).padStart(2,"0"),String(today.getDate()).padStart(2,"0")].join("-");
 const ranked=courses.map(c=>({course:c,active:c.ranges.some(r=>r.startDate<=todayKey&&r.endDate>=todayKey),next:c.ranges.map(r=>r.startDate).filter(d=>d>=todayKey).sort()[0]||"",latest:c.ranges.map(r=>r.endDate).sort().reverse()[0]||""}));
 ranked.sort((a,b)=>Number(b.active)-Number(a.active)||(a.next&&b.next?a.next.localeCompare(b.next):a.next?-1:b.next?1:b.latest.localeCompare(a.latest)));
 current=ranked[0].course;$("courseType").value=current.type;$("courseTypeDisplay").textContent=current.type;
 renderCourse();
 load.classList.add("hidden");ruleIntro.classList.remove("hidden");
 }catch(e){load.textContent=e.message||"講習情報を取得できませんでした。";}
}

ruleAcknowledged.addEventListener("change",()=>{ruleConfirm.disabled=!ruleAcknowledged.checked;});
ruleConfirm.addEventListener("click",()=>{if(!ruleAcknowledged.checked)return;ruleIntro.classList.add("hidden");form.classList.remove("hidden");window.scrollTo({top:0,behavior:"smooth"});});
$("grade").addEventListener("change",()=>{renderSetOptions();updatePriceDisplay();$("campSection").classList.toggle("hidden",hasQureoSubject()||!current||!current.campDates.length);updateCampSelection();validate();});
$("campDays").addEventListener("change",()=>{updateCampPrice();validate();});
$("subjects").addEventListener("change",()=>{const qChecks=[...$("subjects").querySelectorAll("input:checked")].filter(x=>x.value==="QUREO初級"||x.value==="QUREO中級");if(qChecks.length>1){qChecks.slice(0,-1).forEach(x=>x.checked=false);alert("QUREOは初級・中級のどちらか一方を選択してください。");}renderSetOptions();updateSetMode();updatePriceDisplay();$("campSection").classList.toggle("hidden",hasQureoSubject()||!current||!current.campDates.length);if(hasQureoSubject())$("campDays").querySelectorAll("input:checked").forEach(x=>x.checked=false);updateCampSelection();validate();});
["normalSetCount","qureoSetCount"].forEach(id=>$(id).addEventListener("change",()=>{updatePriceDisplay();validate();}));
$("setCount").addEventListener("change",()=>{updateSetMode();validate();});
form.addEventListener("input",validate);form.addEventListener("change",validate);
form.addEventListener("submit",e=>{e.preventDefault();if(validate())showConfirm();});
$("backButton").addEventListener("click",()=>{$("confirmation").classList.add("hidden");form.classList.remove("hidden");window.scrollTo({top:0,behavior:"smooth"});});
$("submitButton").addEventListener("click",submit);
init();
})();