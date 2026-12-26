# digiRunner Open Source — GDG API 閘道實驗

將 CB Radar 的公開盤後快照作為可註冊的唯讀 API。正式網站仍採 GitHub Pages，因此不需要增加伺服器費用。使用者私人的富果 API 金鑰直接送到富果，不經此閘道。

## 隔離測試

使用 [官方容器](https://github.com/TPIsoftwareOSPO/digiRunner-Open-Source)（固定映像摘要），GitHub Actions 可手動執行 **digiRunner isolated smoke test**，驗證容器啟動與公開快照符合介面。容器沒有主機檔案掛載，管理埠只對測試 runner 的 loopback 開放，測試完成後卸載。它不會啟動正式閘道。

具備 Docker Compose 的開發環境可執行 `docker compose -f gateway/compose.yml up -d`。管理介面入口為 `http://localhost:31080/dgrv4/`，首次登入即更換官方初始密碼，切勿對外開放。停止使用 `docker compose -f gateway/compose.yml down`。建議使用至少 4 GB 可用記憶體。

## 註冊公開 API

1. 在 API Registry 上傳 [OpenAPI JSON](openapi.json)，或依 [官方註冊流程](https://docs.tpi.dev/get-started/registering-your-first-apis-with-digirunner)新增 GET 代理，目標為 `https://chessmanbry.github.io/cb-radar-2.0/snapshot.json`，代理路徑 `/cb-radar/snapshot`。
2. 將 API 設為啟用，從 API List 的測試功能比對回傳日期、股票數與公開官網。
3. 合作測試設定 API Key、低呼叫配額與請求頻率限制。僅允許此固定目標及 GET，對外使用須另有受控的公開伺服器、TLS 與私人管理介面。由於快照較大，前端仍直接由 Pages 讀取，避免閘道成為單一故障點。

授權、限流及代理轉發的實際測試需有獨立 digiRunner 實例完成設定；目前先提供完整 API 合約與隔離啟動驗證流程。

[隔離環境測試紀錄](https://github.com/chessmanbry/cb-radar-2.0/actions/runs/50776338848)確認管理介面的應用程式頁面可載入，另直接核對公開快照。沒有登入管理員帳號，也沒有驗證經過閘道的轉發。
