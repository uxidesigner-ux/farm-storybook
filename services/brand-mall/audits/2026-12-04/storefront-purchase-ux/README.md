# 네 브랜드 구매 개선 및 주문 검수

2026년 12월 4일, 격리된 SQLite 매장에서 네 브랜드의 상품을 모바일 터치와 데스크톱 클릭으로 각각 2개씩 주문했다. 가상 PG 승인을 받은 **8개 주문** 모두 주문 완료 화면, 주문 조회 API, 운영 주문 목록에 생성됐다. 아래 금액은 배송비를 포함한다.

[브랜드·화면 크기별 비교 뷰어](index.html) · [가상 결제 주문 기록](orders.json) · [화면 크기별 상품 검수](layouts.json)

![네 브랜드의 모바일 상세 변경 전후](mobile-comparison.webp)

| 브랜드 | 선택 상품 | 수량 | 결제액 | 모바일 주문 | 데스크톱 주문 |
|---|---|---:|---:|---|---|
| 고운밭 | 버터헤드레터스 100 g | 2팩 | 11,480원 | GB-960D7D27FA | GB-CB0AAFE396 |
| 오나리 | 대추방울토마토 1.5 kg | 2팩 | 29,300원 | GB-192404F029 | GB-F3F75FFD1C |
| 헤칼레 | 토마토와 루꼴라 상자 1.55 kg | 2상자 | 39,280원 | GB-EBAFBA53EF | GB-D3C55AF8CA |
| 에르사 | 루꼴라 50 g | 2팩 | 13,480원 | GB-72382517F6 | GB-7EA5E207EE |

## 브랜드별 전후 화면

| 브랜드 | 변경 내용 | 모바일 | 데스크톱 |
|---|---|---|---|
| 고운밭 | 버터헤드의 겉잎·속잎과 해당 배치의 선별 기준을 같은 사진 탭에서 확인할 수 있다. | [전](screens/before-gounbat-390-detail.webp) · [후](screens/after-gounbat-390-detail.webp) | [전](screens/before-gounbat-1440-detail.webp) · [후](screens/after-gounbat-1440-detail.webp) |
| 고운밭 | 원물 사진 보기 | [전](screens/before-gounbat-390-leaf.webp) · [후](screens/after-gounbat-390-leaf.webp) | [전](screens/before-gounbat-1440-leaf.webp) · [후](screens/after-gounbat-1440-leaf.webp) |
| 오나리 | 한 팩 전체 1.5 kg과 간식으로 150 g씩 약 10회 나누는 예를 구분했다. | [전](screens/before-onari-390-detail.webp) · [후](screens/after-onari-390-detail.webp) | [전](screens/before-onari-1440-detail.webp) · [후](screens/after-onari-1440-detail.webp) |
| 헤칼레 | 상자 총중량 아래에 대추방울토마토 1.5 kg과 루꼴라 50 g을 표시한다. 식탁 사진에는 별도 준비 재료를 안내한다. | [전](screens/before-hecale-390-detail.webp) · [후](screens/after-hecale-390-detail.webp) | [전](screens/before-hecale-1440-detail.webp) · [후](screens/after-hecale-1440-detail.webp) |
| 에르사 | 흰 포장을 유지하며 잎채소 카드에 실제 품종의 원물 확대 컷을 더했다. 구매 버튼은 짙은 무채색이다. | [전](screens/before-ersa-390-detail.webp) · [후](screens/after-ersa-390-detail.webp) | [전](screens/before-ersa-1440-detail.webp) · [후](screens/after-ersa-1440-detail.webp) |
| 에르사 | 목록 확대 컷 | [전](screens/before-ersa-390-shelf.webp) · [후](screens/after-ersa-390-shelf.webp) | [전](screens/before-ersa-1440-shelf.webp) · [후](screens/after-ersa-1440-shelf.webp) |

## 장바구니와 주문서 전후 화면

동일한 두 상품을 담고 같은 우편번호를 입력했다. 왼쪽 링크가 수정 전, 오른쪽 링크가 수정 후 화면이다.

