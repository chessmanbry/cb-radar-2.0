"""CB Radar public daily study. Standalone CLI or optional PandaAI QuantFlow node."""
from datetime import date
import json
from math import isfinite
import re
import sys

LIMIT = 512 * 1024


def require(condition):
    if not condition:
        raise ValueError("研究 JSON 格式或數值超出允許範圍")


def valid_day(day):
    return type(day) is str and date.fromisoformat(day).isoformat() == day


def calculate(payload):
    """Only accept the versioned study schema. No file paths, URLs or user code."""
    require(type(payload) is str and len(payload) <= LIMIT)
    data = json.loads(payload)
    require(type(data) is dict and set(data) == {"version", "symbol", "calendar", "bars", "plan", "events"})
    require(type(data["version"]) is int and data["version"] == 1)
    require(isinstance(data["symbol"], str) and re.fullmatch(r"[0-9]{4}", data["symbol"]))
    plan, days, bars, events = (data[k] for k in ("plan", "calendar", "bars", "events"))
    require(type(plan) is dict and set(plan) == {"signal", "lookback", "volume", "hold", "cost"})
    signal, n, factor, hold, cost = (plan[k] for k in ("signal", "lookback", "volume", "hold", "cost"))
    require(signal in ("breakout", "rebound", "cb", "buyback", "dual"))
    require(type(n) is int and n in (5, 10, 20) and type(hold) is int and hold in (1, 5, 10, 20))
    require(type(factor) in (int, float) and factor in (0, 1, 1.5, 2))
    require(type(cost) in (int, float) and 0 <= cost <= 5)
    require(type(days) is list and 0 < len(days) <= 4000 and all(map(valid_day, days)))
    require(sorted(set(days)) == days and type(bars) is list and 0 < len(bars) <= len(days))
    prices = {}
    for row in bars:
        require(type(row) is list and len(row) == 6)
        d, o, h, low, close, vol = row
        require(valid_day(d) and d not in prices)
        require(all(type(x) in (float, int) and 0 < x <= 10**15 for x in row[1:]))
        require(low <= min(o, close) and h >= max(o, close))
        prices[d] = row
    require(prices.keys() <= set(days))
    require(type(events) is list and len(events) <= 4000)
    flags = {}
    for e in events:
        require(type(e) is list and len(e) == 2 and valid_day(e[0]) and e[1] in ("cb", "buyback"))
        flags.setdefault(e[0], set()).add(e[1])

    equity = peak = 1.0
    worst = 0.0
    available = skipped = 0
    trades = []
    for i, day in enumerate(days):
        if i < available or day not in prices:
            continue
        bar = prices[day]
        technical = signal in ("breakout", "rebound")
        if not technical:
            kinds = flags.get(day, set())
            if not (len(kinds) == 2 if signal == "dual" else signal in kinds):
                continue
        if technical or factor:
            if i < n:
                continue
            prior = [prices[d] for d in days[i-n:i] if d in prices]
            if len(prior) != n or bar[5]*n < factor*sum(b[5] for b in prior):
                continue
            if signal == "breakout" and bar[4] <= max(b[2] for b in prior):
                continue
            if signal == "rebound" and bar[4] >= min(b[3] for b in prior):
                continue
        window = days[i+1:i+hold+1]
        if len(window) < hold or any(d not in prices for d in window):
            skipped += 1
            continue
        entry, exit_price = prices[window[0]][1], prices[window[-1]][4]
        net = exit_price/entry - 1 - cost/100
        equity *= 1 + net
        require(isfinite(equity))
        peak = max(peak, equity)
        worst = min(worst, equity/peak-1)
        trades.append(dict(signal=day, start=window[0], end=window[-1], entry=entry,
                           exit=exit_price, net=net, equity=equity))
        available = i + hold
    return dict(trades=trades, skipped=skipped, net=equity-1, drawdown=worst)


if __name__ == "__main__":
    print(json.dumps(calculate(sys.stdin.read(LIMIT+1)), allow_nan=False))
else:
    from panda_plugins.base import BaseWorkNode, work_node
    from pydantic import BaseModel, Field

    class RadarInput(BaseModel):
        study_json: str = Field(description="CB Radar 單檔研究 JSON 文字", max_length=LIMIT)

    class RadarOutput(BaseModel):
        trade_count: int
        skipped: int
        net_return: float
        max_drawdown: float
        trades_json: str

    @work_node(name="台股日 K 事件與突破回測", group="CB Radar")
    class CBRadarDaily(BaseWorkNode):
        @classmethod
        def input_model(cls):
            return RadarInput

        @classmethod
        def output_model(cls):
            return RadarOutput

        def run(self, input: RadarInput) -> RadarOutput:
            result = calculate(input.study_json)
            return RadarOutput(trade_count=len(result["trades"]), skipped=result["skipped"],
                               net_return=result["net"], max_drawdown=result["drawdown"],
                               trades_json=json.dumps(result["trades"], allow_nan=False))
