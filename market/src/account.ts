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
