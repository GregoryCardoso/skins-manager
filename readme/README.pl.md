[Deutsch](README.de.md) · [English](../README.md) · [Español](README.es.md) · [Français](README.fr.md) · [Italiano](README.it.md) · **Polski** · [Português (Brasil)](README.pt-BR.md) · [Türkçe](README.tr.md) · [Русский](README.ru.md) · [Українська](README.uk.md) · [日本語](README.ja.md) · [简体中文](README.zh-CN.md) · [한국어](README.ko.md)

> To tłumaczenie powstało przy pomocy AI i może zawierać błędy. Jeśli jakiś znajdziesz, zgłoś go w [Issues](https://github.com/GregoryCardoso/skins-manager/issues).

<p align="center">
  <img src="../desktop/build/logo.svg" alt="Logo Skins Manager" width="120">
</p>

<h1 align="center">Skins Manager</h1>

<p align="center">
  Miej pod kontrolą swoje skiny CS2: ile zapłacono, najniższą cenę bez straty i to, co leży zbyt długo.
</p>

<p align="center">
  <img src="https://img.shields.io/github/v/release/GregoryCardoso/skins-manager?label=wersja&color=0d6e62" alt="Najnowsza wersja">
  <img src="https://img.shields.io/badge/platforma-Windows-0d6e62" alt="Platforma: Windows">
  <img src="https://img.shields.io/badge/j%C4%99zyki-13-0d6e62" alt="13 języków">
</p>

<p align="center">
  <a href="https://github.com/GregoryCardoso/skins-manager/releases/latest"><img src="https://img.shields.io/badge/Pobierz_dla_Windows-0d6e62?style=for-the-badge" alt="Pobierz dla Windows"></a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/screenshots/hero-inventory-dark.png">
    <img src="../assets/screenshots/hero-inventory-light.png" alt="Ekwipunek w Skins Manager, pogrupowany według przedmiotów" width="900">
  </picture>
</p>

<a id="contents"></a>

## Spis treści

- [Czym jest](#about)
- [Funkcje](#features)
- [Zrzuty ekranu](#screens)
- [Instalacja](#install)
- [Aktualizacje](#updates)
- [Twoje dane i kopia zapasowa](#data)
- [Sugestie i problemy](#feedback)
- [Tryb programisty](#development)
- [Architektura](#architecture)
- [Podziękowania](#credits)
- [Licencja](#license)

<a id="about"></a>

## Czym jest

Skins Manager to **aplikacja lokalna** do zarządzania Twoim ekwipunkiem CS2: zapisuje, ile zapłacono za każdy przedmiot, pokazuje najniższą cenę, za jaką możesz sprzedać bez straty, i wskazuje to, co się nie sprzedaje. Prowadzi też salda Twoich sklepów i Twój rzeczywisty zysk.

- Twoje dane zostają **tylko na Twoim komputerze**, w Twojej własnej bazie danych. Nie ma serwera ani logowania.
- Jest darmowa do użytku osobistego, a każda instalacja jest osobista.
- Nie ma żadnego związku z Valve i nie dotyka Twojego konta Steam.

<a id="features"></a>

## Funkcje

<!-- demo.gif: the animated demo goes here (assets/screenshots/demo.gif) once the file exists. -->

### Ekwipunek

- **Katalog przedmiotów z obrazkami:** wybieraj każdy przedmiot z listy z nazwą i obrazkiem, zamiast wpisywać wszystko ręcznie. Katalog jest dołączony do aplikacji i można go zaktualizować w **Ustawieniach**. Zawiera też przypinki, przepustki operacji i turniejów oraz breloki z najlepszymi akcjami z Majorów.
- **Float, pattern i faza:** zapisuj szczegóły każdego skina, w tym fazę Doppler i Gamma Doppler. Przedmioty **otrzymane** (za darmo) mają koszt zero.
- **Cena bez straty:** dla każdego sklepu, w którym sprzedajesz, aplikacja wylicza najniższą cenę, która po prowizji tego sklepu nadal pokrywa Twój koszt.
- **Trade lock:** sprawdzaj, które przedmioty są jeszcze zablokowane i kiedy się odblokują.
- **Rotacja:** każdy przedmiot na sprzedaż jest oznaczony jako *Świeży*, *W obrocie* lub *Zalegający*, a limity ustawiasz w **Ustawienia → Limity rotacji**. Możesz pokazać tylko zalegające przedmioty.
- **Dwa widoki:** **Pogrupowany** (jeden wiersz na przedmiot, z ilością, średnim kosztem i kosztem łącznym; rozwiń go, aby zobaczyć każdą sztukę) lub **Pojedynczy**. Karty **Na sprzedaż** i **Holding** oddzielają to, co sprzedajesz, od tego, co trzymasz celowo (**Przenieś do holdingu** i **Wróć na sprzedaż**; liczenie dni zaczyna się od nowa, gdy przedmiot wraca na sprzedaż).
- **Wyszukiwanie, filtry i zaznaczanie wielu:** szukaj po nazwie, filtruj według statusu i kategorii, sortuj według wieku i przenoś kilka sztuk naraz do holdingu.

<p align="center">
  <img src="../assets/screenshots/inventory-individual.png" alt="Rozwinięty wiersz ekwipunku z float, pattern, elementami i trade lock" width="720">
</p>

### Elementy i przekształcenia

- **Stickery i brelok:** zapisuj do 5 stickerów i jeden brelok lub Sticker Slab na każdej broni oraz do 3 naszywek na każdym agencie.
- **Zastosuj z magazynu:** użyj przedmiotu, który już masz (stickera, breloka lub naszywki), na innym; jego koszt przechodzi na przedmiot, a rzeczywisty zysk i salda się nie zmieniają. Możesz to cofnąć.
- **Oddziel brelok/slab:** zamień brelok lub slab z powrotem w osobną sztukę, z kosztem podzielonym między oba.
- **Otwórz skrzynię, kapsułę, paczkę lub terminal:** koszt tego, co zostało otwarte (i klucza do skrzyni), przechodzi na przedmiot, który otrzymasz. Przedmiot z terminala można kupić w Twoim sklepie Steam albo zapisać jako stratę.
- **Zamień w Souvenir:** zwykły skin z magazynu staje się Souvenirem. Kwota zapłacona za żetony jest doliczana do jego kosztu, stare stickery są usuwane, a Ty zapisujesz złote. Możesz to cofnąć.
- **Zapieczętuj w Sticker Slab:** zamień sticker z magazynu w Sticker Slab, z ceną pustego slabu doliczoną do kosztu, a potem zawieś go na broni przez **Zastosuj z magazynu**. Możesz to cofnąć.
- **Wyjmij ze Sticker Slab:** rozbij slab z magazynu, a sticker wróci z całym kosztem slabu. Możesz to cofnąć.

<p align="center">
  <img src="../assets/screenshots/item-form.png" alt="Formularz przedmiotu z wyszukiwaniem w katalogu i zastosowanymi stickerami" width="720">
</p>

### Sprzedaż i sprzedaże

- **Sprzedawaj** przedmiot w dowolnym ze swoich sklepów: aplikacja pokazuje cenę bez straty i ile dostaniesz, oraz zapisuje zysk.
- **Strona Sprzedaże:** zysk z każdej sprzedaży, czas sprzedaży (liczony od końca trade lock), filtry według sklepu i okresu oraz podsumowanie.
- **Strona Statystyki:** dla każdego sprzedanego przedmiotu: liczba sztuk, średni czas sprzedaży, średnia cena i koszt, średni i łączny zysk oraz marża. Filtruj według okresu i sklepu, a po kliknięciu wiersza zobaczysz historię przedmiotu.
- **Cofnij sprzedaż** z podglądem wpływu na saldo sklepu.

<p align="center">
  <img src="../assets/screenshots/sell-dialog.png" alt="Okno sprzedaży z ceną bez straty i kwotą netto" width="720">
</p>

<p align="center">
  <img src="../assets/screenshots/statistics.png" alt="Strona Statystyki z wynikami dla każdego przedmiotu" width="720">
</p>

### Kontrakty wymiany

- **Kontrakty:** złóż kontrakt ze skinów z magazynu i zobacz możliwe wyniki, z szansą i przewidywanym float każdego. Potrzeba 10 skinów albo 5 o rzadkości Tajne, by dostać nóż lub rękawice. Zapisz, co wypadło, z prawdziwym float: koszt użytych skinów przechodzi na nowy. Aplikacja ostrzega, gdy brelok lub Sticker Slab miałby przepaść, a zapis można cofnąć.
- **Przetestuj craft:** połącz skiny z magazynu i z katalogu i zobacz koszt, oczekiwaną wartość, szansę zysku oraz czy opłaca się to bardziej niż sprzedaż skinów. Ceny pochodzą z CSFloat (z Twoim kluczem) albo wpisujesz je samodzielnie. Magazyn, saldo i rzeczywisty zysk się nie zmieniają.
- **Propozycje:** najbardziej opłacalne crafty znalezione z tego, co masz, te, którym brakuje tylko cen, i prawie kompletne. To najlepsze znalezione kombinacje, a nie gwarancja.
- **Zapisane crafty:** zapisz craft pod nazwą i otwórz go później, przeliczony według aktualnych cen.

<p align="center">
  <img src="../assets/screenshots/trade-up-contract.png" alt="Strona Kontrakty wymiany z kompletnym kontraktem i możliwymi wynikami" width="720">
</p>

<p align="center">
  <img src="../assets/screenshots/craft-test.png" alt="Karta Przetestuj craft z oczekiwanym zyskiem i możliwymi wynikami" width="720">
</p>

### Otwieranie skrzyń

- **Wszystko w jednym miejscu:** Twoje skrzynie, kapsuły, paczki i terminale, z kluczami z magazynu i przyciskiem otwierania każdego z nich.
- **Co może wypaść:** zawartość każdego z nich według katalogu, z oficjalnymi szansami Valve według rzadkości dla skrzyń otwieranych kluczem.
- **Historia i podsumowanie:** co zostało otwarte i zdobyte, ile kosztowało i co przepadło, z możliwością cofnięcia.

<p align="center">
  <img src="../assets/screenshots/case-openings.png" alt="Strona Otwieranie skrzyń z tym, co może wypaść ze skrzyni" width="720">
</p>

### Rzeczywisty zysk

- **Salda sklepów są wyliczane:** wpłaty, plus odblokowane sprzedaże, minus zakupy, minus wypłaty, plus korekty. Sprzedaże, które są jeszcze wstrzymane, pokazują się jako oczekujące, z datami odblokowania.
- **Zweryfikuj saldo:** wpisz saldo pokazane na stronie sklepu, zobacz różnicę i, jeśli potwierdzisz, zapisz korektę z notatką.
- **Wpłaty i wypłaty:** zapisuj, ile wpłacono i ile wypłacono, z prowizją każdej wypłaty.
- **Równanie:** strona **Rzeczywisty zysk** pokazuje, z czego składa się wynik (otrzymane wypłaty, plus to, co dostępne i oczekujące w sklepach, plus magazyn według kosztu, minus łączna kwota wpłat). Magazyn dzieli się na **Magazyn na sprzedaż (koszt)** i **Magazyn w holdingu (koszt)**. Wszystko jest liczone w dolarach amerykańskich.

<p align="center">
  <img src="../assets/screenshots/real-profit.png" alt="Strona Rzeczywisty zysk z równaniem i saldami sklepów" width="720">
</p>

### Wartość rynkowa (opcjonalnie)

- Z kluczem API CSFloat aplikacja przy otwarciu pobiera cenę referencyjną CSFloat Twoich przedmiotów (najwyżej co 15 minut) i pokazuje **wartość rynkową** oraz **niezrealizowany zysk/stratę** w ekwipunku, w karcie **Holding** i na stronie **Rzeczywisty zysk**.
- To tylko **oszacowanie** i **nie wchodzi do rzeczywistego zysku**: nie zmienia ani ceny bez straty, ani kosztu magazynu.

<p align="center">
  <img src="../assets/screenshots/holding.png" alt="Karta Holding z wartością rynkową każdego przedmiotu" width="720">
</p>

### Import z CSFloat (opcjonalnie)

- W **Ustawienia → Integracje** wklej swój klucz API CSFloat (zostaje na tym komputerze i nie trafia do kopii zapasowych) i użyj **Importuj teraz**. Aplikacja pobierze Twoje zakupy, sprzedaże, wpłaty i wypłaty.
- To, czego aplikacja nie może przypisać z pewnością, trafia do **Importy → Do sprawdzenia**, gdzie każdy wpis powiążesz, utworzysz, zachowasz lub zignorujesz. **Pełne skanowanie** czyta całą historię od nowa, niczego nie dublując, a **Cofnij import** wycofuje partię.
- Możesz włączyć **Importuj przy otwarciu aplikacji**.

<p align="center">
  <img src="../assets/screenshots/imports.png" alt="Strona Importy z kartą Do sprawdzenia" width="720">
</p>

### Sklepy

- Twórz sklepy, z których korzystasz, w dowolnej z **42 walut**, każdy z własną prowizją od sprzedaży (procent, minimum i opłata stała, odejmowana od ceny lub do niej doliczana), zaokrąglaniem, opłatami za wypłatę i okresem wstrzymania salda po sprzedaży.
- **Sprzedaję w tym sklepie** określa, gdzie pojawia się cena bez straty każdego przedmiotu. Przy nowej instalacji sprzedaje tylko CSFloat; Steam i CSMoney są dodane jako sklepy tylko do zakupów.

<p align="center">
  <img src="../assets/screenshots/stores.png" alt="Strona Sklepy z kartami sklepów" width="720">
</p>

### Języki, waluty i ustawienia

- **13 języków:** English, Português (Brasil), Español, Français, Italiano, Deutsch, Polski, Türkçe, Русский, Українська, 日本語, 简体中文 i 한국어. Nazwy przedmiotów też pojawiają się w Twoim języku (zapisywana jest nazwa angielska). Angielski i portugalski zostały napisane ręcznie; pozostałe 11 przetłumaczono przy pomocy AI i mogą zawierać błędy.
- **Waluta przeliczeniowa:** Twoje saldo i zysk są zawsze liczone w dolarach amerykańskich, a dla wartości oznaczonych „≈” wybierasz jedną z 42 walut. Nowa instalacja zaczyna w dolarach amerykańskich, bez wartości „≈”.
- **Kursy walut:** wpisz kurs dowolnej waluty albo użyj **Aktualizuj kurs**. Kurs automatyczny pochodzi z AwesomeAPI (czas rzeczywisty), a dla reala brazylijskiego możesz wybrać zamiast niego PTAX banku centralnego. Pozostałe waluty aktualizuje AwesomeAPI tam, gdzie je obsługuje, albo wpisujesz je ręcznie.
- **Jasny i ciemny motyw**, obsługa z klawiatury i układ dostosowujący się do małych okien.
- **Kopia zapasowa**, **automatyczne aktualizacje** i folder danych są opisane niżej.

<p align="center">
  <img src="../assets/screenshots/settings.png" alt="Strona Ustawienia z językiem i walutą przeliczeniową" width="720">
</p>

<a id="screens"></a>

## Zrzuty ekranu

Zrzuty ekranu są po angielsku; aplikacja jest w Twoim języku.

<table>
  <tr>
    <td><img src="../assets/screenshots/hero-inventory-dark.png" alt="Ekwipunek, ciemny motyw" width="420"><br><sub>Ekwipunek (ciemny motyw)</sub></td>
    <td><img src="../assets/screenshots/hero-inventory-light.png" alt="Ekwipunek, jasny motyw" width="420"><br><sub>Ekwipunek (jasny motyw)</sub></td>
  </tr>
  <tr>
    <td><img src="../assets/screenshots/inventory-individual.png" alt="Widok pojedynczy ekwipunku" width="420"><br><sub>Widok pojedynczy z float, pattern i trade lock</sub></td>
    <td><img src="../assets/screenshots/item-form.png" alt="Formularz przedmiotu" width="420"><br><sub>Dodawanie przedmiotu z katalogu</sub></td>
  </tr>
  <tr>
    <td><img src="../assets/screenshots/sell-dialog.png" alt="Okno sprzedaży" width="420"><br><sub>Sprzedaż: cena bez straty i kwota netto</sub></td>
    <td><img src="../assets/screenshots/sales.png" alt="Strona Sprzedaże" width="420"><br><sub>Sprzedaże i czas sprzedaży</sub></td>
  </tr>
  <tr>
    <td><img src="../assets/screenshots/real-profit.png" alt="Strona Rzeczywisty zysk" width="420"><br><sub>Rzeczywisty zysk i salda sklepów</sub></td>
    <td><img src="../assets/screenshots/holding.png" alt="Karta Holding" width="420"><br><sub>Holding i wartość rynkowa</sub></td>
  </tr>
  <tr>
    <td><img src="../assets/screenshots/stores.png" alt="Strona Sklepy" width="420"><br><sub>Sklepy, prowizje i waluty</sub></td>
    <td><img src="../assets/screenshots/imports.png" alt="Strona Importy" width="420"><br><sub>Import z CSFloat</sub></td>
  </tr>
  <tr>
    <td><img src="../assets/screenshots/settings.png" alt="Strona Ustawienia" width="420"><br><sub>Język, waluta przeliczeniowa i ustawienia</sub></td>
    <td><img src="../assets/screenshots/small-window-ja.png" alt="Małe okno po japońsku" width="420"><br><sub>Małe okno, po japońsku</sub></td>
  </tr>
  <tr>
    <td><img src="../assets/screenshots/statistics.png" alt="Statystyki przedmiotów" width="420"><br><sub>Statystyki przedmiotów</sub></td>
    <td><img src="../assets/screenshots/trade-up-contract.png" alt="Kontrakty wymiany" width="420"><br><sub>Kontrakty wymiany</sub></td>
  </tr>
  <tr>
    <td><img src="../assets/screenshots/craft-test.png" alt="Testowanie craftu" width="420"><br><sub>Testowanie craftu</sub></td>
    <td><img src="../assets/screenshots/case-openings.png" alt="Otwieranie skrzyń" width="420"><br><sub>Otwieranie skrzyń</sub></td>
  </tr>
</table>

<a id="install"></a>

## Instalacja

Są dwa sposoby. Twoje dane są w obu takie same.

### Opcja 1: aplikacja dla Windows (zalecana)

Nie trzeba nic więcej instalować.

1. Otwórz stronę najnowszej wersji: <https://github.com/GregoryCardoso/skins-manager/releases/latest>
2. W sekcji **Assets** pobierz **jeden** z tych plików:

   | Plik | Dla kogo |
   | --- | --- |
   | `SkinsManager-Setup-<wersja>.exe` | **Instalator (zalecany).** Instaluje aplikację, tworzy skróty na pulpicie i w menu Start oraz sam się aktualizuje (zawsze wcześniej pytając). Nie wymaga hasła administratora. |
   | `SkinsManager-Portable-<wersja>.exe` | **Wersja przenośna.** Niczego nie instaluje: wystarczy dwukrotnie kliknąć plik. Otwiera się trochę dłużej i sama się nie aktualizuje; tylko informuje, gdy pojawi się nowa wersja. |

   Pozostałe pliki na tej stronie (`latest.yml` i `.blockmap`) są używane przez automatyczne aktualizacje. Nie są Ci potrzebne.
3. Kliknij dwukrotnie pobrany plik.
4. **Jeśli pojawi się komunikat „System Windows ochronił ten komputer” (Windows protected your PC):** kliknij **Więcej informacji**, a następnie **Uruchom mimo to**.
   To ostrzeżenie pojawia się dlatego, że aplikacja nie ma płatnego podpisu cyfrowego, a nie dlatego, że zawiera wirusa. Może wracać przy każdej nowej wersji.
   Pobieraj aplikację **tylko** z oficjalnej strony powyżej, nigdy z innych witryn.

### Opcja 2: w przeglądarce, z kodu źródłowego

Dla tych, którzy wolą korzystać z aplikacji w karcie przeglądarki.

1. Zainstaluj **Node.js**, wersja **LTS**, z <https://nodejs.org> (wystarczy przejść instalator z opcjami domyślnymi).
2. Na stronie najnowszej wersji (<https://github.com/GregoryCardoso/skins-manager/releases/latest>) w sekcji **Assets** pobierz **Source code (zip)**.
3. Kliknij pobrany plik prawym przyciskiem myszy i wybierz **Wyodrębnij wszystko…**. Wybierz trwały folder (na przykład `Dokumenty`).
4. Otwórz rozpakowany folder i kliknij dwukrotnie **`start-app.bat`**.
   - Za pierwszym razem pobierze to, czego potrzebuje, i skonfiguruje aplikację. Wymaga to internetu i może potrwać kilka minut.
   - Potem aplikacja otworzy się sama w przeglądarce pod adresem `http://localhost:3001`.
5. Aby zamknąć aplikację, zamknij czarne okno `start-app.bat`.

> Nie otwieraj aplikacji dla Windows i `start-app.bat` jednocześnie: oba używają tych samych danych i tylko jedno z nich może być otwarte.

<a id="updates"></a>

## Aktualizacje

Swoją wersję zobaczysz w **Ustawienia → O aplikacji**.

- **Instalator:** kilka sekund po otwarciu aplikacja sprawdza, czy jest nowa wersja. Możesz też sprawdzić przyciskiem **Sprawdź aktualizacje** w **Ustawienia → O aplikacji**. Jeśli jest aktualizacja, okno pokazuje, co się zmieniło:
  1. **Pobierz i zainstaluj** lub **Nie teraz** (po „Nie teraz” aplikacja zapyta ponownie przy następnym otwarciu). Podczas pobierania **Korzystaj dalej z aplikacji** ukrywa okno, a postęp zostaje na pasku zadań;
  2. po pobraniu: **Uruchom ponownie i zainstaluj** lub **Zainstaluj przy zamykaniu aplikacji**.
     Jeśli zamkniesz okno, nic nie wybierając, nic się nie zainstaluje: aktualizacja zostanie zaproponowana ponownie przy następnym otwarciu aplikacji (pobrany już plik jest używany ponownie). Aby znów zobaczyć okno, użyj **Sprawdź aktualizacje**.

  Bez Twojej odpowiedzi nic nie jest pobierane ani instalowane, a Twoje dane zostają zachowane.
- **Przenośna:** aplikacja informuje o nowej wersji, a przycisk **Otwórz stronę pobierania** prowadzi na właściwą stronę. Pobierz nowy plik i używaj go zamiast starego.
- **W przeglądarce:** aplikacja nie sprawdza nowych wersji. Pobierz **Source code (zip)** nowej wersji, rozpakuj go do nowego folderu i użyj jego `start-app.bat`. Twoje dane zostają w `%APPDATA%\SkinsManager`; stary folder możesz potem usunąć.

<a id="data"></a>

## Twoje dane i kopia zapasowa

- Zostają **tylko na Twoim komputerze**. Nic nie jest nikomu wysyłane. Do internetu wychodzi tylko to, o co poprosisz w aplikacji: katalog przedmiotów i jego obrazki, kursy walut, funkcje CSFloat (z Twoim własnym kluczem) i sprawdzanie aktualizacji.
- Folder to `%APPDATA%\SkinsManager` (zwykle `C:\Users\<Twój użytkownik>\AppData\Roaming\SkinsManager`). Instalator, wersja przenośna i `start-app.bat` używają dokładnie tego folderu.
- **Tworzenie kopii:** w **Ustawienia → Kopia zapasowa** kliknij **Eksportuj kopię zapasową**. Trzymaj plik w bezpiecznym miejscu (na przykład na pendrivie lub w chmurze) i nikomu go nie przekazuj: zawiera wszystkie Twoje dane.
- **Przywracanie:** w **Ustawienia → Kopia zapasowa** kliknij **Importuj kopię zapasową** i wybierz plik. Aplikacja pokaże podgląd (datę, wersję danych oraz ile zawiera przedmiotów, sprzedaży, sklepów, wpłat i wypłat), a Twoje dane zostaną zastąpione dopiero po kliknięciu **Zastąp moje dane**. Wcześniej aplikacja robi kopię Twoich bieżących danych.
- Aplikacja robi też automatyczne kopie przed importem kopii zapasowej i przed aktualizacją Twoich danych do nowej wersji oraz zachowuje po 10 najnowszych z każdego rodzaju. Przycisk **Otwórz folder** w **Ustawienia → Kopia zapasowa** pokazuje, gdzie są.
- **Odinstalowanie nie usuwa Twoich danych.** Jeśli zainstalujesz ponownie, wszystko nadal tam będzie. Aby usunąć wszystko na stałe, usuń folder `%APPDATA%\SkinsManager` (najpierw zrób kopię zapasową, jeśli chcesz coś zachować).

<a id="feedback"></a>

## Sugestie i problemy

Jeśli znajdziesz błąd, błąd w tłumaczeniu albo masz pomysł, utwórz **Issue**: <https://github.com/GregoryCardoso/skins-manager/issues> (są gotowe formularze po portugalsku i angielsku).
Nie dołączaj pliku kopii zapasowej, bo zawiera Twoje dane osobowe.
Pull requesty nie są obecnie przyjmowane.

<a id="development"></a>

## Tryb programisty

<details>
<summary>Dla tych, którzy chcą uruchamiać i zmieniać kod</summary>

Wymagania: Windows, **Node.js 20 lub nowszy** i PowerShell. W PowerShell używaj `npm.cmd` zamiast `npm`, jeśli skrypty są zablokowane.

```powershell
npm.cmd run install:all     # instaluje zależności roota, backendu i frontendu
npm.cmd run dev             # frontend na http://localhost:3000 i API na http://localhost:3001
```

- **Przykładowa baza danych:** `npm.cmd run seed:dev` tworzy jednorazową bazę z fikcyjnymi danymi w `backend\data\inventory.dev.sqlite`, a `npm.cmd run dev:demo` uruchamia z nią aplikację. Twoja prawdziwa baza nigdy nie jest przy tym otwierana.
- **Aplikacja desktopowa (Electron):** raz `npm.cmd run desktop:install`, potem `npm.cmd run desktop:dev`. `npm.cmd run desktop:dist` tworzy instalatory.
- **Testy:** `npm.cmd run test:all` uruchamia zestawy backendu (Jest i Supertest), frontendu (Vitest) i desktopu (Jest).
- **Konfiguracja:** zmienne w `backend\.env.example` służą tylko do programowania i testów (na przykład `DB_PATH` wskazuje inną bazę). Zwykli użytkownicy nigdy ich nie edytują: ustawienia osobiste są w aplikacji.

</details>

<a id="architecture"></a>

## Architektura

<details>
<summary>Jak zbudowana jest aplikacja</summary>

```mermaid
flowchart LR
  UI["Okno Electron lub przeglądarka"] --> FE["Frontend Next.js (eksport statyczny)"]
  FE -->|"REST / JSON"| API["API Express"]
  API --> R["Routes"] --> MW["Middlewares"] --> C["Controllers"] --> S["Services"] --> M["Models"]
  M --> DB[("SQLite w %APPDATA%\SkinsManager")]
  S --> CAT["CSGO-API: katalog i obrazki"]
  S --> CSF["CSFloat: import i wartość rynkowa (Twój klucz)"]
  S --> FX["AwesomeAPI i PTAX: kursy walut"]
  UI --> GH["GitHub Releases: aktualizacje"]
```

- **Backend:** Node.js i Express, warstwowo: Routes, Middlewares, Controllers (cienkie), Services (cała logika biznesowa, głównie czyste funkcje, które dostają bieżący czas jako parametr) i Models (tylko SQL).
- **Baza danych:** SQLite przez `better-sqlite3`, z wersjonowanymi migracjami. Aktualizacja aplikacji nigdy nie usuwa ani nie uszkadza danych, a przed każdą migracją powstaje kopia zapasowa.
- **Frontend:** Next.js (App Router, TypeScript) z `output: 'export'`: strony statyczne, bez renderowania po stronie serwera. Cała logika jest w backendzie, a ekrany odświeżają się same, gdy dane się zmieniają.
- **Desktop:** Electron z electron-builder (instalator i wersja przenośna) i electron-updater (GitHub Releases). Używa wolnego portu od 3001 do 3010.
- **Bezpieczeństwo lokalne:** API przyjmuje tylko żądania, w których `Host` to `localhost` lub `127.0.0.1`, a każda trasa zmieniająca dane wymaga `Content-Type: application/json`, aby chronić Cię przed innymi stronami otwartymi w przeglądarce.
- Pieniądze są przechowywane w całych centach, daty w ISO 8601 (UTC).

</details>

<a id="credits"></a>

## Podziękowania

Katalog przedmiotów i obrazki pochodzą z [CSGO-API](https://github.com/ByMykel/CSGO-API), autorstwa ByMykel.
Ten projekt nie ma żadnego związku z Valve.

<a id="license"></a>

## Licencja

Aplikacja jest **darmowa do użytku osobistego**. Kod należy do autora: **wszelkie prawa zastrzeżone**.
