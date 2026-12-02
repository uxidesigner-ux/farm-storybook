"""Editable example master data. No farm, certificate or harvest claim is verified."""

from datetime import date, timedelta

THEMES = {
    "gounbat": [
        "고운밭",
        "GOUNBAT",
        "#203B31",
        "#F3F0E7",
        "고르게 골라 전하는 정성",
        "선별 비율과 중량 편차",
    ],
    "onari": [
        "오나리",
        "ONARI",
        "#40383D",
        "#F5F1EA",
        "매일 쓰기 좋은 한 끼 재료",
        "소진 기간과 한 끼 분량",
    ],
    "hecale": [
        "헤칼레",
        "HECALE",
        "#542E34",
        "#F4EFE5",
        "좋은 재료가 대접이 되는 경험",
        "개봉과 손님상 차림",
    ],
    "ersa": [
        "에르사",
        "ERSA",
        "#202D42",
        "#F4F7FA",
        "자세히 볼수록 선명한 식재료",
        "수확일과 과육 관찰",
    ],
}


def product(code, name, eng, photo, weight, price, use, criterion, serve, parts, cost):
    return dict(
        id=code,
        name=name,
        eng=eng,
        photo=photo,
        weight=weight,
        price=price,
        use=use,
        criterion=criterion,
        serve=serve,
        parts=parts,
        cost=cost,
        portion={
            "mandarin": "2인 · 하루 300 g이면 약 5일",
            "orange": "2인 · 하루 300 g이면 약 4일",
            "lemon": "2인 · 하루 60 g이면 약 10일",
            "duo": "2인 · 하루 300 g이면 약 9일",
        }[code],
        prepTime={
            "mandarin": "껍질 벗기기 약 1분",
            "orange": "썰기 약 2분",
            "lemon": "즙 내기 약 2분",
            "duo": "손질 약 2분",
        }[code],
        tolerance="표시 중량 ±3% (예시)",
        storage="받은 날 상자를 열고 물기와 눌린 곳을 살펴보세요. 마른 과일을 서로 겹치지 않게 서늘한 곳에 두세요.",
        limit=4,
        paused=False,
        map="EX-" + code.upper(),
        origin="",
        producer="",
        verified=False,
    )


PRODUCTS = [
    product(
        "mandarin",
        "겨울 온주밀감",
        "SATSUMA MANDARIN",
        "plated",
        "1.5 kg",
        18900,
        "손으로 까서 먹는 간식",
        "손으로 쉽게 벗겨지는 얇은 껍질",
        "먹기 직전에 씻어 한 알씩 까 드세요.",
        {"M": 1},
        7600,
    ),
    product(
        "orange",
        "테이블 오렌지",
        "TABLE ORANGE",
        "orange",
        "1.2 kg",
        16900,
        "아침 식탁에 한 조각",
        "칼을 댔을 때 모양이 유지되는 과육",
        "가로로 반을 가르고 먹기 좋은 크기로 나눠 보세요.",
        {"O": 1},
        6600,
    ),
    product(
        "lemon",
        "키친 레몬",
        "KITCHEN LEMON",
        "lemon",
        "600 g",
        12900,
        "요리의 끝에 더하는 산미",
        "과즙을 짜기 편한 탄력",
        "반으로 잘라 드레싱에 몇 방울 더해 보세요.",
        {"L": 1},
        4900,
    ),
    product(
        "duo",
        "두 가지 감귤 상자",
        "CITRUS DUO",
        "duo",
        "2.7 kg",
        35800,
        "둘이 나누는 한 상자",
        "손으로 까는 과일과 잘라 먹는 과일의 조합",
        "밀감부터 꺼내고 오렌지는 식탁에 올리기 직전에 자르세요.",
        {"M": 1, "O": 1},
        14200,
    ),
]


def initial():
    today = date.today()
    monday = today - timedelta(days=today.weekday())
    return dict(
        theme="gounbat",
        shipping=3500,
        free=40000,
        cutoff="14:00",
        holidays=[],
        blocked=["63"],
        notice="창립 수확 예약을 준비하고 있습니다.",
        week=monday.isoformat(),
        weeks={
            (monday + timedelta(weeks=i)).isoformat(): {
                k: dict(
                    cap=n,
                    confirmed=n,
                    brand=n * 6 // 10,
                    smart=n // 10,
                    safety=n // 10,
                    usedBrand=0,
                    usedSmart=0,
                )
                for k, n in [("M", 80), ("O", 60), ("L", 50)]
            }
            for i in range(4)
        },
        batch="CIT-01",
        packCost=1000,
        labor=1200,
        freight=3200,
        feeBps=290,
        refundLimit=100000,
        shipDays=2,
        retention=30,
        replyHours="평일 09–18시",
        noteStats={
            "checked": 100,
            "selected": 86,
            "excluded": "눌림·갈라짐·무름",
            "sample": True,
        },
    )
