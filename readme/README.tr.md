[Deutsch](README.de.md) · [English](../README.md) · [Español](README.es.md) · [Français](README.fr.md) · [Italiano](README.it.md) · [Polski](README.pl.md) · [Português (Brasil)](README.pt-BR.md) · **Türkçe** · [Русский](README.ru.md) · [Українська](README.uk.md) · [日本語](README.ja.md) · [简体中文](README.zh-CN.md) · [한국어](README.ko.md)

> Bu çeviri yapay zekâ ile hazırlandı ve hata içerebilir. Bir hata bulursanız lütfen [Issues](https://github.com/GregoryCardoso/skins-manager/issues) sayfasından bildirin.

<p align="center">
  <img src="../desktop/build/logo.svg" alt="Skins Manager logosu" width="120">
</p>

<h1 align="center">Skins Manager</h1>

<p align="center">
  CS2 skin'lerinizi kontrol altında tutun: ne kadar ödediğinizi, zarar etmeden satabileceğiniz en düşük fiyatı ve çok uzun süredir bekleyenleri.
</p>

<p align="center">
  <img src="https://img.shields.io/github/v/release/GregoryCardoso/skins-manager?label=s%C3%BCr%C3%BCm&color=0d6e62" alt="Son sürüm">
  <img src="https://img.shields.io/badge/platform-Windows-0d6e62" alt="Platform: Windows">
  <img src="https://img.shields.io/badge/diller-13-0d6e62" alt="13 dil">
</p>

<p align="center">
  <a href="https://github.com/GregoryCardoso/skins-manager/releases/latest"><img src="https://img.shields.io/badge/Windows_i%C3%A7in_indir-0d6e62?style=for-the-badge" alt="Windows için indir"></a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/screenshots/hero-inventory-dark.png">
    <img src="../assets/screenshots/hero-inventory-light.png" alt="Skins Manager envanteri, eşyalara göre gruplanmış" width="900">
  </picture>
</p>

<a id="contents"></a>

## İçindekiler

- [Nedir](#about)
- [Özellikler](#features)
- [Ekran görüntüleri](#screens)
- [Kurulum](#install)
- [Güncellemeler](#updates)
- [Verileriniz ve yedek](#data)
- [Öneriler ve sorunlar](#feedback)
- [Geliştirme modu](#development)
- [Mimari](#architecture)
- [Teşekkürler](#credits)
- [Lisans](#license)

<a id="about"></a>

## Nedir

Skins Manager, CS2 envanterinizi yönetmek için **yerel bir uygulamadır**: her eşya için ne kadar ödediğinizi kaydeder, zarar etmeden satabileceğiniz en düşük fiyatı gösterir ve satılmayanları işaret eder. Ayrıca mağazalarınızın bakiyelerini ve gerçek kârınızı da tutar.

- Verileriniz **yalnızca bilgisayarınızda**, size ait bir veritabanında kalır. Sunucu da yok, giriş de yok.
- Kişisel kullanım için ücretsizdir ve her kurulum kişiseldir.
- Valve ile bağlantısı yoktur ve Steam hesabınıza dokunmaz.

<a id="features"></a>

## Özellikler

<!-- demo.gif: the animated demo goes here (assets/screenshots/demo.gif) once the file exists. -->

### Envanter

- **Resimli eşya kataloğu:** her şeyi elle yazmak yerine her eşyayı adı ve resmiyle bir listeden seçin. Katalog uygulamayla birlikte gelir ve **Ayarlar** bölümünden güncellenebilir. Rozetler, operasyon ve turnuva biletleri ile Major öne çıkan an anahtarlıkları da katalogdadır.
- **Float, pattern ve faz:** her skin'in ayrıntılarını, Doppler ve Gamma Doppler fazı dahil, kaydedin. **Hediye** olarak aldığınız (ücretsiz) eşyaların maliyeti sıfırdır.
- **Başabaş fiyatı:** sattığınız her mağaza için uygulama, o mağazanın ücretinden sonra yine de maliyetinizi karşılayan en düşük fiyatı hesaplar.
- **Trade lock:** hangi eşyaların hâlâ kilitli olduğunu ve ne zaman açılacağını görün.
- **Devir:** satıştaki her eşya *Yeni*, *Hareketli* veya *Takılı* olarak işaretlenir; sınırları **Ayarlar → Devir sınırları** bölümünden siz belirlersiniz. Yalnızca takılı eşyaları gösterebilirsiniz.
- **İki görünüm:** **Gruplu** (eşya başına tek satır; adet, ortalama maliyet ve toplam maliyetle; her birimi görmek için satırı açın) veya **Tekli**. **Satışta** ve **Holding** sekmeleri, sattığınız şeylerle bilerek tuttuklarınızı ayırır (**Holding'e taşı** ve **Satışa geri koy**; bir eşya satışa geri konunca gün sayımı yeniden başlar).
- **Arama, filtreler ve toplu seçim:** ada göre arayın, duruma ve kategoriye göre filtreleyin, yaşa göre sıralayın ve birkaç birimi aynı anda Holding'e taşıyın.

<p align="center">
  <img src="../assets/screenshots/inventory-individual.png" alt="Float, pattern, bileşenler ve trade lock gösteren açılmış bir envanter satırı" width="720">
</p>

### Bileşenler ve dönüşümler

- **Sticker'lar ve anahtarlık:** her silah için en fazla 5 sticker ile bir anahtarlık veya Sticker Slab, her ajan için en fazla 3 yama kaydedin.
- **Stoktan uygula:** zaten sahip olduğunuz bir eşyayı (sticker, anahtarlık veya yama) başka bir eşyada kullanın; maliyeti eşyaya geçer, gerçek kâr ve bakiyeler değişmez. Geri alabilirsiniz.
- **Anahtarlığı/slab'ı ayır:** bir anahtarlığı veya slab'ı yeniden kendi birimi yapın; maliyet ikisi arasında bölünür.
- **Kasa, kapsül, paket veya terminal aç:** açtığınız şeyin (ve kasanın anahtarının) maliyeti, elde ettiğiniz eşyaya geçer. Bir terminalin eşyası Steam mağazanızdan satın alınabilir veya zarar olarak kaydedilebilir.
- **Souvenir'e dönüştür:** stoktaki Normal bir skin Souvenir olur. Jetonlar için ödediğiniz tutar maliyetine eklenir, eski sticker'lar çıkar ve altın olanları kaydedersiniz. Geri alabilirsiniz.
- **Sticker Slab'e mühürle:** stoktaki bir sticker'ı Sticker Slab yapın; boş slab'ın fiyatı maliyete eklenir. Ardından **Stoktan uygula** ile bir silaha asın. Geri alabilirsiniz.
- **Sticker Slab'den çıkar:** stoktaki bir slab'ı kırın; sticker, slab'ın tüm maliyetiyle geri döner. Geri alabilirsiniz.

<p align="center">
  <img src="../assets/screenshots/item-form.png" alt="Katalog araması ve uygulanmış sticker'larla eşya formu" width="720">
</p>

### Satış ve Satışlar

- Eşyayı mağazalarınızdan herhangi birinde **satın**: uygulama başabaş fiyatını ve ne kadar alacağınızı gösterir, kârı kaydeder.
- **Satışlar sayfası:** satış başına kâr, satılma süresi (trade lock bitişinden itibaren sayılır), mağazaya ve döneme göre filtreler ve bir özet.
- **İstatistikler sayfası:** satılan her eşya için adet, ortalama satılma süresi, ortalama fiyat ve maliyet, ortalama ve toplam kâr ile marj. Döneme ve mağazaya göre filtreleyin; eşyanın geçmişini görmek için bir satıra tıklayın.
- **Satışı geri al**, mağaza bakiyesine etkisinin önizlemesiyle.

<p align="center">
  <img src="../assets/screenshots/sell-dialog.png" alt="Başabaş fiyatı ve net tutarla satış penceresi" width="720">
</p>

<p align="center">
  <img src="../assets/screenshots/statistics.png" alt="Eşya bazında sonuçlarla İstatistikler sayfası" width="720">
</p>

### Takas sözleşmeleri

- **Sözleşmeler:** stokunuzdaki skin'lerle bir sözleşme kurun; olası sonuçları, her birinin şansını ve tahmini float değerini görün. 10 skin gerekir; bıçak veya eldiven için Gizli nadirlikte 5 skin. Çıkanı gerçek float değeriyle kaydedin: kullanılan skin'lerin maliyeti yenisine geçer. Bir anahtarlık veya Sticker Slab kaybolacaksa uygulama uyarır; kaydı geri alabilirsiniz.
- **Craft dene:** stokunuzdaki ve katalogdaki skin'leri karıştırın; maliyeti, beklenen değeri, kâr şansını ve skin'leri satmaktan daha iyi olup olmadığını görün. Fiyatlar CSFloat'tan gelir (anahtarınızla) veya siz yazarsınız. Stok, bakiye ve gerçek kâr değişmez.
- **Öneriler:** elinizdekilerle bulunan en avantajlı craft'lar, yalnızca fiyatı eksik olanlar ve neredeyse tamamlananlar. Bunlar bulunan en iyi kombinasyonlardır, garanti değildir.
- **Kayıtlı craft'lar:** bir craft'ı adla saklayın ve sonra güncel fiyatlarla yeniden hesaplanmış olarak açın.

<p align="center">
  <img src="../assets/screenshots/trade-up-contract.png" alt="Tamamlanmış bir sözleşme ve olası sonuçlarıyla Takas sözleşmeleri sayfası" width="720">
</p>

<p align="center">
  <img src="../assets/screenshots/craft-test.png" alt="Beklenen kâr ve olası sonuçlarla Craft dene sekmesi" width="720">
</p>

### Kasa açılışları

- **Hepsi tek yerde:** kasalarınız, kapsülleriniz, paketleriniz ve terminalleriniz; stoktaki anahtarlarınız ve her birini açma düğmesiyle birlikte.
- **Neler çıkabilir:** katalogdaki bilgilere göre her birinin içeriği; anahtarla açılan kasalarda Valve'in nadirliğe göre resmi şanslarıyla.
- **Geçmiş ve özet:** ne açıp ne elde ettiğiniz, ne kadar harcadığınız ve neyin kaybedildiği; geri alma seçeneğiyle.

<p align="center">
  <img src="../assets/screenshots/case-openings.png" alt="Bir kasadan nelerin çıkabileceğini gösteren Kasa açılışları sayfası" width="720">
</p>

### Gerçek kâr

- **Mağaza bakiyeleri hesaplanır:** para yatırmalar, artı serbest kalan satışlar, eksi alışlar, eksi çekimler, artı düzeltmeler. Hâlâ bekletilen satışlar, serbest kalma tarihleriyle birlikte bekleyen olarak görünür.
- **Bakiyeyi kontrol et:** mağazanın sitesinde görünen bakiyeyi girin, farkı görün ve onaylarsanız notlu bir düzeltme kaydedin.
- **Para yatırma ve çekimler:** ne yatırdığınızı ve ne çektiğinizi, her çekimin ücretiyle birlikte kaydedin.
- **Denklem:** **Gerçek kâr** sayfası sonucun nasıl oluştuğunu gösterir (alınan çekimler, artı mağazalarda kullanılabilir ve bekleyen tutar, artı maliyet üzerinden stok, eksi yatırılan toplam). Stok **Satıştaki stok (maliyet)** ve **Holding'deki stok (maliyet)** olarak ikiye ayrılır. Her şey ABD doları üzerinden hesaplanır.

<p align="center">
  <img src="../assets/screenshots/real-profit.png" alt="Denklem ve mağaza bakiyeleriyle Gerçek kâr sayfası" width="720">
</p>

### Piyasa değeri (isteğe bağlı)

- Bir CSFloat API anahtarıyla uygulama, açılırken eşyalarınızın CSFloat referans fiyatını alır (en fazla 15 dakikada bir) ve **piyasa değerini** ile **gerçekleşmemiş kâr/zararı** envanterde, **Holding** sekmesinde ve **Gerçek kâr** sayfasında gösterir.
- Bu yalnızca bir **tahmindir** ve **gerçek kârın parçası değildir**: başabaş fiyatını da stok maliyetini de değiştirmez.

<p align="center">
  <img src="../assets/screenshots/holding.png" alt="Her eşyanın piyasa değerini gösteren Holding sekmesi" width="720">
</p>

### CSFloat'tan içe aktarma (isteğe bağlı)

- **Ayarlar → Entegrasyonlar** bölümüne CSFloat API anahtarınızı yapıştırın (bu bilgisayarda kalır ve yedeklere dahil edilmez) ve **Şimdi içe aktar**'ı kullanın. Uygulama alışlarınızı, satışlarınızı, para yatırmalarınızı ve çekimlerinizi getirir.
- Uygulamanın kesin eşleştiremediği kayıtlar **İçe aktarmalar → İncelenecek** bölümüne düşer; orada her kaydı bağlar, oluşturur, tutar veya yok sayarsınız. **Tam tarama** tüm geçmişi yeniden okur, hiçbir şeyi çoğaltmaz; **İçe aktarmayı geri al** bir partiyi geri alır.
- **Uygulama açılırken içe aktar** seçeneğini açabilirsiniz.

<p align="center">
  <img src="../assets/screenshots/imports.png" alt="İncelenecek sekmesiyle İçe aktarmalar sayfası" width="720">
</p>

### Mağazalar

- Kullandığınız mağazaları **42 para biriminden** herhangi biriyle oluşturun; her birinin kendi satış ücreti (yüzde, asgari ve sabit ücret; fiyattan düşülen veya fiyata eklenen), yuvarlaması, çekim ücretleri ve satıştan sonra bakiyenin bekletilme süresi vardır.
- **Bu mağazada satıyorum**, her eşyanın başabaş fiyatının nerede görüneceğini belirler. Yeni bir kurulumda yalnızca CSFloat satış yapar; Steam ve CSMoney yalnızca alış mağazası olarak gelir.

<p align="center">
  <img src="../assets/screenshots/stores.png" alt="Mağaza kartlarıyla Mağazalar sayfası" width="720">
</p>

### Diller, para birimleri ve ayarlar

- **13 dil:** English, Português (Brasil), Español, Français, Italiano, Deutsch, Polski, Türkçe, Русский, Українська, 日本語, 简体中文 ve 한국어. Eşya adları da sizin dilinizde görünür (saklanan, İngilizce addır). İngilizce ve Portekizce elle yazıldı; diğer 11 dil yapay zekâ ile çevrildi ve hata içerebilir.
- **Dönüştürme para birimi:** bakiyeniz ve kârınız her zaman ABD doları ile hesaplanır; "≈" ile işaretlenen değerler için 42 para biriminden birini seçersiniz. Yeni bir kurulum ABD doları ile başlar, "≈" değerleri olmadan.
- **Döviz kurları:** herhangi bir para biriminin kurunu yazın veya **Kuru güncelle**'yi kullanın. Otomatik kur AwesomeAPI'den (gerçek zamanlı) gelir; Brezilya reali için bunun yerine merkez bankasının PTAX kurunu seçebilirsiniz. Diğer para birimlerini AwesomeAPI desteklediği yerde günceller, ya da siz yazarsınız.
- **Açık ve koyu tema**, klavyeyle gezinme ve küçük pencerelere uyum sağlayan bir düzen.
- **Yedek**, **otomatik güncellemeler** ve veri klasörü aşağıda anlatılır.

<p align="center">
  <img src="../assets/screenshots/settings.png" alt="Dil ve dönüştürme para birimiyle Ayarlar sayfası" width="720">
</p>

<a id="screens"></a>

## Ekran görüntüleri

Ekran görüntüleri İngilizcedir; uygulama sizin dilinizdedir.

<table>
  <tr>
    <td><img src="../assets/screenshots/hero-inventory-dark.png" alt="Envanter, koyu tema" width="420"><br><sub>Envanter (koyu tema)</sub></td>
    <td><img src="../assets/screenshots/hero-inventory-light.png" alt="Envanter, açık tema" width="420"><br><sub>Envanter (açık tema)</sub></td>
  </tr>
  <tr>
    <td><img src="../assets/screenshots/inventory-individual.png" alt="Envanterin tekli görünümü" width="420"><br><sub>Float, pattern ve trade lock ile tekli görünüm</sub></td>
    <td><img src="../assets/screenshots/item-form.png" alt="Eşya formu" width="420"><br><sub>Katalogdan eşya ekleme</sub></td>
  </tr>
  <tr>
    <td><img src="../assets/screenshots/sell-dialog.png" alt="Satış penceresi" width="420"><br><sub>Satış: başabaş fiyatı ve net tutar</sub></td>
    <td><img src="../assets/screenshots/sales.png" alt="Satışlar sayfası" width="420"><br><sub>Satışlar ve satılma süresi</sub></td>
  </tr>
  <tr>
    <td><img src="../assets/screenshots/real-profit.png" alt="Gerçek kâr sayfası" width="420"><br><sub>Gerçek kâr ve mağaza bakiyeleri</sub></td>
    <td><img src="../assets/screenshots/holding.png" alt="Holding sekmesi" width="420"><br><sub>Holding ve piyasa değeri</sub></td>
  </tr>
  <tr>
    <td><img src="../assets/screenshots/stores.png" alt="Mağazalar sayfası" width="420"><br><sub>Mağazalar, ücretler ve para birimleri</sub></td>
    <td><img src="../assets/screenshots/imports.png" alt="İçe aktarmalar sayfası" width="420"><br><sub>CSFloat'tan içe aktarma</sub></td>
  </tr>
  <tr>
    <td><img src="../assets/screenshots/settings.png" alt="Ayarlar sayfası" width="420"><br><sub>Dil, dönüştürme para birimi ve ayarlar</sub></td>
    <td><img src="../assets/screenshots/small-window-ja.png" alt="Japonca küçük pencere" width="420"><br><sub>Küçük bir pencere, Japonca</sub></td>
  </tr>
  <tr>
    <td><img src="../assets/screenshots/statistics.png" alt="Eşya bazında istatistikler" width="420"><br><sub>Eşya bazında istatistikler</sub></td>
    <td><img src="../assets/screenshots/trade-up-contract.png" alt="Takas sözleşmeleri" width="420"><br><sub>Takas sözleşmeleri</sub></td>
  </tr>
  <tr>
    <td><img src="../assets/screenshots/craft-test.png" alt="Craft deneme" width="420"><br><sub>Craft deneme</sub></td>
    <td><img src="../assets/screenshots/case-openings.png" alt="Kasa açılışları" width="420"><br><sub>Kasa açılışları</sub></td>
  </tr>
</table>

<a id="install"></a>

## Kurulum

İki yol vardır. Verileriniz ikisinde de aynıdır.

### Seçenek 1: Windows uygulaması (önerilir)

Başka bir şey kurmanız gerekmez.

1. Son sürüm sayfasını açın: <https://github.com/GregoryCardoso/skins-manager/releases/latest>
2. **Assets** altından şu dosyalardan **birini** indirin:

   | Dosya | Kimin için |
   | --- | --- |
   | `SkinsManager-Setup-<sürüm>.exe` | **Yükleyici (önerilir).** Uygulamayı kurar, masaüstünde ve Başlat menüsünde kısayollar oluşturur ve kendini günceller (her zaman önce sorar). Yönetici parolası istemez. |
   | `SkinsManager-Portable-<sürüm>.exe` | **Taşınabilir.** Hiçbir şey kurmaz: dosyaya çift tıklamanız yeterlidir. Açılması biraz daha uzun sürer ve kendini güncellemez; yalnızca yeni bir sürüm çıktığında sizi uyarır. |

   Bu sayfadaki diğer dosyalar (`latest.yml` ve `.blockmap`) otomatik güncellemeler tarafından kullanılır. Bunlara ihtiyacınız yok.
3. İndirdiğiniz dosyaya çift tıklayın.
4. **"Windows bilgisayarınızı korudu" (Windows protected your PC) görünürse:** **Daha fazla bilgi**'ye, ardından **Yine de çalıştır**'a tıklayın.
   Bu uyarı, uygulamanın ücretli bir dijital imzası olmadığı için çıkar; virüs içerdiği için değil. Her yeni sürümde tekrar çıkabilir.
   Uygulamayı **yalnızca** yukarıdaki resmî sayfadan indirin, başka sitelerden asla.

### Seçenek 2: tarayıcıda, koddan

Uygulamayı tarayıcı sekmesinde kullanmayı tercih edenler için.

1. <https://nodejs.org> adresinden **Node.js**'in **LTS** sürümünü kurun (kurulum sihirbazını varsayılan seçeneklerle ilerletmeniz yeterlidir).
2. Son sürüm sayfasında (<https://github.com/GregoryCardoso/skins-manager/releases/latest>) **Assets** altından **Source code (zip)** dosyasını indirin.
3. İndirdiğiniz dosyaya sağ tıklayın ve **Tümünü ayıkla…** seçeneğini seçin. Kalıcı bir klasör seçin (örneğin `Belgeler`).
4. Ayıkladığınız klasörü açın ve **`start-app.bat`** dosyasına çift tıklayın.
   - İlk seferde gereken her şeyi indirir ve uygulamayı hazırlar. İnternet gerekir ve birkaç dakika sürebilir.
   - Ardından uygulama tarayıcıda kendiliğinden, `http://localhost:3001` adresinde açılır.
5. Uygulamayı kapatmak için `start-app.bat` dosyasının siyah penceresini kapatın.

> Windows uygulamasını ve `start-app.bat` dosyasını aynı anda açmayın: ikisi de aynı verileri kullanır ve yalnızca biri açık olabilir.

<a id="updates"></a>

## Güncellemeler

Sürümünüzü **Ayarlar → Hakkında** bölümünde görürsünüz.

- **Yükleyici:** açıldıktan birkaç saniye sonra uygulama yeni bir sürüm olup olmadığına bakar. **Ayarlar → Hakkında** bölümündeki **Güncellemeleri kontrol et** düğmesiyle de kontrol edebilirsiniz. Varsa bir pencere nelerin değiştiğini gösterir:
  1. **İndir ve yükle** veya **Şimdi değil** ("Şimdi değil" derseniz uygulama bir sonraki açılışta tekrar sorar). İndirme sürerken **Uygulamayı kullanmaya devam et** pencereyi gizler ve ilerleme görev çubuğunda kalır;
  2. indirmeden sonra: **Yeniden başlat ve yükle** veya **Uygulama kapanırken yükle**.
     Hiçbir şey seçmeden pencereyi kapatırsanız hiçbir şey kurulmaz: güncelleme uygulamanın bir sonraki açılışında yeniden önerilir (zaten indirilmiş dosya yeniden kullanılır). Pencereyi tekrar görmek için **Güncellemeleri kontrol et**'i kullanın.

  Siz yanıt vermeden hiçbir şey indirilmez veya kurulmaz ve verileriniz korunur.
- **Taşınabilir:** uygulama yeni sürümü size bildirir ve **İndirme sayfasını aç** düğmesi sizi doğru sayfaya götürür. Yeni dosyayı indirin ve eskisinin yerine onu kullanın.
- **Tarayıcıda:** uygulama yeni sürümleri aramaz. Yeni sürümün **Source code (zip)** dosyasını indirin, yeni bir klasöre ayıklayın ve onun `start-app.bat` dosyasını kullanın. Verileriniz `%APPDATA%\SkinsManager` içinde kalır; eski klasörü sonra silebilirsiniz.

<a id="data"></a>

## Verileriniz ve yedek

- Yalnızca **bilgisayarınızda** kalırlar. Hiçbir şey kimseye gönderilmez. İnternete yalnızca sizin istediğiniz şeyler çıkar: eşya kataloğu ve resimleri, döviz kurları, CSFloat özellikleri (kendi anahtarınızla) ve güncelleme kontrolü.
- Klasör `%APPDATA%\SkinsManager` (genellikle `C:\Users\<kullanıcınız>\AppData\Roaming\SkinsManager`). Yükleyici, taşınabilir sürüm ve `start-app.bat` tam olarak bu klasörü kullanır.
- **Yedekleme:** **Ayarlar → Yedek** bölümünde **Yedeği dışa aktar**'a tıklayın. Dosyayı güvenli bir yerde saklayın (örneğin bir USB belleğe veya buluta) ve kimseyle paylaşmayın: tüm verilerinizi içerir.
- **Geri yükleme:** **Ayarlar → Yedek** bölümünde **Yedeği içe aktar**'a tıklayın ve dosyayı seçin. Uygulama bir önizleme gösterir (tarih, veri sürümü ve kaç eşya, satış, mağaza, para yatırma ve çekim içerdiği); verileriniz yalnızca **Verilerimi değiştir**'e tıkladığınızda değiştirilir. Bundan önce uygulama mevcut verilerinizin bir kopyasını alır.
- Uygulama ayrıca bir yedeği içe aktarmadan önce ve verilerinizi yeni bir sürüme güncellemeden önce otomatik kopyalar alır ve her türden en yeni 10 tanesini saklar. **Ayarlar → Yedek** bölümündeki **Klasörü aç** düğmesi bunların nerede olduğunu gösterir.
- **Kaldırmak verilerinizi silmez.** Yeniden kurarsanız her şey yerinde olur. Her şeyi kalıcı olarak silmek için `%APPDATA%\SkinsManager` klasörünü kaldırın (bir şeyi saklamak istiyorsanız önce yedek alın).

<a id="feedback"></a>

## Öneriler ve sorunlar

Bir hata, bir çeviri hatası mı buldunuz ya da bir fikriniz mi var? Bir **Issue** açın: <https://github.com/GregoryCardoso/skins-manager/issues> (Portekizce ve İngilizce hazır formlar vardır).
Yedek dosyanızı eklemeyin, çünkü kişisel verilerinizi içerir.
Pull request'ler şu anda kabul edilmiyor.

<a id="development"></a>

## Geliştirme modu

<details>
<summary>Kodu çalıştırmak ve değiştirmek isteyenler için</summary>

Gereksinimler: Windows, **Node.js 20 veya üstü** ve PowerShell. Betikler engelliyse PowerShell'de `npm` yerine `npm.cmd` kullanın.

```powershell
npm.cmd run install:all     # kök, backend ve frontend bağımlılıklarını kurar
npm.cmd run dev             # frontend http://localhost:3000 adresinde, API http://localhost:3001 adresinde
```

- **Örnek veritabanı:** `npm.cmd run seed:dev`, `backend\data\inventory.dev.sqlite` içinde uydurma verilerle tek kullanımlık bir veritabanı oluşturur; `npm.cmd run dev:demo` uygulamayı onunla başlatır. Gerçek veritabanınız bu sırada asla açılmaz.
- **Masaüstü uygulaması (Electron):** bir kez `npm.cmd run desktop:install`, sonra `npm.cmd run desktop:dev`. `npm.cmd run desktop:dist` yükleyicileri oluşturur.
- **Testler:** `npm.cmd run test:all`, backend (Jest ve Supertest), frontend (Vitest) ve desktop (Jest) takımlarını çalıştırır.
- **Yapılandırma:** `backend\.env.example` içindeki değişkenler yalnızca geliştirme ve testler içindir (örneğin `DB_PATH` başka bir veritabanını gösterir). Normal kullanıcılar bunları asla düzenlemez: kişisel ayarlar uygulamanın içindedir.

</details>

<a id="architecture"></a>

## Mimari

<details>
<summary>Uygulama nasıl kurulmuştur</summary>

```mermaid
flowchart LR
  UI["Electron penceresi veya tarayıcı"] --> FE["Next.js frontend (statik dışa aktarım)"]
  FE -->|"REST / JSON"| API["Express API"]
  API --> R["Routes"] --> MW["Middlewares"] --> C["Controllers"] --> S["Services"] --> M["Models"]
  M --> DB[("SQLite, %APPDATA%\SkinsManager içinde")]
  S --> CAT["CSGO-API: katalog ve resimler"]
  S --> CSF["CSFloat: içe aktarma ve piyasa değeri (sizin anahtarınız)"]
  S --> FX["AwesomeAPI ve PTAX: döviz kurları"]
  UI --> GH["GitHub Releases: güncellemeler"]
```

- **Backend:** Node.js ve Express, katmanlı: Routes, Middlewares, Controllers (ince), Services (tüm iş mantığı, çoğunlukla geçerli saati parametre olarak alan saf fonksiyonlar) ve Models (yalnızca SQL).
- **Veritabanı:** `better-sqlite3` ile SQLite, sürümlü migrasyonlarla. Uygulamayı güncellemek veriyi asla silmez veya bozmaz; her migrasyondan önce bir yedek alınır.
- **Frontend:** `output: 'export'` ile Next.js (App Router, TypeScript): statik sayfalar, sunucu tarafı oluşturma yok. Tüm mantık backend'dedir ve veriler değiştiğinde ekranlar kendiliğinden yenilenir.
- **Desktop:** electron-builder (yükleyici ve taşınabilir) ve electron-updater (GitHub Releases) ile Electron. 3001 ile 3010 arasında boş bir port kullanır.
- **Yerel güvenlik:** API yalnızca `Host` değeri `localhost` veya `127.0.0.1` olan istekleri kabul eder ve veri değiştiren her rota, sizi tarayıcıda açık diğer sayfalardan korumak için `Content-Type: application/json` ister.
- Para tam sent olarak, tarihler ISO 8601 (UTC) olarak saklanır.

</details>

<a id="credits"></a>

## Teşekkürler

Eşya kataloğu ve resimler, ByMykel'in [CSGO-API](https://github.com/ByMykel/CSGO-API) projesinden gelir.
Bu projenin Valve ile bir bağlantısı yoktur.

<a id="license"></a>

## Lisans

Uygulama **kişisel kullanım için ücretsizdir**. Kod yazara aittir: **tüm hakları saklıdır**.
