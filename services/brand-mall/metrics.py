from datetime import datetime, timedelta
from statistics import median
from catalog import COMPONENTS
from commerce import KST


def business_hours(a, b, holidays):
    a = datetime.fromisoformat(a)
    b = datetime.fromisoformat(b)
    d = a.replace(hour=0, minute=0, second=0, microsecond=0)
    total = 0
    while d <= b:
        if d.weekday() < 5 and d.date().isoformat() not in holidays:
            total += max(
                0,
                (
                    min(b, d.replace(hour=18)) - max(a, d.replace(hour=9))
                ).total_seconds(),
            )
        d += timedelta(days=1)
    return total / 3600


def metrics(store, c):
    cfg = store.cfg(c)
    today = datetime.now(KST)
    start = (today - timedelta(days=27)).date().isoformat()
    allorders = store.all(c, "order")
    orders = [o for o in allorders if o["created"][:10] >= start]
    due = [
        o
        for o in allorders
        if start <= o["ship"] <= today.date().isoformat()
        and not (o["status"] == "환불완료" and not o["shipped"])
    ]
    arrived = [o for o in allorders if o["delivered"] and o["delivered"][:10] >= start]
    ev = [e for e in store.all(c, "event") if e["time"][:10] >= start]
    views = {e.get("visit", e["sid"]) for e in ev if e["event"] == "view_item"}
    purchases = {e.get("visit", e["sid"]) for e in ev if e["event"] == "purchase"}
    claims = [
        a
        for o in allorders
        for a in o["claims"]
        if a["resolved"] and a["resolved"][:10] >= start
    ]
    inquiries = [
        a
        for a in store.all(c, "inquiry")
        if a["resolved"] and a["resolved"][:10] >= start
    ]
    ages = [
        business_hours(a["time"], a["resolved"], cfg["holidays"]) for a in inquiries
    ] + [business_hours(a["opened"], a["resolved"], cfg["holidays"]) for a in claims]
    cap = {k: v for k, v in cfg["weeks"][cfg["week"]].items() if k in COMPONENTS}
    customers = {}
    for o in sorted(allorders, key=lambda x: x["created"]):
        if o["status"] != "환불완료":
            customers.setdefault(o["customer"], []).append(o)
    mature = []
    healthy = set()
    for key, items in customers.items():
        first = items[0]
        origin = datetime.fromisoformat(first["created"])
        later = items[1:]
        if (
            start
            <= (origin + timedelta(days=30)).date().isoformat()
            <= today.date().isoformat()
        ):
            mature.append(
                any(
                    datetime.fromisoformat(x["created"]) <= origin + timedelta(days=30)
                    for x in later
                )
            )
        if any(
            x["created"][:10] >= today.strftime("%Y-%m-01")
            and datetime.fromisoformat(x["created"]) <= origin + timedelta(days=60)
            and all(
                y["delivered"]
                and not y["discount"]
                and not y["benefit"]
                and not y["incident"]
                for y in (first, x)
            )
            and store.profit(first) + store.profit(x) > 0
            for x in later
        ):
            healthy.add(key)

    def row(name, n, d, unit, target, period="최근 28일"):
        val = None if not d else round((n / d * 100 if unit == "%" else n / d), 1)
        return dict(
            name=name,
            value=val,
            unit=unit,
            den=d,
            numerator=n,
            target=target,
            period=period,
        )

    return [
        row(
            "정시 출고율",
            sum(bool(o["shipped"]) and o["shipped"][:10] <= o["ship"] for o in due),
            len(due),
            "%",
            "97% 이상",
        ),
        row(
            "품질 불만률",
            sum(any(a["reason"] == "품질 불량" for a in o["claims"]) for o in arrived),
            len(arrived),
            "%",
            "5% 이하",
        ),
        row(
            "주문당 기여이익",
            sum(store.profit(o) for o in orders),
            len(orders),
            "원",
            "0원 초과",
        ),
        row(
            "정상가 주문 비중",
            sum(not o["discount"] and not o["benefit"] for o in orders),
            len(orders),
            "%",
            "50% 이상",
        ),
        row(
            "판매 상한 소진율",
            sum(v["usedBrand"] + v["usedSmart"] for v in cap.values()),
            sum(v["cap"] for v in cap.values()),
            "%",
            "50–80%",
            cfg["week"] + " 주간",
        ),
        dict(
            name="CS 해결시간 중앙값",
            value=round(median(ages), 1) if ages else None,
            unit="영업시간",
            den=len(ages),
            target="8시간 이내",
            period="최근 28일",
        ),
        row(
            "상세 → 결제 전환율", len(views & purchases), len(views), "%", "기준선 측정"
        ),
        row("30일 재구매율", sum(mature), len(mature), "%", "기준선 측정"),
        dict(
            name="건강한 재구매 고객",
            value=len(healthy),
            unit="명",
            den=len(customers),
            target="월별 관찰",
            period=today.strftime("%Y년 %m월"),
        ),
    ]