| 브랜드 | 모바일 재고 제한 | 데스크톱 재고 제한 | 모바일 우편번호 | 데스크톱 우편번호 |
|---|---|---|---|---|
| 고운밭 | [전](screens/before-gounbat-390-stock.webp) · [후](screens/after-gounbat-390-stock.webp) | [전](screens/before-gounbat-1440-stock.webp) · [후](screens/after-gounbat-1440-stock.webp) | [전](screens/before-gounbat-390-zip.webp) · [후](screens/after-gounbat-390-zip.webp) | [전](screens/before-gounbat-1440-zip.webp) · [후](screens/after-gounbat-1440-zip.webp) |
| 오나리 | [전](screens/before-onari-390-stock.webp) · [후](screens/after-onari-390-stock.webp) | [전](screens/before-onari-1440-stock.webp) · [후](screens/after-onari-1440-stock.webp) | [전](screens/before-onari-390-zip.webp) · [후](screens/after-onari-390-zip.webp) | [전](screens/before-onari-1440-zip.webp) · [후](screens/after-onari-1440-zip.webp) |
| 헤칼레 | [전](screens/before-hecale-390-stock.webp) · [후](screens/after-hecale-390-stock.webp) | [전](screens/before-hecale-1440-stock.webp) · [후](screens/after-hecale-1440-stock.webp) | [전](screens/before-hecale-390-zip.webp) · [후](screens/after-hecale-390-zip.webp) | [전](screens/before-hecale-1440-zip.webp) · [후](screens/after-hecale-1440-zip.webp) |
| 에르사 | [전](screens/before-ersa-390-stock.webp) · [후](screens/after-ersa-390-stock.webp) | [전](screens/before-ersa-1440-stock.webp) · [후](screens/after-ersa-1440-stock.webp) | [전](screens/before-ersa-390-zip.webp) · [후](screens/after-ersa-390-zip.webp) | [전](screens/before-ersa-1440-zip.webp) · [후](screens/after-ersa-1440-zip.webp) |

## 검수 결과

- **공유 재고.** 각 브랜드에서 토마토 가용 재고를 2팩으로 설정하고 단품 1팩과 혼합 상자 1개를 담았다. 상품 카드와 장바구니에서 추가가 차단되고 원물명이 표시됐다. 상자를 삭제하면 단품 증가가 다시 가능했다. 이미 2팩을 담은 뒤 가용 재고를 1팩으로 줄여도 수량을 줄여 주문서를 다시 열 수 있었다.
- **상세 첫 화면.** 4개 브랜드 × 12개 상품 × 3개 화면 크기에서 상품명·중량·가격이 첫 화면에 표시되고 가로 넘침이 없었다. 모바일은 360×740과 390×844, 데스크톱은 1440×900이다. 모바일에서는 고정 구매 버튼이 상품 정보와 겹치는지도 검사했다.
- **주소와 알림.** 주문서에 숫자 2자리 입력 중에는 경고가 뜨지 않고 입력란을 떠나면 자릿수를 안내한다. `12A45`는 형식 오류, `63000`은 배송 제외, `04524`는 배송 가능으로 표시된다. 장바구니로 이동하면 상품 담기 알림이 닫혔다.
- **탐색과 접근성.** 검색어·정렬을 유지한 채 카테고리를 바꿀 수 있다. 장바구니 삭제 후 키보드 포커스가 이웃 행으로 이동하고 마지막 삭제 후에는 상품 목록 링크로 이동한다. 같은 포장 사진을 여는 중복 선택을 없앴고, 사진 선택 시 관련 설명을 스크린리더가 참조하도록 연결했다.
- **판매 정보.** 홈 추천은 최근 주문 집계 유무에 맞게 제목을 표시한다. 전체 12종 중 추천 선반에 없는 상품을 먼저 노출한다. 산지·생산자 정보는 해당 배치에 승인된 기록이 있을 때 표시한다. 확인되지 않은 농가명이나 선별 수량을 추가하지 않았다.

별도 회귀 검사에서 Python 테스트 92개, 상품 상세 32개 경로, 네 브랜드 주문 흐름과 결제 버튼 연속 입력 검사를 통과했다.

변경 전 기준은 `ecad888`이다. 캡처에는 Chrome과 터치 에뮬레이션을 사용했다. 실물 기기에서의 조작성, 실제 결제사 승인 및 고객 전환율은 이번 검수 범위 밖이다.
