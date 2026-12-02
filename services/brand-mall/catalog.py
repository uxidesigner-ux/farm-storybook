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
        "수확일과 원물 관찰",
    ],
}


COMPONENTS = {"T": "tomato", "R": "rocket", "B": "butterhead"}
BATCHES = {
    "tomato": "TOM-01",
    "rocket": "ROC-01",
    "butterhead": "BTR-01",
    "tablebox": "SET-01",
}


def product(
    code,
    name,
    eng,
    weight,
    grams,
    price,
    use,
    criterion,
    serve,
    parts,
    cost,
    portion,
    prep,
    storage,
):
    return dict(
        id=code,
        name=name,
        eng=eng,
        photo=code,
        weight=weight,
        grams=grams,
        price=price,
        use=use,
        criterion=criterion,
        serve=serve,
        parts=parts,
        cost=cost,
        portion=portion,
        prepTime=prep,
        storage=storage,
        tolerance="표시 중량 ±3% (예시)",
        limit=4,
        paused=False,
        map="EX-" + code.upper(),
        origin="",
        producer="",
        verified=False,
    )


LEAF_STORAGE = "받은 뒤 포장을 열어 상태를 확인하세요. 잎에 남은 물기를 가볍게 제거하고 밀폐 용기에 담아 냉장 보관하세요."
PRODUCTS = [
    product(
        "tomato",
        "대추방울토마토",
        "CHERRY TOMATO",
        "1.5 kg",
        1500,
        12900,
        "간식과 샐러드",
        "표면의 갈라짐과 눌림을 확인합니다.",
        "흐르는 물에 씻어 반으로 잘라 샐러드에 곁들이세요.",
        {"T": 1},
        4100,
        "150 g씩 약 10회",
        "씻고 반으로 자르기",
        "받은 날 무른 열매를 골라내고, 물기가 없는 상태로 냉장 보관하세요.",
    ),
    product(
        "rocket",
        "루꼴라",
        "ARUGULA",
        "50 g",
        50,
        4990,
        "피자와 샌드위치",
        "잎이 무르거나 짓눌리지 않았는지 살핍니다.",
        "먹기 직전에 씻어 물기를 빼고 피자나 샌드위치에 올리세요.",
        {"R": 1},
        1200,
        "25 g씩 약 2회",
        "씻고 물기 빼기",
        LEAF_STORAGE,
    ),
    product(
        "butterhead",
        "버터헤드레터스",
        "BUTTERHEAD LETTUCE",
        "100 g",
        100,
        3990,
        "부드러운 샐러드",
        "겹친 잎이 무르거나 가장자리가 마르지 않았는지 봅니다.",
        "잎을 한 장씩 떼어 씻은 뒤 넓은 잎으로 샌드위치 속을 감싸 보세요.",
        {"B": 1},
        900,
        "50 g씩 약 2회",
        "한 장씩 떼어 씻기",
        LEAF_STORAGE,
    ),
    product(
        "tablebox",
        "토마토와 루꼴라 상자",
        "TOMATO & ARUGULA",
        "1.55 kg",
        1550,
        17890,
        "두 가지 원물",
        "열매의 눌림과 잎의 상태를 각각 살핍니다.",
        "씻은 토마토를 자르고 루꼴라를 올리면 두 가지 식감의 샐러드가 됩니다.",
        {"T": 1, "R": 1},
        5300,
        "토마토 1팩 + 루꼴라 1팩",
        "두 품목 따로 손질하기",
        "상자를 열어 두 품목을 분리하고 각각 물기 없이 냉장 보관하세요.",
    ),
]


def cap_defaults():
    return {
        k: dict(
            cap=n,
            confirmed=n,
            brand=n * 6 // 10,
            smart=n // 10,
            safety=n // 10,
            usedBrand=0,
            usedSmart=0,
        )
        for k, n in [("T", 80), ("R", 60), ("B", 50)]
    }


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
            (monday + timedelta(weeks=i)).isoformat(): cap_defaults() for i in range(4)
        },
        batch="TOM-01",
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
