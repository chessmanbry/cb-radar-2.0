# Security

請透過 [GitHub 私密漏洞通報](https://github.com/chessmanbry/cb-radar-2.0/security/advisories/new) 提供重現方式、受影響功能與最小測試資料。如果無法使用通報入口可先聯絡維護者。請勿在公開議題貼上 API 金鑰、使用者信箱或私密資料。

- 公開行情與模型由 GitHub Pages 提供，使用者裝置直接連至富果，沒有本機對外伺服器或共用行情金鑰。使用者金鑰僅暫存記憶體，個人行情啟用後會跟隨目前個股與最多四檔其他自選股，並在背景、關頁、切換本站帳號、登出或主動中斷時清除。個人行情與分 K 不寫入公開快照或策略匯出。
- Firestore 預設拒絕未授權存取。已驗證帳號只能更新自己的使用記錄；匿名建議寫入須搭配每個識別碼至少一分鐘一次的原子提交。管理員信箱存於私人文件。匿名識別碼可能被重新建立，配額仍可能遭濫用。免費配額超過時資料庫功能可能暫停，公開靜態行情不受 Firestore 讀寫限制影響。
- 依賴變更、每日資料更新與 Pages 發布均保留 GitHub 歷史。GitHub Actions 的預設 token 為唯讀，工作只授予必要權限。須保持 Secret Scanning、Push Protection、Dependabot 開啟。
- 建議 GitHub 帳號使用二階段驗證及 Passkey，保持 macOS、瀏覽器與工具鏈更新。保護復原碼、GitHub、Google 與富果金鑰。網站的公開 Firebase Web 設定不是管理憑證。
- digiRunner 的管理介面僅在隔離的本機或實驗環境使用。正式環境若使用閘道，設定 TLS、管理介面私人存取、輪替管理憑證、限流及稽核。不得將使用者的個人資料或授權行情經由公共閘道轉發。
