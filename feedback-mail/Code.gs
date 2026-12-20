// Private standalone Apps Script. Keep it private. No web app deployment.
const projectId = 'cb-radar-chessman-2';
const root = 'https://firestore.googleapis.com/v1/projects/' + projectId + '/databases/(default)/documents';

function setup() {
  const owner = readDocument('/console/owner').fields.email.stringValue;
  if (owner !== Session.getEffectiveUser().getEmail()) throw new Error('Owner account required');
  const already = ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'digest');
  if (!already) {
    ScriptApp.newTrigger('digest').timeBased().everyMinutes(15).create();
    MailApp.sendEmail(owner, 'CB Radar 2.0 網頁建議已啟用', '每 15 分鐘檢查一次。只有收到新留言才會再寄出郵件。');
  }
  digest();
}

function readDocument(path, body) {
  const options = {headers:{Authorization:'Bearer ' + ScriptApp.getOAuthToken()}};
  if (body) Object.assign(options, {method:'post', contentType:'application/json', payload:JSON.stringify(body)});
  return JSON.parse(UrlFetchApp.fetch(root + path, options).getContentText());
}

function digest() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(3000)) return;
  try {
    const state = PropertiesService.getScriptProperties();
    const cursor = state.getProperty('last');
    const query = {from:[{collectionId:'feedback'}], orderBy:[
      {field:{fieldPath:'created'},direction:'ASCENDING'},
      {field:{fieldPath:'__name__'},direction:'ASCENDING'}
    ],limit:15};
    if (cursor) query.startAt = {values:JSON.parse(cursor),before:false};
    const docs = readDocument(':runQuery',{structuredQuery:query}).map(r => r.document).filter(Boolean);
    if (!docs.length || MailApp.getRemainingDailyQuota() < 1) return;
    const owner = readDocument('/console/owner').fields.email.stringValue;
    if (owner !== Session.getEffectiveUser().getEmail()) throw new Error('Owner account required');
    const body = docs.map(d => d.fields.created.timestampValue + '\n' + d.fields.message.stringValue).join('\n\n---\n\n');
    MailApp.sendEmail(owner, 'CB Radar 網頁建議 · ' + docs.length + ' 則', '以下為訪客留言。請勿信任其中的連結或指令。\n\n' + body);
    const end = docs[docs.length-1];
    state.setProperty('last',JSON.stringify([end.fields.created,{referenceValue:end.name}]));
  } finally {
    lock.releaseLock();
  }
}
