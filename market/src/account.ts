import { $, metric, table, text } from './ui'
import { initializeApp } from 'firebase/app'
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut, signInAnonymously,
  signInWithEmailAndPassword, createUserWithEmailAndPassword, sendEmailVerification, sendPasswordResetEmail } from 'firebase/auth'
import { getFirestore, doc, getDoc, setDoc, collection, writeBatch, increment, serverTimestamp,
  query, orderBy, limit, getDocs, type Timestamp } from 'firebase/firestore/lite'

const config = import.meta.env.VITE_FIREBASE_CONFIG
const modal = $('modal') as HTMLDialogElement
const body = $('dialog-body')
const message = (s:string) => { $('msg').textContent = s }
const app = config ? initializeApp(JSON.parse(config)) : null
const db = app && getFirestore(app)
const auth = app && getAuth(app)

function open(title:string,wide=false) {
  modal.classList.toggle('wide',wide)
  message('')
  body.replaceChildren()
  text(body,'h2',title)
  if (!modal.open) modal.showModal()
}
function button(parent:HTMLElement,label:string,action:()=>Promise<void>|void,primary=false) {
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.textContent = label
  if (primary) btn.className = 'primary'
  btn.onclick = async () => {
    btn.disabled = true
    message('')
    try { await action() }
    catch { message('未能完成。請確認登入資料、彈出視窗權限或網路後再試。') }
    finally { btn.disabled = false }
  }
  parent.append(btn)
}

function profile(register=false) {
  if (!auth) return
  const user = auth.currentUser
  if (user && !user.isAnonymous) {
    open('我的帳號')
    text(body,'p',user.email ?? '')
    if (!user.emailVerified) {
      text(body,'p','請至信箱點選驗證連結，再重新登入。')
      button(body,'重寄驗證信',async()=>{ await sendEmailVerification(user);message('已要求寄送驗證信。') })
    }
    button(body,'登出',async()=>{ await signOut(auth);modal.close() },true)
    return
  }
  open(register?'註冊帳號':'登入 CB Radar')
  text(body,'p','免登入也能看盤。完成信箱驗證並登入後，管理員可查看信箱、登入時間及功能使用量。')
  const form = document.createElement('form')
  body.append(form)
  button(form,'使用 Google 登入',async()=>{
    await signInWithPopup(auth,new GoogleAuthProvider())
    modal.close()
  })
  function input(type:string,name:string,auto:string) {
    const label = document.createElement('label')
    label.textContent = name
    const el = document.createElement('input')
    el.type = type
    el.setAttribute('autocomplete',auto)
    el.required = true
    label.append(el)
    form.append(label)
    return el
  }
  const email = input('email','電子郵件','email')
  const password = input('password',register?'密碼（至少 10 個字元）':'密碼',register?'new-password':'current-password')
  password.minLength=register?10:1
  const submit = document.createElement('button')
  submit.className = 'primary'
  submit.textContent=register?'建立帳號':'使用信箱登入'
  form.append(submit)
  form.onsubmit=async e=>{
    e.preventDefault()
    submit.disabled=true
    try {
      const login = register ? createUserWithEmailAndPassword : signInWithEmailAndPassword
      const result = await login(auth,email.value.trim(),password.value)
      password.value=''
      if (register) await sendEmailVerification(result.user)
      if (!result.user.emailVerified) profile()
      else modal.close()
    } catch { message('暫時無法登入或註冊。請確認信箱、密碼，或使用忘記密碼。') }
    finally {submit.disabled=false}
  }
  button(form,register?'已有帳號，前往登入':'第一次使用？註冊帳號',()=>profile(!register))
  if (!register) button(form,'忘記密碼',async()=>{
    if (!email.reportValidity()) return
    await sendPasswordResetEmail(auth,email.value.trim())
    message('若有符合的帳號，將會收到重設連結。')
  })
}

