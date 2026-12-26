"""Research estimate: next session low relative to that session's open."""
from math import log


def feature_rows(bars, calendar):
    # Contiguous market dates only. Every feature is observable at the anchor close.
    indexed = {day: (o, h, low, c, v) for day, o, h, low, c, v in bars}
    window = []
    for i, day in enumerate(calendar):
        if day not in indexed:
            window.clear()
            continue
        o, h, low, close, vol = indexed[day]
        window.append(indexed[day])
        if len(window) < 11:
            continue
        prior = window[-2][3]
        features = [
            close / prior - 1, close / window[-6][3] - 1, o / prior - 1,
            (h - low) / o, low / o - 1, (close-low) / (h-low) if h > low else .5,
            sum((x[1]-x[2])/x[0] for x in window[-10:]) / 10,
            log(vol / (sum(x[4] for x in window[-10:]) / 10)), log(close * vol),
        ]
        target = calendar[i+1] if i+1 < len(calendar) else None
        if target is None:
            yield day, features, None, None
        elif target in indexed:
            tomorrow = indexed[target]
            yield day, features, target, int(tomorrow[2] <= tomorrow[0] * .98)


def fit_risk(stocks, calendar):
    from sklearn.linear_model import LogisticRegression
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import StandardScaler
    from sklearn.metrics import brier_score_loss, roc_auc_score
    if len(calendar) < 92:
        return None
    cutoff = calendar[-21]
    train, test, live = [], [], []
    for code, stock in stocks.items():
        for day, x, target, y in feature_rows(stock["bars"], calendar):
            if target is None:
                live.append((code, x))
            elif target < cutoff:
                train.append((x, y))
            elif day >= cutoff:
                test.append((x, y))
    if not live or any(len({y for _, y in pool}) < 2 for pool in (train, test)):
        return None
    x, y = zip(*train)
    model = make_pipeline(StandardScaler(), LogisticRegression(max_iter=300))
    model.fit(x, y)
    xx, yy = zip(*test)
    pred = model.predict_proba(xx)[:, 1]
    baseline = sum(y)/len(y)
    for (code, _), score in zip(live, model.predict_proba([x for _, x in live])[:, 1]):
        stocks[code]["risk"] = round(float(score), 5)
    return {"asOf": calendar[-1], "from": calendar[-20], "n": len(test), "training": len(train),
            "brier": round(float(brier_score_loss(yy, pred)), 5),
            "base": round(float(brier_score_loss(yy, [baseline]*len(yy))), 5),
            "auc": round(float(roc_auc_score(yy, pred)), 4), "rate": sum(yy)/len(yy)}
