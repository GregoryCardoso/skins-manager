[Deutsch](README.de.md) · [English](../README.md) · [Español](README.es.md) · [Français](README.fr.md) · [Italiano](README.it.md) · [Polski](README.pl.md) · [Português (Brasil)](README.pt-BR.md) · [Türkçe](README.tr.md) · [Русский](README.ru.md) · [Українська](README.uk.md) · [日本語](README.ja.md) · [简体中文](README.zh-CN.md) · **한국어**

> 이 번역은 AI로 작성되어 오류가 있을 수 있습니다. 오류를 발견하시면 [Issues](https://github.com/GregoryCardoso/skins-manager/issues)에 알려 주세요.

<p align="center">
  <img src="../desktop/build/logo.svg" alt="Skins Manager 로고" width="120">
</p>

<h1 align="center">Skins Manager</h1>

<p align="center">
  CS2 스킨을 한눈에 관리하세요. 얼마에 샀는지, 손해를 보지 않는 최저 가격, 그리고 너무 오래 안 팔리는 아이템까지 확인할 수 있습니다.
</p>

<p align="center">
  <img src="https://img.shields.io/github/v/release/GregoryCardoso/skins-manager?label=%EB%B2%84%EC%A0%84&color=0d6e62" alt="최신 버전">
  <img src="https://img.shields.io/badge/%ED%94%8C%EB%9E%AB%ED%8F%BC-Windows-0d6e62" alt="플랫폼: Windows">
  <img src="https://img.shields.io/badge/%EC%96%B8%EC%96%B4-13-0d6e62" alt="13개 언어">
</p>

<p align="center">
  <a href="https://github.com/GregoryCardoso/skins-manager/releases/latest"><img src="https://img.shields.io/badge/Windows%EC%9A%A9_%EB%8B%A4%EC%9A%B4%EB%A1%9C%EB%93%9C-0d6e62?style=for-the-badge" alt="Windows용 다운로드"></a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/screenshots/hero-inventory-dark.png">
    <img src="../assets/screenshots/hero-inventory-light.png" alt="아이템별로 묶어 보여 주는 Skins Manager 인벤토리" width="900">
  </picture>
</p>

<a id="contents"></a>

## 목차

- [소개](#about)
- [기능](#features)
- [스크린샷](#screens)
- [설치](#install)
- [업데이트](#updates)
- [내 데이터와 백업](#data)
- [제안과 문제 신고](#feedback)
- [개발 모드](#development)
- [아키텍처](#architecture)
- [크레딧](#credits)
- [라이선스](#license)

<a id="about"></a>

## 소개

Skins Manager는 CS2 인벤토리를 관리하는 **로컬 앱**입니다. 아이템마다 얼마를 주고 샀는지 기록하고, 손해 없이 팔 수 있는 최저 가격을 보여 주며, 팔리지 않는 아이템을 알려 줍니다. 상점별 잔액과 실제 수익도 함께 관리합니다.

- 데이터는 **내 컴퓨터에만** 나만의 데이터베이스로 저장됩니다. 서버도, 로그인도 없습니다.
- 개인 용도로는 무료이며, 설치마다 개인용으로 사용합니다.
- Valve와는 아무 관련이 없으며 Steam 계정에 접근하지 않습니다.

<a id="features"></a>

## 기능

<!-- demo.gif: the animated demo goes here (assets/screenshots/demo.gif) once the file exists. -->

### 인벤토리

- **이미지가 있는 아이템 카탈로그:** 모든 것을 직접 입력하는 대신, 이름과 이미지가 함께 나오는 목록에서 아이템을 고릅니다. 카탈로그는 앱에 포함되어 있으며 **설정**에서 업데이트할 수 있습니다. 핀, 작전 및 토너먼트 패스, 메이저 하이라이트 키체인도 들어 있습니다.
- **Float, Pattern, 페이즈:** 스킨마다 세부 정보를 기록합니다. Doppler와 Gamma Doppler의 페이즈도 포함됩니다. **선물받음**(무료)으로 얻은 아이템은 비용이 0입니다.
- **손익분기 가격:** 판매하는 상점마다, 그 상점의 수수료를 뺀 뒤에도 지불한 금액을 회수할 수 있는 최저 가격을 계산합니다.
- **Trade lock:** 아직 잠겨 있는 아이템과 잠금이 풀리는 시점을 확인합니다.
- **회전:** 판매 중인 아이템은 모두 *최근*, *회전 중*, *정체* 중 하나로 표시되며, 기준은 **설정 → 회전 기준**에서 정합니다. 정체된 아이템만 따로 볼 수도 있습니다.
- **두 가지 보기:** **그룹별**(아이템당 한 줄로 수량, 평균 비용, 총 비용을 표시하고, 펼치면 각 개체가 보입니다) 또는 **개별**입니다. **판매 중**과 **Holding** 탭은 판매 중인 것과 일부러 보관하는 것을 나눕니다(**holding으로 이동**과 **다시 판매 중으로**. 아이템을 다시 판매 중으로 돌리면 일수는 처음부터 다시 셉니다).
- **검색, 필터, 다중 선택:** 이름으로 검색하고, 상태와 카테고리로 필터링하고, 보관 기간순으로 정렬하며, 여러 개체를 한꺼번에 holding으로 옮길 수 있습니다.

<p align="center">
  <img src="../assets/screenshots/inventory-individual.png" alt="Float, Pattern, 부품, trade lock이 보이도록 펼친 인벤토리 행" width="720">
</p>

### 부품과 변환

- **Sticker와 키체인:** 무기 하나에 Sticker를 최대 5개, 키체인 또는 Sticker Slab을 1개까지, 에이전트 하나에 패치를 최대 3개까지 기록합니다.
- **재고에서 적용:** 이미 가진 아이템(Sticker, 키체인, 패치)을 다른 아이템에 사용합니다. 그 비용은 아이템으로 옮겨 가고, 실제 수익과 잔액은 변하지 않습니다. 되돌릴 수도 있습니다.
- **키체인/slab 분리:** 키체인이나 slab을 다시 독립된 개체로 만듭니다. 비용은 둘로 나뉩니다.
- **케이스, 캡슐, 패키지, 터미널 열기:** 연 아이템(과 케이스의 열쇠)의 비용이 새로 얻은 아이템으로 옮겨 갑니다. 터미널은 Steam 상점에서 구매한 것으로 기록하거나 손실로 기록할 수 있습니다.
- **Souvenir로 변환:** 재고의 일반 스킨이 Souvenir가 됩니다. 토큰에 지불한 금액이 비용에 더해지고, 기존 Sticker는 제거되며, 금색 Sticker를 기록합니다. 되돌릴 수도 있습니다.
- **Sticker Slab에 봉인:** 재고의 Sticker를 Sticker Slab으로 만듭니다. 빈 slab의 가격이 비용에 더해지며, 그다음 **재고에서 적용**으로 무기에 걸 수 있습니다. 되돌릴 수도 있습니다.
- **Sticker Slab에서 꺼내기:** 재고의 slab을 깨면 Sticker가 slab의 비용 전체를 이어받아 돌아옵니다. 되돌릴 수도 있습니다.

<p align="center">
  <img src="../assets/screenshots/item-form.png" alt="카탈로그 검색과 적용된 Sticker가 보이는 아이템 양식" width="720">
</p>

### 판매와 판매 페이지

- 내 상점 어디에서든 아이템을 **판매**할 수 있습니다. 앱이 손익분기 가격과 받게 될 금액을 보여 주고 수익을 기록합니다.
- **판매 페이지:** 판매별 수익, 판매까지 걸린 기간(trade lock이 끝난 시점부터 계산), 상점과 기간별 필터, 요약을 보여 줍니다.
- **통계 페이지:** 판매한 아이템마다 수량, 판매까지 걸린 평균 기간, 평균 가격과 비용, 평균 수익과 총수익, 수익률을 보여 줍니다. 기간과 상점으로 필터링하고, 행을 클릭하면 아이템 기록을 볼 수 있습니다.
- **판매 취소**를 하면 상점 잔액에 미치는 영향을 미리 볼 수 있습니다.

<p align="center">
  <img src="../assets/screenshots/sell-dialog.png" alt="손익분기 가격과 받은 순액이 보이는 판매 창" width="720">
</p>

<p align="center">
  <img src="../assets/screenshots/statistics.png" alt="아이템별 결과가 보이는 통계 페이지" width="720">
</p>

### 트레이드업 계약

- **계약:** 재고의 스킨으로 계약을 구성하고 가능한 결과와 각각의 확률, 예상 float를 확인합니다. 스킨 10개가 필요하며, 칼이나 장갑은 기밀 등급 5개가 필요합니다. 나온 스킨을 실제 float와 함께 기록하면 사용한 스킨의 비용이 새 스킨으로 옮겨 갑니다. 키체인이나 Sticker Slab이 사라질 때는 앱이 경고하며, 기록은 되돌릴 수 있습니다.
- **크래프트 테스트:** 재고와 카탈로그의 스킨을 섞어 비용, 예상 가치, 수익 확률, 스킨을 파는 것보다 나은지를 확인합니다. 가격은 CSFloat에서 가져오거나(내 키 필요) 직접 입력합니다. 재고, 잔액, 실제 수익은 변하지 않습니다.
- **추천:** 가진 스킨으로 찾은 가장 유리한 크래프트, 가격만 없는 조합, 거의 완성된 조합을 보여 줍니다. 찾은 것 중 가장 좋은 조합일 뿐 보장은 아닙니다.
- **저장된 크래프트:** 크래프트에 이름을 붙여 저장하고, 나중에 현재 가격으로 다시 계산해 열 수 있습니다.

<p align="center">
  <img src="../assets/screenshots/trade-up-contract.png" alt="완성된 계약과 가능한 결과가 보이는 트레이드업 계약 페이지" width="720">
</p>

<p align="center">
  <img src="../assets/screenshots/craft-test.png" alt="예상 수익과 가능한 결과가 보이는 크래프트 테스트 탭" width="720">
</p>

### 케이스 열기

- **모두 한곳에:** 케이스, 캡슐, 패키지, 터미널을 재고에 있는 열쇠, 각각을 여는 버튼과 함께 보여 줍니다.
- **나올 수 있는 것:** 카탈로그를 바탕으로 각각의 내용물을 보여 주며, 열쇠로 여는 케이스는 Valve가 공개한 등급별 공식 확률도 보여 줍니다.
- **기록과 요약:** 무엇을 열고 얻었는지, 얼마를 썼는지, 무엇을 잃었는지 보여 주며 되돌릴 수도 있습니다.

<p align="center">
  <img src="../assets/screenshots/case-openings.png" alt="케이스에서 나올 수 있는 것이 보이는 케이스 열기 페이지" width="720">
</p>

### 실제 수익

- **상점 잔액은 계산됩니다:** 입금에 정산된 판매를 더하고, 구매와 출금을 빼고, 조정을 더한 값입니다. 아직 보류된 판매는 보류로 표시되며 해제 날짜가 함께 나옵니다.
- **잔액 확인:** 상점 웹사이트에 표시된 잔액을 입력하면 차이를 볼 수 있고, 확인하면 메모가 달린 조정이 기록됩니다.
- **입금과 출금:** 넣은 금액과 꺼낸 금액을, 출금마다 수수료와 함께 기록합니다.
- **계산식:** **실제 수익** 페이지에서 결과가 어떻게 만들어지는지 보여 줍니다(받은 출금에 상점의 사용 가능 잔액과 보류 잔액, 원가 기준 재고를 더하고, 총 입금을 뺀 값). 재고는 **판매 중 재고 (원가)** 와 **Holding 재고 (원가)** 로 나뉩니다. 모든 금액은 미국 달러로 계산합니다.

<p align="center">
  <img src="../assets/screenshots/real-profit.png" alt="계산식과 상점 잔액이 보이는 실제 수익 페이지" width="720">
</p>

### 시장 가치(선택)

- CSFloat API 키가 있으면 앱을 열 때 아이템의 CSFloat 기준 가격을 가져오고(최대 15분마다 한 번), 인벤토리, **Holding**, **실제 수익** 페이지에 **시장 가치**와 **미실현 손익**을 표시합니다.
- 어디까지나 **추정치**이며 **실제 수익에는 포함되지 않습니다**. 손익분기 가격이나 재고 비용은 바뀌지 않습니다.

<p align="center">
  <img src="../assets/screenshots/holding.png" alt="아이템별 시장 가치가 보이는 Holding 탭" width="720">
</p>

### CSFloat에서 가져오기(선택)

- **설정 → 연동**에 CSFloat API 키를 붙여 넣고(키는 이 컴퓨터에만 저장되며 백업에 포함되지 않습니다) **지금 가져오기**를 사용합니다. 구매, 판매, 입금, 출금을 앱으로 가져옵니다.
- 앱이 확신할 수 없는 항목은 **가져오기 → 확인 필요**로 들어가며, 항목마다 연결하거나, 만들거나, 유지하거나, 무시할 수 있습니다. **전체 스캔**은 전체 기록을 다시 읽으며 중복은 생기지 않고, **가져오기 취소**로 한 번에 가져온 묶음을 되돌릴 수 있습니다.
- **앱을 열 때 가져오기**를 켤 수 있습니다.

<p align="center">
  <img src="../assets/screenshots/imports.png" alt="확인 필요 탭이 보이는 가져오기 페이지" width="720">
</p>

### 상점

- 사용하는 상점을 **42가지 통화** 중 아무 통화로나 만들 수 있으며, 상점마다 판매 수수료(비율, 최소 금액, 고정 수수료이며 가격에서 빼거나 가격에 더함), 반올림, 출금 수수료, 판매 후 잔액 보류 기간을 설정합니다.
- **이 상점에서 판매**는 아이템의 손익분기 가격을 어느 상점 기준으로 보여 줄지 정합니다. 새로 설치하면 CSFloat만 판매용이고, Steam과 CSMoney는 구매 전용 상점으로 만들어집니다.

<p align="center">
  <img src="../assets/screenshots/stores.png" alt="상점 카드가 보이는 상점 페이지" width="720">
</p>

### 언어, 통화, 설정

- **13개 언어:** English, Português (Brasil), Español, Français, Italiano, Deutsch, Polski, Türkçe, Русский, Українська, 日本語, 简体中文, 한국어를 지원합니다. 아이템 이름도 내 언어로 표시됩니다(저장되는 것은 영어 이름입니다). 영어와 포르투갈어는 사람이 직접 썼고, 나머지 11개 언어는 AI로 번역되어 오류가 있을 수 있습니다.
- **환산 통화:** 잔액과 수익은 항상 미국 달러로 계산하며, "≈"가 붙은 금액에 사용할 통화를 42가지 중에서 고릅니다. 새로 설치하면 미국 달러로 시작하며 "≈" 금액은 표시되지 않습니다.
- **환율:** 원하는 통화의 환율을 직접 입력하거나 **환율 업데이트**를 사용합니다. 자동 환율은 AwesomeAPI(실시간)에서 가져오며, 브라질 헤알은 브라질 중앙은행의 PTAX로 바꿀 수도 있습니다. 다른 통화는 AwesomeAPI가 지원하면 그곳에서 업데이트하고, 아니면 직접 입력합니다.
- **밝은 테마와 어두운 테마**, 키보드 탐색, 작은 창에 맞춰 바뀌는 레이아웃을 지원합니다.
- **백업**, **자동 업데이트**, 데이터 폴더는 아래에서 설명합니다.

<p align="center">
  <img src="../assets/screenshots/settings.png" alt="언어와 환산 통화가 보이는 설정 페이지" width="720">
</p>

<a id="screens"></a>

## 스크린샷

스크린샷은 영어로 되어 있으며, 앱은 내 언어로 표시됩니다.

<table>
  <tr>
    <td><img src="../assets/screenshots/hero-inventory-dark.png" alt="인벤토리, 어두운 테마" width="420"><br><sub>인벤토리(어두운 테마)</sub></td>
    <td><img src="../assets/screenshots/hero-inventory-light.png" alt="인벤토리, 밝은 테마" width="420"><br><sub>인벤토리(밝은 테마)</sub></td>
  </tr>
  <tr>
    <td><img src="../assets/screenshots/inventory-individual.png" alt="인벤토리 개별 보기" width="420"><br><sub>Float, Pattern, trade lock이 보이는 개별 보기</sub></td>
    <td><img src="../assets/screenshots/item-form.png" alt="아이템 양식" width="420"><br><sub>카탈로그에서 아이템 추가</sub></td>
  </tr>
  <tr>
    <td><img src="../assets/screenshots/sell-dialog.png" alt="판매 창" width="420"><br><sub>판매: 손익분기 가격과 받은 순액</sub></td>
    <td><img src="../assets/screenshots/sales.png" alt="판매 페이지" width="420"><br><sub>판매와 판매까지 걸린 기간</sub></td>
  </tr>
  <tr>
    <td><img src="../assets/screenshots/real-profit.png" alt="실제 수익 페이지" width="420"><br><sub>실제 수익과 상점 잔액</sub></td>
    <td><img src="../assets/screenshots/holding.png" alt="Holding 탭" width="420"><br><sub>Holding과 시장 가치</sub></td>
  </tr>
  <tr>
    <td><img src="../assets/screenshots/stores.png" alt="상점 페이지" width="420"><br><sub>상점, 수수료, 통화</sub></td>
    <td><img src="../assets/screenshots/imports.png" alt="가져오기 페이지" width="420"><br><sub>CSFloat에서 가져오기</sub></td>
  </tr>
  <tr>
    <td><img src="../assets/screenshots/settings.png" alt="설정 페이지" width="420"><br><sub>언어, 환산 통화, 설정</sub></td>
    <td><img src="../assets/screenshots/small-window-ja.png" alt="일본어로 표시된 작은 창" width="420"><br><sub>작은 창(일본어)</sub></td>
  </tr>
  <tr>
    <td><img src="../assets/screenshots/statistics.png" alt="아이템별 통계" width="420"><br><sub>아이템별 통계</sub></td>
    <td><img src="../assets/screenshots/trade-up-contract.png" alt="트레이드업 계약" width="420"><br><sub>트레이드업 계약</sub></td>
  </tr>
  <tr>
    <td><img src="../assets/screenshots/craft-test.png" alt="크래프트 테스트" width="420"><br><sub>크래프트 테스트</sub></td>
    <td><img src="../assets/screenshots/case-openings.png" alt="케이스 열기" width="420"><br><sub>케이스 열기</sub></td>
  </tr>
</table>

<a id="install"></a>

## 설치

방법은 두 가지입니다. 어느 쪽이든 데이터는 같습니다.

### 방법 1: Windows 앱(권장)

따로 설치할 것은 없습니다.

1. 최신 버전 페이지를 엽니다: <https://github.com/GregoryCardoso/skins-manager/releases/latest>
2. **Assets** 아래에서 다음 파일 중 **하나**를 내려받습니다.

   | 파일 | 대상 |
   | --- | --- |
   | `SkinsManager-Setup-<버전>.exe` | **설치 프로그램(권장).** 앱을 설치하고, 바탕 화면과 시작 메뉴에 바로 가기를 만들며, 스스로 업데이트합니다(항상 먼저 물어봅니다). 관리자 암호를 요구하지 않습니다. |
   | `SkinsManager-Portable-<버전>.exe` | **포터블.** 아무것도 설치하지 않습니다. 파일을 더블 클릭하기만 하면 됩니다. 여는 데 조금 더 걸리고 스스로 업데이트하지 않으며, 새 버전이 나오면 알려 주기만 합니다. |

   그 페이지의 다른 파일(`latest.yml`과 `.blockmap`)은 자동 업데이트에서 사용합니다. 받을 필요가 없습니다.
3. 내려받은 파일을 더블 클릭합니다.
4. **"Windows의 PC 보호"(Windows protected your PC)가 표시되면:** **추가 정보**를 클릭한 다음 **실행**을 클릭합니다.
   이 경고는 앱에 유료 디지털 서명이 없어서 나타나는 것이며, 바이러스가 있어서가 아닙니다. 새 버전마다 다시 나타날 수 있습니다.
   앱은 위의 공식 페이지에서**만** 내려받고, 다른 사이트에서는 절대 받지 마세요.

### 방법 2: 브라우저에서, 코드로 실행

브라우저 탭에서 앱을 쓰고 싶은 분을 위한 방법입니다.

1. <https://nodejs.org>에서 **Node.js** **LTS** 버전을 설치합니다(설치 프로그램의 기본 옵션 그대로 진행하면 됩니다).
2. 최신 버전 페이지(<https://github.com/GregoryCardoso/skins-manager/releases/latest>)의 **Assets** 아래에서 **Source code (zip)** 를 내려받습니다.
3. 내려받은 파일을 마우스 오른쪽 버튼으로 클릭하고 **모두 압축 풀기**를 선택합니다. 계속 사용할 폴더(예: `문서`)를 고르세요.
4. 압축을 푼 폴더를 열고 **`start-app.bat`** 을 더블 클릭합니다.
   - 처음에는 필요한 것을 내려받고 앱을 준비합니다. 인터넷이 필요하며 몇 분 걸릴 수 있습니다.
   - 그 뒤에는 앱이 브라우저에서 자동으로 열립니다. 주소는 `http://localhost:3001`입니다.
5. 앱을 끄려면 검은색 `start-app.bat` 창을 닫습니다.

> Windows 앱과 `start-app.bat`을 동시에 열지 마세요. 둘 다 같은 데이터를 쓰므로 하나만 열 수 있습니다.

<a id="updates"></a>

## 업데이트

버전은 **설정 → 정보**에서 확인할 수 있습니다.

- **설치 프로그램:** 앱을 연 지 몇 초 뒤에 새 버전을 찾습니다. **설정 → 정보**의 **업데이트 확인** 버튼으로 직접 확인할 수도 있습니다. 새 버전이 있으면 바뀐 내용을 보여 주는 창이 나타납니다.
  1. **내려받고 설치** 또는 **나중에**("나중에"를 고르면 다음에 앱을 열 때 다시 묻습니다). 내려받는 동안 **앱 계속 사용**을 누르면 창이 숨겨지고, 진행 상황은 작업 표시줄에 계속 표시됩니다.
  2. 내려받은 뒤: **다시 시작하고 설치** 또는 **앱을 닫을 때 설치**.
     아무것도 고르지 않고 창을 닫으면 아무것도 설치되지 않습니다. 다음에 앱을 열 때 업데이트를 다시 안내하며(이미 내려받은 파일은 다시 사용합니다), 창을 다시 보려면 **업데이트 확인**을 사용하세요.

  내 답변 없이는 아무것도 내려받거나 설치하지 않으며, 데이터는 그대로 유지됩니다.
- **포터블:** 앱이 새 버전을 알려 주고, **다운로드 페이지 열기** 버튼을 누르면 알맞은 페이지로 이동합니다. 새 파일을 내려받아 이전 파일 대신 사용하세요.
- **브라우저에서:** 앱은 새 버전을 찾지 않습니다. 새 버전의 **Source code (zip)** 을 내려받아 새 폴더에 압축을 풀고 그 안의 `start-app.bat`을 사용하세요. 데이터는 `%APPDATA%\SkinsManager`에 그대로 남으니, 이후에 이전 폴더를 삭제해도 됩니다.

<a id="data"></a>

## 내 데이터와 백업

- 데이터는 **내 컴퓨터에만** 있습니다. 누구에게도 전송되지 않습니다. 인터넷으로 나가는 것은 직접 요청한 것뿐입니다. 아이템 카탈로그와 이미지, 환율, CSFloat 기능(내 키 사용), 업데이트 확인입니다.
- 폴더는 `%APPDATA%\SkinsManager`입니다(보통 `C:\Users\<사용자 이름>\AppData\Roaming\SkinsManager`). 설치 프로그램, 포터블, `start-app.bat`은 모두 이 같은 폴더를 사용합니다.
- **백업:** **설정 → 백업**에서 **백업 내보내기**를 클릭합니다. 파일은 USB 드라이브나 클라우드 같은 안전한 곳에 보관하고, 모든 데이터가 들어 있으니 공유하지 마세요.
- **복원:** **설정 → 백업**에서 **백업 가져오기**를 클릭하고 파일을 선택합니다. 앱이 미리보기(날짜, 데이터 버전, 아이템, 판매, 상점, 입금, 출금의 개수)를 보여 주며, **내 데이터 바꾸기**를 클릭해야만 데이터가 교체됩니다. 그 전에 앱은 현재 데이터의 사본을 보관합니다.
- 앱은 백업을 가져오기 전과 새 버전에 맞춰 데이터를 업데이트하기 전에도 자동으로 사본을 만들고, 종류별로 최근 10개씩 보관합니다. **설정 → 백업**의 **폴더 열기** 버튼으로 위치를 확인할 수 있습니다.
- **삭제해도 데이터는 지워지지 않습니다.** 다시 설치하면 모든 것이 그대로 있습니다. 완전히 지우려면 `%APPDATA%\SkinsManager` 폴더를 삭제하세요(남기고 싶은 것이 있다면 먼저 백업하세요).

<a id="feedback"></a>

## 제안과 문제 신고

버그나 번역 오류를 발견했거나 아이디어가 있나요? **Issue**를 열어 주세요: <https://github.com/GregoryCardoso/skins-manager/issues>(포르투갈어와 영어로 준비된 양식이 있습니다).
백업 파일에는 개인 데이터가 들어 있으니 첨부하지 마세요.
현재는 Pull Request를 받지 않습니다.

<a id="development"></a>

## 개발 모드

<details>
<summary>코드를 직접 실행하고 수정하려는 분을 위한 안내</summary>

필요한 것: Windows, **Node.js 20 이상**, PowerShell. 스크립트가 차단되면 PowerShell에서 `npm` 대신 `npm.cmd`를 사용하세요.

```powershell
npm.cmd run install:all     # 루트, 백엔드, 프론트엔드의 의존성을 설치합니다
npm.cmd run dev             # 프론트엔드는 http://localhost:3000, API는 http://localhost:3001
```

- **예시 데이터베이스:** `npm.cmd run seed:dev`는 가상의 데이터가 든 임시 데이터베이스를 `backend\data\inventory.dev.sqlite`에 만들고, `npm.cmd run dev:demo`는 그 데이터베이스로 앱을 실행합니다. 실제 데이터베이스는 절대 열지 않습니다.
- **데스크톱 앱(Electron):** `npm.cmd run desktop:install`을 한 번 실행한 뒤 `npm.cmd run desktop:dev`를 실행합니다. `npm.cmd run desktop:dist`는 설치 프로그램을 만듭니다.
- **테스트:** `npm.cmd run test:all`은 백엔드(Jest와 Supertest), 프론트엔드(Vitest), 데스크톱(Jest) 테스트를 실행합니다.
- **설정:** `backend\.env.example`의 변수는 개발과 테스트용일 뿐입니다(예를 들어 `DB_PATH`는 다른 데이터베이스를 가리킵니다). 일반 사용자는 이를 편집할 일이 없습니다. 개인 설정은 앱 안에 있습니다.

</details>

<a id="architecture"></a>

## 아키텍처

<details>
<summary>앱의 구조</summary>

```mermaid
flowchart LR
  UI["Electron 창 또는 브라우저"] --> FE["Next.js 프론트엔드(정적 내보내기)"]
  FE -->|"REST / JSON"| API["Express API"]
  API --> R["Routes"] --> MW["Middlewares"] --> C["Controllers"] --> S["Services"] --> M["Models"]
  M --> DB[("SQLite(%APPDATA%\SkinsManager 안)")]
  S --> CAT["CSGO-API: 카탈로그와 이미지"]
  S --> CSF["CSFloat: 가져오기와 시장 가치(내 키)"]
  S --> FX["AwesomeAPI와 PTAX: 환율"]
  UI --> GH["GitHub Releases: 업데이트"]
```

- **백엔드:** Node.js와 Express로, 계층을 나눠 구성합니다. routes, middlewares, controllers(얇게 유지), services(모든 비즈니스 규칙으로, 대부분 현재 시각을 매개변수로 받는 순수 함수), models(SQL만)로 이루어집니다.
- **데이터베이스:** `better-sqlite3`를 통한 SQLite이며 버전 관리되는 마이그레이션을 사용합니다. 앱을 업데이트해도 데이터가 삭제되거나 손상되지 않으며, 마이그레이션 전에는 항상 백업을 만듭니다.
- **프론트엔드:** Next.js(App Router, TypeScript)의 `output: 'export'`를 사용합니다. 정적 페이지이며 서버 렌더링은 없습니다. 모든 로직은 백엔드에 있고, 데이터가 바뀌면 화면이 스스로 갱신됩니다.
- **데스크톱:** Electron에 electron-builder(설치 프로그램과 포터블), electron-updater(GitHub Releases)를 사용합니다. 3001부터 3010 사이의 빈 포트를 사용합니다.
- **로컬 보안:** API는 `Host`가 `localhost` 또는 `127.0.0.1`인 요청만 받으며, 데이터를 바꾸는 모든 경로는 `Content-Type: application/json`을 요구합니다. 브라우저에 열려 있는 다른 페이지로부터 보호하기 위해서입니다.
- 금액은 정수 센트로, 날짜는 ISO 8601(UTC)로 저장합니다.

</details>

<a id="credits"></a>

## 크레딧

아이템 카탈로그와 이미지는 ByMykel의 [CSGO-API](https://github.com/ByMykel/CSGO-API)에서 가져왔습니다.
이 프로젝트는 Valve와 관련이 없습니다.

<a id="license"></a>

## 라이선스

이 앱은 **개인 용도로는 무료**입니다. 코드는 작성자에게 귀속됩니다: **모든 권리 보유**.
