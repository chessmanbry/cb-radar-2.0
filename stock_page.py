import plotly.graph_objects as go
from plotly.subplots import make_subplots
import streamlit as st

from stock_analysis import indicators, stock_closes, verified_quotes


def render(history, day):
    st.header("股票分析")
    history = history.loc[history["date"] <= day]
    current = history.loc[history["date"] == day].dropna(subset=["stock_id"])
    options = sorted(current["stock_id"].unique())
    if not options:
        st.info("所選日期沒有可查詢的股票。")
        return
    names = current.groupby("stock_id")["cb_name"].agg("、".join)
    stock = st.selectbox("搜尋股票代碼或相關債券名稱", options,
                         format_func=lambda code: f"{code} · {names[code]}")
    quotes = verified_quotes(history.loc[history["stock_id"] == stock])
    latest = quotes.loc[quotes["date"] == day]
    labels = latest.set_index("cb_id")["cb_name"]
    bond = st.selectbox("比較可轉債", latest["cb_id"],
                        format_func=lambda code: f"{code} · {labels[code]}")
    prices = indicators(stock_closes(quotes).droplevel("stock_id"))
    dates = sorted(quotes["date"].unique())
    st.caption(f"來源為每日行情快照，截至 {day}。共 {len(dates)} 個日期，其中 "
               f"{len(prices)} 筆股票收盤價可核對報價日期。指標按有效觀測筆數計算。")
    bonds = quotes.loc[quotes["cb_id"] == bond].set_index("date").reindex(dates)
    fig = make_subplots(rows=2, cols=1, shared_xaxes=True,
                        subplot_titles=["普通股價格（元）", "可轉債收盤價（每百元面額）"])
    plotted = prices.reindex(dates)
    for col in plotted.columns[:5]:
        fig.add_trace(go.Scatter(x=dates, y=plotted[col], name=col,
                                 mode="lines+markers", marker_size=3), row=1, col=1)
    fig.add_trace(go.Scatter(x=dates, y=bonds["cb_close"], name=bond,
                             mode="lines+markers"), row=2, col=1)
    fig.update_layout(height=510, hovermode="x unified")
    st.plotly_chart(fig, width="stretch")
    st.caption("空白表示行情日期無法核對、缺少報價，或指標尚未累積足夠觀測。")
    table = plotted.join(bonds[["cb_close", "volume", "premium"]])
    table["premium"] *= 100
    st.dataframe(table.rename(columns={"cb_close": "CB 收盤價", "volume": "CB 成交量（張）",
                                       "premium": "轉換溢價率（%）"}).sort_index(ascending=False))

    with st.expander("全體樣本的模型比較"):
        st.write("用相同的股票與日期，比較只看現股（A）和加入 CB 行情（B）"
                 "預測下一個快照收盤報酬的平均絕對誤差。")
        if st.button("執行樣本外比較"):
            from research_models import research_frame, split, evaluate, MIN_TRAIN_DATES, TEST_DATES
            frame, source = research_frame(day, history)
            st.caption(source)
            folds = split(frame)
            st.caption(f"截至 {day}，有 {len(frame)} 筆共同樣本，涵蓋 "
                       f"{frame['date'].nunique()} 個有效特徵日期。")
            if folds is None:
                st.info(f"可用歷史不足。需要 {MIN_TRAIN_DATES} 個訓練日期及 {TEST_DATES} 個測試日期。")
            else:
                train, test = folds
                st.caption(f"訓練 {train.date.min()} 至 {train.date.max()}，"
                           f"測試 {test.date.min()} 至 {test.date.max()}。")
                try:
                    results = evaluate(train, test)
                except (ImportError, OSError) as exc:
                    st.error(f"研究環境尚未就緒。請依 README 安裝 requirements-research.txt。{exc}")
                else:
                    st.dataframe(results, hide_index=True)
                    if results.attrs["missing"]:
                        st.warning("未載入的模型：" + "、".join(results.attrs["missing"]))

    with st.expander("Kronos-mini 個股歷史驗證"):
        st.write("每次只輸入先前 60 筆日 K，逐日驗證最後 20 筆。模型與權重由研究端載入。")
        if st.button("驗證所選股票"):
            from kronos_check import check
            try:
                rows = check(stock, day)
            except (ImportError, ValueError, RuntimeError, OSError) as exc:
                st.info(f"請確認日 K 和 Kronos 研究環境。{exc}")
            else:
                actual = rows["實際報酬 (%)"]
                error = (actual - rows["Kronos-mini (%)"]).abs().mean()
                st.write(f"平均絕對誤差（百分點）　Kronos-mini {error:.4f}　"
                         f"零報酬基準 {actual.abs().mean():.4f}")
                st.dataframe(rows, hide_index=True)