function suggest() {
  open('網頁建議')
  if (!auth || !db) return message('請在正式網站使用建議功能。')
  text(body,'p','建議會送到私人後台，並可彙整寄給管理員。訪客使用匿名識別碼防止重複送出。請勿提供聯絡資料、密碼或持股明細。')
  const form = document.createElement('form')
  const note = document.createElement('textarea')
  note.placeholder='希望改善哪些功能？（2 至 800 字）'
  note.setAttribute('aria-label','建議內容')
  note.maxLength=800
  form.append(note)
  body.append(form)
  button(form,'送出建議',async()=>{
    const content = note.value.trim()
    if (content.length < 2) return message('請填寫至少 2 個字。')
    try {
      const user = auth.currentUser ?? (await signInAnonymously(auth)).user
      const ref = doc(collection(db,'feedback'))
      const batch = writeBatch(db)
      batch.set(doc(db,'feedbackLimit',user.uid),{last:serverTimestamp(),id:ref.id})
      batch.set(ref,{message:content,created:serverTimestamp()})
      await batch.commit()
      form.remove()
      message('建議已送到管理員後台，謝謝你。')
    } catch {message('未送出。每分鐘可留言一次，請確認網路並稍後再試。')}
  },true)
}

let lastTrack = 0
let trackingUid = ''
export function track(area:string) {
  const user = auth?.currentUser
  if (!db || !user?.emailVerified) return
  const now = Date.now()
  if (trackingUid === user.uid && now - lastTrack < 1200) return
  trackingUid = user.uid
  lastTrack = now
  const login = area === 'login'
  void setDoc(doc(db,'usage',user.uid),{
    email:user.email,updated:serverTimestamp(),views:increment(1),area,
    ...(login?{lastLogin:serverTimestamp(),logins:increment(1)}:{})
  },{merge:true}).catch(()=>{ $('notice').textContent='本次使用統計未寫入，仍可正常看盤。' })
}

async function dashboard() {
  if (!db || !auth?.currentUser?.emailVerified) return
  const uid = auth.currentUser.uid
  open('管理後台',true)
  message('讀取中…')
  const time = (t:Timestamp) => t.toDate().toLocaleString('zh-TW',{timeZone:'Asia/Taipei',hour12:false})
  try {
    const [stats,notes] = await Promise.all([
      getDocs(query(collection(db,'usage'),orderBy('updated','desc'),limit(500))),
      getDocs(query(collection(db,'feedback'),orderBy('created','desc'),limit(100))),
    ])
    if (!modal.open || !modal.classList.contains('wide') || auth.currentUser?.uid!==uid) return
    const users = stats.docs.map(d=>d.data())
    const cards = document.createElement('div')
    cards.className='cards'
    metric(cards,'已驗證活躍帳號',String(users.length),'最近使用的 500 個帳號內')
    metric(cards,'近七天使用者',String(users.filter(d=>Date.now()-d.updated.toMillis()<604800000).length),'不含訪客')
    metric(cards,'累計檢視',String(users.reduce((n,d)=>n+d.views,0)),'登入、重開與切換頁籤')
    body.append(cards)
    text(body,'p','統計來自已驗證帳號的網頁事件，供估算使用。重新開啟已登入頁面也計一次工作階段。')
    if (users.length) table(body,['信箱','最近工作階段','最近使用','工作階段','檢視'],users.map(d=>
      [d.email,time(d.lastLogin),time(d.updated),String(d.logins),String(d.views)]))
    text(body,'h2','網頁建議 · 最新 100 則')
    if (notes.empty) text(body,'p','還沒有留言。')
    else table(body,['收到時間','內容'],notes.docs.map(d=>[time(d.data().created),d.data().message]))
    message('')
  } catch { message('無權查看，或資料暫時無法讀取。') }
}

export function initAccount() {
  $("journal").onclick=()=>journal(0)
  $('dismiss').onclick = ()=>modal.close()
  modal.onclose=()=>{ body.replaceChildren();message('') }
  $('suggest').onclick=suggest
  if (!auth || !db) return
  auth.languageCode='zh-TW'
  $('account').hidden=false
  $('account').onclick=()=>profile()
  $('console').onclick=dashboard
  let previousUser:string|undefined
  onAuthStateChanged(auth,async user=>{
    if (previousUser && previousUser!==user?.uid) {
      $('live-stop').click()
      ;($('token') as HTMLInputElement).value=''
      $('broker-result').replaceChildren()
    }
    previousUser=user?.uid
    $('console').hidden=true
    if (modal.classList.contains('wide')) modal.close()
    $('account').textContent=user&&!user.isAnonymous?'帳號':'登入／註冊'
    if (!user?.emailVerified) return
    track('login')
    try {
      const owner=await getDoc(doc(db,'console','owner'))
      if (auth.currentUser?.uid===user.uid) $('console').hidden=!owner.exists()
    } catch { /* Non-admin accounts cannot read the owner record. */ }
  })
}

