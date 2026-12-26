# CB Radar 2.0

研究台股公司宣布發行可轉債（CB）、買回庫藏股前後，股價、成交量與券商分點如何變化。沿用 [tiffany950503-prog/cb-radar](https://github.com/tiffany950503-prog/cb-radar) 的 Streamlit、SQLite、每日快照與 Git 歷史，2.0 新增共用的網頁和 Capacitor 看盤介面，以及可重跑的模型比較。開發進度見 [PR #1](https://github.com/chessmanbry/cb-radar-2.0/pull/1)。

## [開啟免費台股股票分析網站](https://chessmanbry.github.io/cb-radar-2.0/)

免登入即可看日 K、畫圖、查看事件與試算策略。GitHub Actions 預定週一至週五台灣時間 14:47、15:37 先更新現股，17:30、20:30 更新整份研究快照，次日 08:17 補抓。網站開啟、回到前景和前景每五分鐘會檢查公開收盤價。排程可能延遲，休市或來源未回報時保留最近有效日期。請分別確認股票、CB 與研究資料日期。

- **策略與模型** 依序設定收盤訊號、量能與出場條件，以次一交易日開盤進場。顯示成本後的逐筆結果與最大回撤，可匯出到 [Python 與 QuantFlow 自訂節點](quantflow/README.md)。
- **券商排行** 「籌碼」收錄[櫃買中心熱門股證券商進出排行](https://data.gov.tw/dataset/11628)，表列當日上榜股票與各券商的總買量及總賣量。由於原表沒有分公司代碼，不拿來計算分點集中度。排行及[上市](https://data.gov.tw/dataset/11549)、[上櫃](https://data.gov.tw/dataset/11371)收盤資料依[政府資料開放授權條款第 1 版](https://data.gov.tw/license)使用。
- **籌碼** 以[集保股權分散表](https://data.gov.tw/dataset/11452)比較公告前後最近兩期逾 400 張、逾千張的持股占比，搭配價量。週報不含券商身分，無法確認特定主力進場。歷史檔取自 [TDCC 封存](https://github.com/wirelessr/tdcc-opendata-archive)。分點明細限使用者取得授權後自行載入。
- **波段** 分開追蹤 CB 決議、實際發行與庫藏股決議，估算次一交易日開盤進場後 1、5、10、20 日的報酬。公告不代表已執行。
- **當沖** 使用 trading-signals 的 ATR 和前高突破條件模擬進場與停損。日線無法確定盤中先後，提供情境範圍。邏輯迴歸估計下一交易日最低價比開盤低至少 2% 的風險，按時間切分驗證。僅供研究，無下單功能。
- **帳號與建議** 支援 Google、信箱註冊及驗證。管理員可查看最近 500 個已驗證帳號的工作階段與使用量及最新 100 則留言，統計不含訪客。重開頁面也計工作階段。

### 強勢股與個股標籤

首頁「強勢股」列出前六檔，按「看榜單」展開所有符合條件的上市櫃股票。依當日漲幅排序，同幅時量比高者優先。選股可搜尋「放量」「20 日新高」「庫藏股決議」等標籤。點股價下方的標籤可核對資料日期、計算條件、數值或公告標題。

- **篩選條件**　當日漲幅至少 3%、收盤高於含當日的 20 日均線、成交至少 1,000 張且達前 5 個交易日均量的 1.5 倍。缺少連續日 K 或可比漲跌幅的股票不入榜。這是本站自訂的盤後條件，未預測隔日報酬。
- **交叉檢查**　[上市日報](https://data.gov.tw/dataset/11549)和[上櫃行情](https://data.gov.tw/dataset/11370)須與原日 K 的代號、日期及收盤價相符，才用漲跌價差除以「收盤價減漲跌價差」計算漲跌幅。成交量沿用原日 K，避免混用上櫃不同口徑。
- **市場概況**　可切換上櫃[成交額](https://data.gov.tw/dataset/17251)、[漲幅](https://data.gov.tw/dataset/17252)、[跌幅](https://data.gov.tw/dataset/17253)排行。日期不合時僅展示原榜單。上市[每 5 秒委託成交統計](https://data.gov.tw/dataset/11671)收齊全天後，將累計成交金額換算為九個半小時區間的成交額和占比，僅供盤後觀察上市大盤，無法推算個股內外盤。
- **資料日期**　每項榜單各自標示日期。公告取近 20 個交易日內各類最新決議。集保標籤比較最近兩期逾 400 張持股占比，變動達 0.5 個百分點才顯示。各項資料依[政府資料開放授權條款第 1 版](https://data.gov.tw/license)使用，免登入及個人金鑰。

### 盤中量化研究

股價旁的「日 K」只更新日線。要在站內看盤中報價，按「連接個人行情」並使用本人的行情金鑰。盤中由裝置直接向 [行情 API](https://developer.fugle.tw/docs/data/intro/) 以一條 WebSocket 訂閱[聚合行情](https://developer.fugle.tw/docs/data/websocket-api/market-data-channels/aggregates/)。按[基本用戶額度](https://developer.fugle.tw/pricing)最多同時五檔，優先目前個股，再按加入順序取其他自選。切換個股自動替換訂閱。收盤後重新連線可讀當日最後的聚合行情，盤後快照不觸發即時訊號，也不會取代官方日 K。選股清單的色條和時間只出現在收到個人報價的股票，其他股票顯示盤後價格。當沖區每 30 秒更新目前個股的分鐘 K，可切換 1、5、15 分。金鑰只暫存於前景工作階段，按中斷、切到背景或關頁會清除。

盤中串流未回報或最近成交已超過 10 秒，裝置會透過同一份個人授權[查詢目前個股](https://developer.fugle.tw/docs/data/http-api/intraday/quote/)，同一選股期間每次查詢至少間隔 10 秒。畫面以「定時查價」和實際成交時間標示補查所得的新價格。網路中斷時最多自動重連兩次。分 K 暫時無法取得時另行重試。只有定時報價或分 K 不完整時會暫停盤中訊號。服務拒絕驗證或日內查詢達限時會停止連線。

內盤為累計委買價成交量，外盤為累計委賣價成交量，差額獨立列為未分類。試撮不計。盤中暫估 K 棒以整股量按每張千股換算，盤後日報涵蓋範圍不同。報價以提供者最近實際成交時間標示，超過兩分鐘停止標為即時。當日尚未有有效行情時不推算內外盤。

無公開轉播授權時不共享個人串流。參考[證交所資訊規範](https://www.twse.com.tw/zh/products/information/qa.html)、[櫃買中心契約](https://www.tpex.org.tw/zh-tw/service/data/product/real-time.html)與[Yahoo 服務條款](https://legal.yahoo.com/tw/zh-hant/yahoo/terms/otos/index.html)。分點提供[上市](https://bsr.twse.com.tw/bshtm/bsWelcome.aspx)與[上櫃](https://www.tpex.org.tw/zh-tw/mainboard/trading/info/brokerBS.html)官方查詢入口，請按網站要求完成個別查詢。

盤中模型使用 [mljs/random-forest](https://github.com/mljs/random-forest)（MIT），以最近歷史分鐘 K 在本機訓練隨機森林。目標為後續五根完整 1 分 K 最低價相對前一根收盤下探至少 0.3%。依交易日切分訓練與最後兩天測試，顯示 Brier 分數及固定比例基準。至少五天完整歷史及正負樣本才顯示預測。多方情境採最近十根完整分 K 高點突破及 ATR(14) 停損；行情過期或停盤時停用盤中訊號。模型投票比例未經機率校準，亦不涉及下單。

### 部署與私人通知

網站透過 GitHub Actions 部署 GitHub Pages，排程使用預設分支。公開行情歷史以 gzip 儲存於 `data/scheduled-history`，每次先還原再補抓最近 30 天；若資料下載或建置失敗，保留上一次成功發布的網站。自架時在 Firebase 啟用 Google、Email/Password、匿名登入與 Firestore，設定授權網域、套用 [存取規則](firestore.rules)，並在主控台建立 `console/owner` 文件，將 `email` 設為管理員已驗證信箱。將 Firebase Web 設定以單行 JSON 放進 `market/.env.local` 的 `VITE_FIREBASE_CONFIG`，同步修改 HTML 的 CSP、canonical、sitemap 與腳本的專案 ID。不要放入服務帳號或任何私鑰。訪客送出建議時使用匿名識別碼，每個識別碼每分鐘限一次，仍需留意濫用及免費配額。

在私人 Apps Script 專案放入 [通知程式](feedback-mail/Code.gs) 和 [權限清單](feedback-mail/appsscript.json)。由管理員執行 `setup` 並授權後，確認 `digest` 觸發器及啟用信。每 15 分鐘至多轉寄 15 則新留言，無新留言時不寄。無須發布成網頁應用程式。若停用排程，後台仍可收件。

正式網站由預設分支的 daily-cb-data 工作部署。修改前端程式會自動觸發工作，也可在 GitHub Actions 手動執行。社團可使用 [digiRunner 閘道實驗](gateway/README.md)，包含隔離容器、OpenAPI 合約與 GitHub Actions 啟動測試。資安措施見 [SECURITY.md](SECURITY.md)。

## 先試一筆公告

「股債看盤」預設開啟大豐電（6184）。這家公司在 [11 月 9 日](data/disclosures/2026-11-09.json)決議發行 CB，在 [12 月 3 日](data/disclosures/2026-12-03.json)決議買回庫藏股。「兩類皆有」會列出兩筆，「同日雙公告」會排除這組不同日的事件。點 K 線下方任一公告即可查看個別反應。

1. 進入「股債看盤 → 籌碼」，選「庫藏股買回」，再選 2026-12-11 大立（4716）。也可從個股 K 線下方的公告進入。
2. 預設看前後各 5 個已收錄交易日。公告日獨立列出，避免把盤後消息當作當天盤中就已知。可切成 1 日、10 日或單日。
3. 不需帳號即可讀公告主旨、發言時間、前收、後期收盤和前後成交量比。要看券商分點明細，匯入有權使用的分點 CSV，或在個人環境輸入自己的 FinMind Sponsor Token。
4. 切換「同日雙公告」尋找同一公司在同一發言日宣布發行 CB 及買回股份的紀錄。若清單空白，代表收錄的主旨中未配對成功。仍可手動選股及指定基準日。

「技術線圖」有日、週、月 K，支援均線、布林通道、成交量、MACD、RSI、KDJ。支援趨勢線、水平線、垂直線、矩形、測幅、文字註記、斐波那契回撤、射線、延長線、價格通道與平行線。可切換顏色、吸附、鎖定、隱藏及復原重做。日週月畫線依股票與週期存在裝置，分 K 畫線只留在本次個股連線。「可轉債」另列債券行情、發行履歷、實際發行日後 5 與 20 筆現股價格報酬。

本次從 2026-07-06 到 12-20 的 168 份日報中，依主旨篩選並去重後，共有 108 筆 CB 與 203 筆庫藏股候選決議。其中 108 筆 CB 與 182 筆庫藏股可對應到 2,002 檔行情中的股票。2355、3260、4916、5292、6184 在這段期間兩類都有，未找到同日配對。分類有漏列可能，不能推論市場上從未發生。

## 分點怎麼讀

- 每個分點按代號合併各價位，用成交股數加權計算買進與賣出均價。每日淨買超最大的 15 個正值加上淨賣超最大的 15 個負值，得到當日淨額。期間集中度等於逐日淨額合計除以期間總成交股數。選取概念參考 [CMoney 公開介紹](https://www.cmoney.tw/notes/note-detail.aspx?cid=22814&nid=1149)，此處自行計算，不保證與其他軟體相同。
- 只在觀察期完整、每日買進與賣出股數分別等於日 K 成交量時比較集中度。明細缺漏或交易範圍不同時，仍能檢視已載入的分點排名。完整時還會顯示淨額增加最多的分點與後期買超天數。賣超縮小也會使淨額增加，應一起看後期正負號。
- 同一分點可能代理多位投資人。這些數字無法證實特定主力進場、公司實際買回或公告造成股價變化。
- [FinMind 分點資料說明](https://finmind.github.io/tutor/TaiwanMarket/Chip/)列有權限和使用限制。每個查詢日消耗一次請求。Token 只送到 FinMind，查詢時清空輸入欄，不寫入專案或裝置儲存空間。請勿在公用服務共享帳號、快取或轉發明細。對外展示資料須另確認授權。

CSV 支援 UTF-8 及 Big5，日期為 YYYY-MM-DD，股數單位為股，可將多日合併成一檔。保留分點代號的前導零。檔案只在本機解析，欄名可用下列任一列。

```csv
日期,股票代碼,分點代號,分點名稱,價格,買進股數,賣出股數
```

```csv
date,stock_id,securities_trader_id,securities_trader,price,buy,sell
```

## 在本機啟動

開發版使用 Python 3.13、Node.js 24 和 npm。macOS 若無 OpenMP，可先用 `brew install libomp` 準備 XGBoost 和 LightGBM 的執行環境。

```sh
git clone --branch codex/stock-research https://github.com/chessmanbry/cb-radar-2.0.git
cd cb-radar-2.0
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements-research.txt
python market_data.py --end 2026-12-18 --days 168
python disclosures.py --end 2026-12-20 --days 168
python ownership.py --from-week 2026-07-03
python market_snapshot.py --through 2026-12-20 --research
npm --prefix market ci
npm --prefix market run build
streamlit run app.py
```

以上日期用於重現研究。追蹤近期資料可省略 `--end` 和 `--through`。只想看盤可改裝 `requirements.txt`，匯出時省略 `--research`。只開前端可執行 `npm --prefix market run dev`。

| 程式 | 資料及更新方式 |
| --- | --- |
| `market_data.py` | 收集證交所上市、櫃買中心上櫃和 CB 盤後日報，檢核日期、價量後存入本機 `data/market-cache/`。天數為日曆天，第一次下載需數分鐘，重跑可補缺。 |
| `disclosures.py` | 從[公開資訊觀測站當日重大訊息](https://mopsov.twse.com.tw/mops/web/t05st02)逐日收錄候選公告至 `data/disclosures/`。報表含前一晚，依發言日期、時間、公司、類別及主旨去重。主旨規則排除更正、展延與執行完畢等，可能漏列或誤列，請核對原文。 |
| `market_snapshot.py` | 合併日報、存續債券 CSV、歷史條款和可對應股票的公告，輸出 `market/public/snapshot.json`。未收錄的發行、停牌日、缺價日不補值，歷史條款涵蓋範圍受封存資料限制。 |
| `app.py` | 首頁進入「股債看盤」載入建置時的快照。「股票分析」按側欄日期提供股債指標與研究。 |

每日工作流程已加上最近七個日曆日的公告補抓。排程須在預設分支啟用 GitHub Actions 後才會執行，不會自動發佈網站或 App。更新本機資料後重新匯出快照並建置。看盤右上角更新按鈕只向 FinMind 查詢所選股票近一年日 K。

## iOS 和 Android

網頁與 App 共用 `market/src`、[KLineCharts](https://github.com/klinecharts/KLineChart) 和資料快照。[Capacitor](https://github.com/ionic-team/capacitor) 封裝看盤，不需在手機執行 Python。完整研究與模型訓練保留在 Python 端。

```sh
npm --prefix market run sync
npm --prefix market run ios
npm --prefix market run android
```

同步後按需要開啟其中一個平台。iOS 用 Xcode，最低 iOS 16。Android 用 Android Studio、SDK 37，最低 API 26。正式發行需另外設定簽章與資料授權。應用程式識別碼為 `io.github.chessmanbry.cbradar`。

## 模型比較

`python research_models.py` 比較相同股票與日期。A 使用現股近 1、5 期報酬，B 加入同公司當天有成交 CB 的平均收盤價與總成交張數。歷史日報以債券代號前四碼對應股票並排除名稱含 E 的債券，代碼對應有誤差風險。目標為下一份日報的現股收盤報酬。原始價格受除權息影響。缺漏日報會改變觀測間隔。

至少 60 個訓練日期，最後 20 個有效特徵日期留作測試，訓練標籤須早於測試起點。以下為 2026-07-06 至 12-18 共 114 份日報的單次結果，訓練 14,165 筆，測試 2,900 筆。測試特徵日期從 11-20 至 12-17。平均絕對誤差單位為百分點，越小越好。

| 演算法 | A 現股 | B 現股加 CB |
| --- | ---: | ---: |
| [Ridge](https://github.com/scikit-learn/scikit-learn) | 4.0518 | 4.0508 |
| [Random Forest](https://github.com/scikit-learn/scikit-learn) | 4.1281 | 4.0882 |
| [XGBoost](https://github.com/dmlc/xgboost) | 4.1478 | 4.1329 |
| [LightGBM](https://github.com/microsoft/LightGBM) | 4.1519 | 4.1455 |
| [CatBoost](https://github.com/catboost/catboost) | 4.1676 | 4.1919 |

四個模型的誤差略降，CatBoost 上升。單一測試期不足以推論未來表現。公告與分點目前用於事件分析，沒有納入 A/B 模型，避免混用發行日和決議日。

### 選配 Kronos-mini

[官方 Kronos 程式](https://github.com/shiyu-coder/Kronos)獨立載入，模型及 tokenizer 的版本固定於 `kronos_check.py`。首次執行需連線至 Hugging Face。每次只讀過去 60 根日 K，逐日驗證最後 20 筆。

```sh
python -m pip install -r requirements-kronos.txt
git clone https://github.com/shiyu-coder/Kronos.git .kronos
git -C .kronos checkout 67b630e67f6a18c9e9be918d9b4337c960db1e9a
python kronos_check.py 3033 --through 2026-12-18
```

3033 的單股測試誤差為 2.6510 百分點，預測零報酬的基準為 2.4370 百分點。這次 Kronos 誤差較大。樣本和上表不同，請分開解讀。

### 驗證

```sh
python -m unittest -v test_stock_research test_disclosures
npm --prefix market test
```

圖表與指標亦使用 [Plotly](https://github.com/plotly/plotly.py) 和 [ta](https://github.com/bukosabino/ta)。原專案未附獨立 LICENSE。請保留來源，發布前分別確認原作者、外部套件、模型權重及資料的使用條件。本專案供研究，無下單功能。

## 原專案資料流程

每個交易日收盤後抓可轉債、股價、法人資料，串成一張表，算出每檔可轉債的轉換價值和溢價率。

原版紀錄：2026-10-22（第一版完成，已用華星光三、今國光三實際驗證）

## 檔案

```
fetch.py              每日抓資料 → data/raw/<日期>/*.json（約 1～2 分鐘）
build.py              串表＋計算＋健康檢查 → data/cb.db、data/daily_<日期>.csv
mops_conv_price.py    MOPS 最新轉換價 → data/conv_price_adjustments.csv（每週手動）
check_ready.py        檢查今天的資料出來了沒（決定排程時間用）
verify_sample.py      抽 30～50 檔產生核對表、計算和外部資料的一致率
backfill.py           補抓缺少的交易日（排程用 --auto 自動補）
alerts.py             今日訊號的判斷條件
metrics.py            分析指標（溢價率、債股性、賣回收益率、波動度、實證 Delta…）
app.py                研究 App（streamlit run app.py）
discover_endpoints.py 列出櫃買中心 OpenAPI 的債券端點（已用過，留作參考）
config.py             網址、欄位對照、門檻設定
.github/workflows/    每日自動執行 fetch.py、build.py
```

## 資料來源

| 資料 | 來源 | 方式 | 備註 |
| --- | --- | --- | --- |
| 可轉債發行條件 | 櫃買中心 OpenAPI `/v1/bond_ISSBD5_data` | JSON | 只有「發行時」轉換價 |
| 可轉債每日收盤價 | 櫃買中心每日行情檔 `RSta0113.<日期>-C.csv` | CSV（Big5） | OpenAPI 沒有可轉債行情；只取「等價」列 |
| 上市股價 | 證交所每日收盤行情 `MI_INDEX` | JSON，可指定日期 | OpenAPI 的 `STOCK_DAY_ALL` 只有最新一天且更新較晚，已不用 |
| 上櫃股價 | 櫃買中心「上櫃股票每日收盤行情」`afterTrading/otc` | JSON，可指定日期 | 原本的 OpenAPI 只有最新一天、1.3 萬筆常下載中斷，2026-11-12 改用這個 |
| 三大法人 | 證交所 `T86`＋櫃買中心三大法人買賣明細 | JSON，一次全市場 | 近 5 個交易日共 10 個請求；原本用 FinMind 要 40 分鐘，已改掉 |
| 最新轉換價 | 公開資訊觀測站「最近三個月現況查詢」`ajax_t120sb02` | HTML | 一次請求約 425 檔；每週手動執行一次 |

## 第一次設定（Windows）

需要 **Python 3.12**（3.14 以上 pandas 還沒有安裝檔）。

```powershell
py -3.12 -m venv .venv
.venv\Scripts\activate
python -m pip install --upgrade pip
pip install --only-binary=pandas,numpy -r requirements.txt
```

如果 activate 被擋：`Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`。

## 每天怎麼跑

**務必用「當天」的日期**，因為上櫃股價只能拿到最新一天。

```powershell
python check_ready.py                  # 確認資料都出來了
python fetch.py 2026-10-21             # 約 1～2 分鐘
python build.py 2026-10-21
```

只想更新價格、不抓法人：`python fetch.py 2026-10-21 --no-inst`。

## 每週一次：更新轉換價

```powershell
python mops_conv_price.py --probe   # 只檢查，不寫檔
python mops_conv_price.py           # 寫入 conv_price_adjustments.csv
python build.py <最近交易日>        # 套用新轉換價
```

公開資訊觀測站的 robots.txt 不允許自動程式抓取，所以這支程式**只在自己電腦手動執行**，每次只送一個請求，不放進 GitHub Actions。

跑完後把這三個檔案推上 GitHub，自動排程才會套用、也才知道 MOPS 最後更新時間：

```powershell
git pull
git add data/conv_price_adjustments.csv data/mops_snapshot.csv data/mops_last_run.txt
git commit -m "更新 MOPS 轉換價"
git push
```

也可以手動在 `data/conv_price_adjustments.csv` 加一行：

```csv
cb_id,conv_price,effective_date
49793,175.7,2026-07-20
```

## 指標分析（App 頁面）

`metrics.py` 用每日結果表推算指標，App 的「指標分析」頁畫成互動圖表（Altair）。頁面上方可切換兩種看法：

**新手導覽（預設）**：照 ① → ② → ③ 往下看，每一步只看一張圖。
1. 先看全貌：股性／平衡／債性各幾檔，並自動產生一句白話解讀（可展開股債性地圖）
2. 挑一個問題：「哪些跟股票幾乎同步？」「哪些跌下去有保護？」「有沒有比股票還便宜的？」「可轉債有沒有跟上股票？」，
   每題一張圖＋看圖方法＋符合條件的名單
3. 深入一檔：從名單前往個股頁

**完整分析**：

| 分頁 | 內容 | 互動 |
| --- | --- | --- |
| 自訂散佈圖 | 任選兩個指標（縱軸自動排除橫軸已選的指標），右側 7 個推薦組合，各附「怎麼看這張圖」 | 框選列名單、⇄ 對調軸、對數刻度、排除極端值 |
| 股債性地圖 | 可轉債價 vs 轉換價值，虛線＝溢價率 0、橫線＝面額 100 | 框選列出名單、縮放平移、點圖例只看一類 |
| 分布 | 直方圖＋各類別箱型圖 | 點圖例篩選 |
| 排行 | 任一指標前 N 名 | 點長條前往個股頁 |
| 市場趨勢 | 溢價率中位數、折價檔數、股性／平衡／債性占比 | 滑鼠移到某天看數字 |
| 指標說明 | 每個指標的公式與解讀 | — |

推薦組合（`app.py` 的 `COMBOS`，可自行增減）：波動度 × 溢價率、溢價率 × 實證 Delta、價內程度 × 溢價率、
賣回收益率 × 溢價率、剩餘年限 × 溢價率、股票 vs 可轉債區間報酬、法人買超 × 溢價率。

指標：溢價率、轉換價值、價內程度、債股性（溢價率 ≤ 10% 股性、≥ 40% 債性）、賣回收益率、到期收益率、
剩餘年限、成交金額、餘額、股票年化波動度、區間報酬、實證 Delta（可轉債日報酬對股票日報酬的迴歸斜率）、法人 5 日買超。
歷史指標需要累積天數，實證 Delta 至少 8 組兩天都有成交的報酬才計算；距離不到 90 天的收益率不年化。

## 計算方式

- 轉換價值 = 100 ÷ 目前轉換價 × 股價
- 溢價率 = 可轉債收盤價 ÷ 轉換價值 − 1（負數＝折價）
- 目前轉換價：有調整紀錄就用最新一筆，沒有就用發行時轉換價
- 可轉債代號前 4 碼＝股票代號

## 結果表重要欄位（daily_<日期>.csv）

| 欄位 | 意思 |
| --- | --- |
| `cb_close`、`stock_close` | 可轉債、股票收盤價 |
| `conv_price_now` | 計算用的轉換價 |
| `premium` | 溢價率，`-0.02` 代表 −2% |
| `inst_net_5d` | 三大法人近 5 日買賣超（張） |
| `traded_today` | 當天有沒有成交（約一半沒有） |
| `conv_not_started` | 轉換期間還沒開始，不能套利 |
| `is_exchangeable` | 交換債（名稱有 E），換的是別家股票，溢價率已清空 |

私募債（代號不是數字）已自動排除。

## 健康檢查

`build.py` 最後會印出檢查結果，✓ 正常、⚠ 要回頭查資料來源：

- 可轉債總數 ≥ 300、有股價 ≥ 95%、有成交 ≥ 15%
- 缺轉換價的檔數、折價超過 5% 的檔數（多半是轉換價沒更新）
- 股價日期和可轉債行情日期不一致時，會跳出 ⚠ 警告

正常的一天（2026-10-21）：389 檔、99.5% 有股價、44% 有成交。

其他檢查（2026-10-30 加入）：

| 面向 | 檢查 |
| --- | --- |
| 正確性 | MOPS 與櫃買中心的發行時轉換價是否一致；成交少於 10 張標記 `low_liquidity`；重複代號 |
| 及時性 | MOPS 轉換價超過 10 天沒更新 |
| 一致性 | 檔數比前一天變動超過 ±5%；轉換價有變但沒有生效紀錄；可轉債價格單日變動超過 20% |
| 可追溯性 | 每天把用到的原始資料壓縮存成 `data/archive/<日期>.json.gz` |

每天的結果都記在 `data/quality_report.csv`，App 的「資料品質」頁會顯示。

## 資料核對（30～50 檔）

```powershell
python verify_sample.py make 2026-10-30    # 產生 data/verify/verify_2026-10-30.csv
# 用 Excel 填「外部_」欄位（券商 App 或櫃買中心網站查），存檔
python verify_sample.py check 2026-10-30   # 印出一致率與不一致清單
```

折價且有成交的可轉債一定會被抽到，其餘隨機；容許誤差：價格 0.05 元、溢價率 0.3 個百分點。

## 自動排程

`.github/workflows/daily.yml` 每個交易日排三個時段：台灣時間 **17:30**、**19:30**、**隔天 08:00**。
每次都執行 `python backfill.py --auto`：檢查最近 30 天，把**還沒有結果表的交易日**依日期補齊。

- **為什麼這樣設計**：GitHub 的排程實際上常常延遲 8 小時以上（2026-11 的紀錄多在台灣半夜 1～3 點才跑），
  偶爾也會整次失敗。舊版只抓「今天」，失敗的那天就永遠缺著；新版下一次排程會自動補，不用手動處理。
- 日期一律用**台灣時間**（`config.tw_today()`），排程延遲到台灣半夜也不會抓錯日子。
- 台灣時間 17:00 以前不抓當天（收盤資料還沒出齊）；已判定休市的日子不會重抓。
- 一次最多補 8 天，剩下的下一次接著補。沒有缺資料時，整次只要十幾秒。
- 每個請求最多等 30 秒，失敗會自動重試 4 次。
- 每次抓取的結果（成功、休市、失敗與原因）記在 `data/fetch_log.csv`（台灣時間），App 的「資料品質」頁也看得到。
- 2026-10～11 有 6 天排程失敗，原因都是上櫃股價下載到一半被切斷，已改用新的資料來源並加上重試。

### 補抓缺少的日子

```powershell
python backfill.py 2026-10-23 2026-11-05 --dry   # 先看會補哪幾天
python backfill.py 2026-10-23 2026-11-05         # 真的補抓
python backfill.py --auto --dry                  # 看自動模式會補哪幾天
```

通常不需要手動補，排程會自己補。要立刻補的話，到 GitHub 的 Actions 頁面按 **Run workflow**：
日期留空 = 自動補齊；填日期 = 只補那一天。

1. 推上 GitHub（`.gitignore` 會排除 `.venv`、`data/raw`）。不需要任何金鑰。
2. 到 Actions 分頁按 `Run workflow` 手動測一次，確認 GitHub 的國外伺服器連得到證交所和櫃買中心。
3. 每週手動跑完 `mops_conv_price.py` 後，把 `data/conv_price_adjustments.csv` 也推上 GitHub，自動排程才會套用。

cron 用 UTC 時間（台灣時間減 8 小時）；要改時間就改 `daily.yml` 裡的 `cron`。

## 已知限制

- 有成交的可轉債約只有一半，推播時要加成交量條件。
- 報價是收盤後資料，不是即時行情。
- 實際套利還要扣手續費、交易稅、放空股票的成本與限制。本專案結果僅供研究，不構成投資建議。