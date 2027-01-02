# 重跑 CB Radar 的單檔研究

在網站「策略與模型」選股票與條件，展開「匯出至 Python 或 QuantFlow 節點」，下載研究 JSON。它只包含公開日 K、股票代碼、交易日、決議日期與種類、策略參數。這是自訂節點的輸入資料，不能直接匯入為整張 QuantFlow 工作流。

## 本機複核

使用 Python 3.12 以上，在專案根目錄將 JSON 送到標準輸入。獨立執行只使用 Python 標準庫。

```sh
python3 quantflow/cb_radar.py < study.json
```

`net` 是每次出場扣除成本並再投入後的累計報酬，`drawdown` 是按已完成交易淨值計算的最大回撤。兩者使用小數，0.05 表示 5%。`skipped` 計算持有期不完整的訊號，`trades` 列出成交假設。研究只配對交易日公告，訊號次一交易日開盤進場。未涵蓋盤中最大虧損、停牌、漲跌停排隊與除權息。

## 在已有的 QuantFlow 環境載入

1. 依 [PandaAI QuantFlow 自訂節點介面](https://github.com/PandaAI-Tech/panda_quantflow#编写自定义插件) 將 [cb_radar.py](cb_radar.py) 放入該專案的 `src/panda_plugins/custom/`，依當地安裝方式重新載入節點。
2. 找到「CB Radar → 台股日 K 事件與突破回測」。將下載的 JSON 文字提供給字串輸入 `study_json`，上限 512 KiB。請勿填檔案路徑、帳號或金鑰。
3. 執行後可接出 `trade_count`、`skipped`、`net_return`、`max_drawdown` 與 `trades_json`。在本機修改程式後可以再次用同一份輸入交叉比對。

本節點不會連線、執行輸入中的程式碼、讀取交易帳號或下單。網站沒有載入 QuantFlow 伺服器、資料庫或其程式碼。上游 README 標示 GPLv3，儲存庫 [LICENSE](https://github.com/PandaAI-Tech/panda_quantflow/blob/main/LICENSE) 則為 AGPLv3，若要打包或營運整套服務應先核對版本與授權。

資料來源為[證交所](https://data.gov.tw/dataset/11549)、[櫃買中心](https://data.gov.tw/dataset/11371)及[公開資訊觀測站](https://mops.twse.com.tw/)。公開日 K 依[政府資料開放授權條款第 1 版](https://data.gov.tw/license)使用。訊號僅為歷史模擬。