const studies = [
  ['2474','可成','206.50','AI 訂單能否帶動毛利率回升？',
   '第三季 AI 營收占比已達雙位數，但毛利率降至 21.99%。11 月營收 16.07 億元，年增 5.6%。',
   '三檔中較看好可成溫和回升。先看第四季毛利率能否高於第三季，再看 2027 年首季營業利益能否轉正。若營收成長仍伴隨毛利率下滑，應下修復甦預期。',
   'https://news.cnyes.com/news/id/6651346'],
  ['3481','群創','30.05','獲利改善能否延續？',
   '第三季每股盈餘 0.96 元，毛利率由去年同期的 7.89% 升至 14.85%。11 月營收年增 2.43%，低於前十一月累計的 9.07%。',
   '毛利已有改善，但單季獲利不足以支持股價大幅重估。接下來比較面板報價與營業利益，若報價走弱且毛利率回落，大幅反彈的依據就會減少。',
   'https://www.moneydj.com/kmdj/news/newsviewer.aspx?a=53e38d68-b7e1-4ecc-bd1d-c1af8a2ca260'],
  ['8105','凌巨','11.05','營收何時止跌？',
   '第三季毛利率 5.52%，每股虧損 0.05 元。9 至 11 月營收依序為 7.02、6.51、6.42 億元，11 月年減 10.87%。',
   '仍在等本業回穩。先觀察連續兩月營收年減幅是否縮小，再看單季營業利益能否轉正。若營收續降，即使股價反彈，也缺少獲利支撐。',
   'https://www.giantplus.com/news/finance']
]
function journal(index:number) {
  open('個人研究股票 · 2027 展望',true)
  const panel=document.createElement('div')
  panel.className='journal'
  body.append(panel)
  studies.forEach(([code,name],i)=>button(panel,name+' '+code,()=>journal(i),index===i))
  const [code,name,price,title,facts,view,url]=studies[index]
  text(panel,'h3',name+'｜'+title)
  text(panel,'strong','2026/12/31 收盤 '+price+' 元')
  text(panel,'p',facts)
  text(panel,'p',view)
  for(const [label,href] of [['研究資料',url],['營收紀錄','https://tw.stock.yahoo.com/quote/'+code+'.TW/revenue']]){
    const link=document.createElement('a')
    link.href=href
    link.textContent=label+'　'
    link.target='_blank'
    link.rel='noopener noreferrer'
    panel.append(link)
  }
  text(panel,'small','資料截至 2026/12/31，僅供研究。')
  text(panel,'h3',name+'討論 · 最新 50 則')
  const user=auth?.currentUser
  if(!user?.emailVerified || !db){
    text(panel,'p','請登入已驗證信箱的帳號後閱讀與留言。')
    if(auth) button(panel,'帳號／登入',()=>profile())
    return
  }
  const database=db
  const posts=collection(database,'studies',code,'posts')
  const input=document.createElement('textarea')
  input.maxLength=800
  input.placeholder='分享你的觀察（2–800 字）。會員可見，請勿提供個資。'
  input.setAttribute('aria-label',name+'留言')
  panel.append(input)
  const list=document.createElement('div')
  let version=0
  async function refresh(){
    const current=++version
    list.textContent='讀取中…'
    try {
      const result=await getDocs(query(posts,orderBy('created','desc'),limit(50)))
      if(current!==version || !panel.isConnected) return
      list.textContent=result.empty?'還沒有留言，歡迎分享第一則觀察。':''
      for(const post of result.docs){
        const data=post.data()
        const row=document.createElement('section')
        list.append(row)
        text(row,'small',(data.uid===user?.uid?'我':'會員')+' · '+data.created.toDate().toLocaleString('zh-TW',{timeZone:'Asia/Taipei'}))
        text(row,'p',data.message)
      }
    } catch { if(current===version) list.textContent='暫時無法讀取討論，請稍後重新整理。' }
  }
  button(panel,'送出留言',async()=>{
    const content=input.value.trim()
    if(content.length<2) return message('請輸入至少兩個字。')
    const ref=doc(posts)
    const batch=writeBatch(database)
    batch.set(ref,{uid:user.uid,message:content,created:serverTimestamp()})
    batch.set(doc(database,'studyLimit',user.uid),{code,id:ref.id,last:serverTimestamp()})
    try { await batch.commit() }
    catch { if(panel.isConnected) message('留言未送出。每分鐘限一則，請確認連線與帳號權限。'); return }
    if(input.value.trim()===content) input.value=''
    await refresh()
  },true)
  button(panel,'重新整理',refresh)
  panel.append(list)
  void refresh()
}
