# 마지막 토마토 1팩 동시 주문 검수

단품 1팩과 혼합 상자 1개는 각각 대추방울토마토 1팩을 사용한다. **두 회차 모두 8개 주문서를 동시에 제출해 1건만 승인됐고, 운영 센터와 네 상점의 잔여량은 모두 0팩이었다.** 수정 전에도 주문 중복은 재현되지 않았다. 이번 변경은 품절을 맞은 고객이 결제 결과를 알고 다시 선택할 수 있게 하고, 운영자가 같은 재고 풀의 잔여량을 확인할 수 있게 했다.

[모바일·데스크톱 전후 화면 뷰어](index.html) · [회차별 전체 요청·승인 기록](results.json)

![고객 품절 안내와 운영 센터 잔여량 전후 비교](comparison.webp)

## 결제 결과

| 격리 회차 | 동시에 제출한 주문 | 승인한 상점·기기 | 승인한 품목 | 거절 | 가상 PG 승인액 | 토마토 사용 / 잔여 |
|---|---|---|---|---:|---:|---|
| 1 | 단품·혼합 상자 경쟁 8건 | 오나리 · 데스크톱 | 토마토와 루꼴라 상자 1개 | 7건 | 21,390원 | 1팩 / 0팩 |
| 2 | 단품·혼합 상자 경쟁 8건 | 헤칼레 · 데스크톱 | 토마토와 루꼴라 상자 1개 | 7건 | 21,390원 | 1팩 / 0팩 |
| 3 | 모바일 단품 대조군 4건 | 헤칼레 · 모바일 | 대추방울토마토 1팩 | 3건 | 16,400원 | 1팩 / 0팩 |

각 회차는 독립된 SQLite DB에서 시작했다. 주간 상한과 농가 확약을 2팩으로 설정하면 기존 70% 예약 정책에 따라 판매 가능 수량이 1팩이 된다. 1·2회차에는 네 브랜드에서 서로 다른 8개 고객 세션으로 먼저 주문서를 열고, 단품 4건과 혼합 상자 4건을 제출했다. 두 번째 회차에는 각 브랜드의 모바일·데스크톱 품목을 바꿨다. 모든 결제 요청이 준비될 때까지 브라우저에서 보류한 뒤 한꺼번에 서버로 전달했다. 세 번째 회차는 모바일 단품만으로 진행했다.

- 승인 고객 주문 조회, 운영 주문 레코드, 가상 PG 원장에서 동일 주문번호와 승인액을 대조했다. 거절된 세션에는 주문이 없었다. 토마토 사용량은 1팩이고 루꼴라는 혼합 상자가 승인될 때만 1팩 차감됐다.
- 품절 화면에서 장바구니로 복귀하면 해당 품목의 삭제 안내가 보이고 주문서 작성이 차단된다. 상품 목록과 상세에서도 품절 원물을 확인했다. 모바일 상세 하단은 품절 후에도 한 판매 단위의 가격을 유지한다.
- 모바일·데스크톱 운영 센터를 결제 전에 열어 1팩을 확인했다. 결제 뒤 ‘재고 새로 조회’를 누르면 0팩, 브랜드몰 사용 1이 표시됐다. 조회 중 입력한 농가 확약 초안과 기존 저장값도 각각 확인했다.
- 응답이 늦은 결제에서는 최초 주문 조회가 비어 있더라도, 품절을 안내하기 직전에 최종 거래를 확인하도록 했다. 최초 조회와 새 견적 사이에 승인을 발생시켜 실제 승인 주문이 완료 화면으로 복원되는 것을 확인했다. 다른 운영자가 배분을 수정한 경우에는 오래된 입력의 저장을 차단하고, 새로 조회한 뒤 충돌한 입력값을 확인해야 저장할 수 있다.
- 모바일은 Chrome 터치 에뮬레이션, 데스크톱은 Chrome 마우스 입력을 사용했다. 결제사는 가상 PG다. 실제 상점의 주문이나 재고에는 시험 데이터를 넣지 않았다.

## 브랜드별 결제 거절 화면

각 전후 쌍은 같은 브랜드·품목·기기에서 결제가 거절된 회차의 캡처다. 상품 목록·상품 상세는 뷰어에서 선택할 수 있다.

| 화면 | 모바일 | 데스크톱 |
|---|---|---|
| 고운밭 | [전](screens/gounbat-mobile-checkout-before.webp) · [후](screens/gounbat-mobile-checkout-after.webp) | [전](screens/gounbat-desktop-checkout-before.webp) · [후](screens/gounbat-desktop-checkout-after.webp) |
| 오나리 | [전](screens/onari-mobile-checkout-before.webp) · [후](screens/onari-mobile-checkout-after.webp) | [전](screens/onari-desktop-checkout-before.webp) · [후](screens/onari-desktop-checkout-after.webp) |
| 헤칼레 | [전](screens/hecale-mobile-checkout-before.webp) · [후](screens/hecale-mobile-checkout-after.webp) | [전](screens/hecale-desktop-checkout-before.webp) · [후](screens/hecale-desktop-checkout-after.webp) |
| 에르사 | [전](screens/ersa-mobile-checkout-before.webp) · [후](screens/ersa-mobile-checkout-after.webp) | [전](screens/ersa-desktop-checkout-before.webp) · [후](screens/ersa-desktop-checkout-after.webp) |
| 운영 센터 재고 | [전](screens/admin-mobile-before.webp) · [후](screens/admin-mobile-after.webp) | [전](screens/admin-desktop-before.webp) · [후](screens/admin-desktop-after.webp) |

기준 커밋은 `726d254`다. 재현은 매장 서비스 디렉터리에서 `node tests/last_tomato.cjs`로 실행한다. 모바일 단품 대조군은 `--mobile-control`을 사용한다. `QA_PLAYWRIGHT`에는 Playwright 모듈 경로를, `QA_OUTPUT`에는 캡처와 결과를 저장할 디렉터리를 지정할 수 있다.

직전 작업 커밋 `6aa8c67`의 CI 결과는 취소였고, 그 변경을 포함한 `726d254`의 CI는 성공했다. [직전 실행](https://github.com/uxidesigner-ux/farm-storybook/actions/runs/47241504184) · [후속 성공 실행](https://github.com/uxidesigner-ux/farm-storybook/actions/runs/47246374188)

로컬 검수에서 Python 테스트 93개, 네 브랜드 모바일·데스크톱 결제 회귀 검사, 상품 상세·운영 탐색 검사, 정적 빌드와 빌드 결과 검사를 통과했다. 응답 지연 복원은 `node tests/last_tomato.cjs --late-outcome`으로 재현할 수 있다.
