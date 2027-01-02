"""Read dated stock closes and CB quotes from the project's daily snapshots."""
import pandas as pd
from ta.momentum import RSIIndicator
from ta.trend import EMAIndicator, MACD, SMAIndicator
from ta.volatility import BollingerBands


def verified_quotes(history):
    frame = history.copy()
    for col in ("stock_date", "cb_price_date"):
        if col not in frame:
            frame[col] = pd.NA
    for col in ("stock_close", "cb_close", "volume", "premium"):
        frame[col] = pd.to_numeric(frame[col], errors="coerce")
    stock_ok = frame["stock_date"].eq(frame["date"]) & frame["stock_close"].gt(0)
    bond_ok = frame["cb_price_date"].eq(frame["date"]) & frame["cb_close"].gt(0)
    frame["stock_close"] = frame["stock_close"].where(stock_ok)
    frame.loc[~bond_ok.fillna(False), ["cb_close", "volume"]] = float("nan")
    frame["premium"] = frame["premium"].where(stock_ok & bond_ok)
    return frame


def stock_closes(quotes):
    # All bonds of an issuer share one stock observation per snapshot.
    groups = quotes.groupby(["stock_id", "date"])["stock_close"]
    return groups.first().where(groups.nunique() == 1).rename("close")


def indicators(close):
    close = close.dropna().sort_index()
    bands = BollingerBands(close, window=20)
    return pd.DataFrame({
        "收盤價": close, "SMA 5": SMAIndicator(close, 5).sma_indicator(),
        "EMA 12": EMAIndicator(close, 12).ema_indicator(),
        "布林上軌": bands.bollinger_hband(), "布林下軌": bands.bollinger_lband(),
        "RSI 14": RSIIndicator(close, 14).rsi(),
        "MACD (12, 26)": MACD(close).macd(),
    })
