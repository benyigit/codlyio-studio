# Codlyio Studio

Codlyio Studio, yapay zekâ çalışanlarını tek bir çalışma alanında organize etmeyi hedefleyen bağımsız bir üründür. Ana sayfa ürünü tanıtır; `/office` rotası etkileşimli çalışma alanını açar. Office akışı yerel veya Vercel üzerindeki kimliği doğrulanmış model runtime ile çalışır: kullanıcı hedef verir, Manager plan hazırlar, kullanıcı planı çalıştırır ve her görev atanmış çalışanın model rotasında yürür. LyngL kaynak kodu veya görsel dosyaları kullanılmaz.

## Yerel olarak başlatma

- Node.js 22 veya üzeri gerekir.
- Terminalde proje klasöründe `npm install` komutunu bir kez çalıştırın.
- Terminalde proje klasöründen `npm start` komutunu çalıştırın.
- Tanıtım ana sayfasını `http://127.0.0.1:4321` adresinde, çalışma alanını `http://127.0.0.1:4321/office` adresinde açın.
- Supabase ile hesap ve cihazlar arası workspace eşitlemesini açmak için aşağıdaki **Supabase kurulumu** adımlarını tamamlayın. Ayarlar eklenmezse uygulama yerel modda çalışmaya devam eder.
- Employees sayfasından Manager ve kullanılacak çalışanlar için provider, model ID ve gerekirse API key tanımlayın.
- Ollama ve LM Studio için çalışan yerel OpenAI uyumlu sunucunun adresini ve model ID'sini girin.
- Office veya Manager sayfasında hedef girip planı gözden geçirin, ardından **Run team** seçin.
- Ofis sahnesini sürükleyerek orbit edin, tekerlekle ya da soldaki +/− düğmeleriyle yakınlaştırın. Her departmanın tek standart girişi vardır; ana giriş resepsiyonla belirginleştirilmiştir. Ahşap zeminler, oda işine uygun mobilya/dekor, koridor oturma ve bitkileri bulunur.
- Software Development odasının içinde yalnızca yazılım alanından girilen ayrı DevOps server odası ve rack sunucular vardır. Growth & Marketing alanı sosyal medya üretim seti, renkli zemin, ring light ve kamera ile ayrışır.
- Çalışanlar masalarından ara sıra odalarında kısa bir tur atar; kahve veya toplantı başlatılınca ilgili alana koridorlardan yürür.
- Bir çalışanın üzerine gelince adı, rolü, departmanı, durumu ve son görevi görünür; tıklayınca profili açılır.
- Çalışan profilindeki **Direct messages** kutusu konuşmayı görünür tutar ve kayıtlı model rotası varsa yanıtı o modele gönderir.
- **Coffee break** çalışanları kafeye gönderir.
- **Call meeting** ile konu ve katılımcıları seçin. Manager'a “toplantı ayarla” yazmak da 3D toplantıyı başlatır.
- Toplantı masasında Manager ile birlikte en fazla 6 ekip çalışanı yer alır; model rotası tanımlı çalışanlar sırayla katkı verir.

Ana site şablonu `marketing/render.mjs`, yazılar `marketing/journal.mjs`, etkileşimli örnekler `landing-data.js` içindedir. `npm run build`, Türkçe ve İngilizce HTML sayfalarını ve sitemap'i `dist/` içine üretir. `npm start` aynı sayfaları yerelde `/`, `/en` ve `/journal/...` adreslerinde sunar. HTML dosyalarını doğrudan açmak yerine yerel sunucuyu kullan; Studio, bulut modelleri için kendi API'sini ve cihazdaki modeller için yerel model sunucusunu kullanır.
3D sahne güncel bir WebGL destekli tarayıcı gerektirir.

## Vercel dağıtımı

`vercel.json`, statik arayüz ve Node.js API işlevlerini birlikte yayınlar; `npm run build` ile `/` tanıtım sayfası ile `/office` arayüzünü `dist/` içine hazırlar. Supabase Auth'ı web dağıtımında açmak için Vercel Project Settings → Environment Variables bölümünde `CODLY_SUPABASE_URL` ve `CODLY_SUPABASE_PUBLISHABLE_KEY` değişkenlerini Preview ve Production ortamlarına ekleyin. `/api/config` bu iki istemci ayarını uygulamaya verir.

`/api/health`, `/api/routes`, `/api/chat`, `/api/runs` ve `/api/worker` Vercel işlevleri olarak yayınlanır. Model ve rota istekleri Supabase oturumunu sunucuda doğrular, çalışma alanı üyeliğini kontrol eder. Bulutta resmi OpenAI, Anthropic, Gemini ve OpenRouter uç noktaları kullanılabilir. Studio ayrıca açık sekmeden aynı bilgisayardaki LM Studio ve Ollama sunucularına bağlanır. Özel uzak uç noktalar için yerel Studio runtime’ı kullanılabilir.

Bir çalışana model bağlamak için çalışan profilinde **Yapılandırma** sekmesini açın. Yönetici sohbetindeki **Yöneticiye model bağla** düğmesi de aynı ayara gider.

- **Bulut sağlayıcısı** için sağlayıcıyı seçip API anahtarınızı girin. **Hesabıma açık modelleri listele** ile bir model seçebilir veya model kimliğini kendiniz girebilirsiniz. Ardından bağlantıyı kaydedin. **Kaydedilen modeli test et** seçili modelden kısa bir yanıt ister. Sağlayıcı bu isteği kullanımınıza dahil edebilir.
- **LM Studio** için bir sohbet modeli yükleyip Developer bölümünden yerel sunucuyu başlatın ve CORS seçeneğini açın. **Ollama** için bir sohbet modeli indirin ve sunucuyu `OLLAMA_ORIGINS=https://studio.codlyio.com` ile başlatın. Studio'da sağlayıcıyı seçin, tarayıcı isterse yerel ağ erişimine izin verin, **Yerel modelleri listele** düğmesinden modeli seçip kaydedin. Cihazdaki sunucunun ve Studio sekmesinin çalışma boyunca açık kalması gerekir. Yerel sunucu kimlik doğrulaması kullanıyorsa token’ı yeni sekmede yeniden girin.

Bulut anahtarları sunucuda AES-256-GCM ile şifrelenir. `CODLY_MODEL_KEY_ENCRYPTION_KEY` için 32 rastgele baytın 64 karakterlik hex karşılığını yalnızca sunucu ortamında saklayın. Şifreleme anahtarının değişmesi mevcut kayıtların yeniden şifrelenmesini gerektirir. Oturum açıkken çalışan model bağlantıları, Supabase’in kullanıcıya ve çalışma alanına göre yetkilendirdiği veritabanı işlevlerini kullanabilir.

Sunucuda metin üretimi, kaynak araştırması ve HTML denetimi Supabase `workspace_background_jobs` kuyruğundan yürütülür. Her adım `workspace_runs` tablosuna kaydedilir. Studio'da **İş akışları** bölümünde sahip veya yönetici bir taslak oluşturup **Zamanlamayı başlat** ile etkinleştirebilir. Bunun için Yöneticiye kayıtlı bir bulut modeli gerekir. Günlük ve haftalık saatler seçilen saat diliminde hesaplanır. Sonuç, iş akışının son çalışma bağlantısından açılır. Acil durdurma etkin zamanlamaları duraklatır.

Codlyio üretim dağıtımında `CODLY_QUEUE_DISPATCH=database` kullanılır. Supabase'de `pg_cron` ve `pg_net`, tarih sıralı migration'lar ve Studio'da `CODLY_SUPABASE_URL`, `CODLY_SUPABASE_PUBLISHABLE_KEY`, `CODLY_MODEL_KEY_ENCRYPTION_KEY` gerekir. SQL gönderim adresi `https://studio.codlyio.com/api/worker` olarak tanımlıdır. Farklı bir dağıtım kendi worker adresini kullanmalıdır. Veritabanı tek kullanımlık biletle worker'ı uyandırır. Dakikalık kurtarma işi bekleyen kuyruğu denetler. Kesintide kullanıcı, tamamlanan adımları koruyarak işi sürdürebilir. Eski Vercel `waitUntil` yolu için hizmet anahtarı ve `CRON_SECRET` gerekir. Yerel modeller, Chrome denetimi ve bağlı uygulama onayları açık Studio oturumunda yürütülür.

`/api/audit`, Development sayfasındaki site QA denetimini sağlar. Oturum ve çalışma alanı üyeliği doğrulanır; yalnızca standart porttaki herkese açık HTTPS hostname'leri alınır. DNS yanıtları özel/yerel IP'lere karşı kontrol edilir ve istek doğrulanan genel IP'ye sabitlenir; her yönlendirme yeniden doğrulanır. İstek 12 saniyede ve gövde 1.5 MB'ta kesilir. Bu, alınan HTML'nin teknik kontrolüdür; tarayıcı etkileşim testi, giriş arkasındaki sayfalar ve ödeme akışı doğrulaması değildir.

## Yönetici, kaynak araştırması ve tarayıcı denetimi

Yönetici yeni planları bağlı modeli olan çalışanlara dağıtır. Yalnızca Yönetici bağlıysa adımları kendisi üstlenir. Kullanıcı plandaki görevleri ve sorumluları görüp çalıştırmayı onaylar. Görev türü, planla birlikte saklanır.

Kaynak araştırması bir ile üç herkese açık HTTPS sayfasını okuyup kaynak ve alım zamanıyla raporlar. Adres verilmeden web araması yapılabilmesi için sunucuda `BRAVE_SEARCH_API_KEY` tanımlanır. Plan, aratılacak ifadeyi gösterir. Arama kullanılamıyorsa adım kaynağı bekler. Kullanıcı **Kaynak adresleri** ile bağlantı ekleyip **Kalan adımları çalıştır** düğmesiyle devam edebilir.

Yerel Studio'da `npm start` çalıştırıp **Geliştirme → Chrome’da açılışı denetle** seçeneğini kullanın. Studio aynı cihazdaki Chrome/Chromium'u geçici, yalıtılmış bir oturumda açar. Kurulum özel bir konumdaysa `CODLY_CHROME_EXECUTABLE` ile çalıştırılabilir dosyanın yolunu verin. Tarayıcı sadece ilk sayfayı, aynı kökenden gelen sınırlı JS ve CSS dosyalarını yükler. Sonuç başlık, görünür metin, H1, bağlantı, düğme, form sayıları ve yükleme sırasında gözlenen JavaScript hatalarını içerir. Ödeme, giriş ve form gönderimi isteyen adımlarda kullanıcı, gerçekleştirdiği testin sonucunu kaydeder. Bu gözlemler çıktıda ayrıca etiketlenir.

## Bu dilimde çalışanlar

- Development sayfasında ve Manager'ın açık web sitesi QA görevlerinde oturum doğrulamalı canlı denetim: HTTPS yanıt kodu, title, meta description, H1, viewport, dil ve görsel alt metni kontrolleri; her bulguda kaynak URL ve alım zamanı bulunur, rapor JSON indirilebilir
- Three.js tabanlı 3D Office, çalışanların masa/kafe/toplantı alanlarına hareketi ve gerçek görev durumları
- Manager modelinden JSON iş planı alma ve çalışanlara atama
- Workspace onboarding profili, marka beyni, hedef pazar ve dil tercihlerini planlama, görev, DM ve toplantı model çağrılarına bağlama
- Kaydedilen workspace saat dilimini takvimde gösterme ve workflow formunun varsayılanı olarak kullanma
- Her çalışan için OpenAI uyumlu API, Anthropic, Google Gemini, OpenRouter, Ollama, LM Studio veya özel endpoint rotası
- Çalışan görünen adını değiştirme; görev atamaları sabit çalışan kimliğini korur
- Sıralı metin görevleri yürütme, sonuçları görme ve Manager'dan son rapor alma
- Meeting komutunda katılımcıların kendi model rotalarıyla söz alması ve Manager'ın toplantı notlarını özetlemesi
- Manuel ve ara sıra otomatik kahve molası sahne davranışı
- Görev, hedef ve Activity durumlarını tarayıcıda saklama
- Supabase Auth ile e-posta/şifre hesabı, workspace üyeliği, e-posta doğrulamalı davet ve üye bazlı RLS
- Supabase ayarı yoksa localStorage tabanlı yerel modda çalışmaya devam etme

## Supabase kurulumu

1. Supabase projesi oluşturun.
2. Authentication → URL Configuration bölümünde Site URL'yi `http://127.0.0.1:4321` yapın ve `http://127.0.0.1:4321/office` adresini Additional Redirect URLs listesine ekleyin. Üretim alan adını yayınlama aşamasında ekleyin.
3. Hedef Supabase projesine `supabase/migrations/` altındaki uygulanmamış SQL dosyalarını zaman damgası sırasıyla uygulayın. Dosyalar üyelik ve davetleri, çalışma kilitlerini, yetki denetimli çalışma alanı kayıtlarını, şifreli model rotalarını, arka plan işlerini, zamanlayıcıyı ve bütçe kayıtlarını kurar. Stripe kullanımı için ek ayarlar aşağıdadır.
4. Proje URL'sini ve **publishable key** değerini `.env.local` dosyasına yazın. Sunucu bu dosyayı başlangıçta okur; dosya Git tarafından yok sayılır. Bunlar tarayıcı uygulamasına sunulmak üzere tasarlanmış istemci ayarlarıdır:

   `.env.local`:

   ```dotenv
   CODLY_SUPABASE_URL=https://<project-ref>.supabase.co
   CODLY_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   ```

   Ardından `npm start` çalıştırın. İşletim sistemi ortam değişkenleri varsa `.env.local` değerlerinden önce gelir. `service_role` veya başka bir gizli sunucu anahtarını bu değişkenlere koymayın. Anahtarları kaynak koda eklemeyin.
5. Sayfayı yenileyip hesap oluşturun veya giriş yapın. İlk girişte bu tarayıcıdaki mevcut Office kaydı hesabın workspace'ine aktarılır; başka cihazda aynı hesapla girince bulut snapshot'ı yüklenir.

Eşitlenen kayıtta çalışan adları, model/endpoint tercihleri, görevler, hedefler, DM geçmişi ve workspace ayarları bulunur. Açık hesaplarda gelen değişiklikler Supabase Realtime ile ekrana yansır; sürüm numarası eski bir cihazın yeni veriyi sessizce ezmesini önler ve çakışmada yerel taslağı kullanıcıya özel kurtarma kaydında korur. “İki sürümü de koruyarak eşitle” eylemi uzaktaki veriyi korur, farklı yerel değişiklikleri yeni kurtarılan çalışma alanına kopyalar. Bulut model anahtarları şifreli sunucu kasasından kullanılır. Yerel model token’ı yeni sekmede tekrar girilir. Workspace menüsündeki **Invite teammate** daveti belirli bir e-posta adresine bağlar; davet yedi gün geçerlidir, tek sefer kabul edilir ve katılan kullanıcı yalnızca üye olduğu alanı görebilir. Sahip `admin` veya `member`, yöneticiler yalnızca `member` davet edebilir. Davet alıcısının aynı e-posta ile hesap açıp e-postasını doğrulaması gerekir.

Depolama için `workspace-store.js` arayüzü kullanılır; Supabase erişimi bu adapter içinde tutulur. Workspace verisi PostgreSQL `jsonb` snapshot'ında saklanır. Hetzner'a geçerken aynı tabloyu PostgreSQL üzerinde taşıyıp adapter'ı oturum doğrulayan kendi API'nize yönlendirebiliriz. Geliştirme sunucusu yalnızca localhost üzerinde dinler; canlı runtime Vercel API işlevlerinde çalışır.

## Veri ve güvenlik sınırı

- Bulut sağlayıcı anahtarları sunucudaki şifreli kasada, kimlik doğrulamalı yerel model token’ları sekme belleğinde tutulur. Model anahtarları çalışma alanı snapshot’ına yazılmaz.
- Supabase etkin değilse provider/model/endpoint ayarları, görev kayıtları ve DM geçmişleri tarayıcının `localStorage` alanında kalır. Supabase etkinse hassas anahtar alanları çıkarılmış workspace snapshot'ı kullanıcı hesabına eşitlenir; localStorage çevrimdışı önbellek görevi görür.
- Bulut provider seçildiğinde görev prompt'u, çalışan talimatları ve önceki ekip çıktıları seçilen provider'a gönderilir. İstek oturumu doğrulayan runtime üzerinden sağlayıcıya gider.
- Ollama/LM Studio seçildiğinde istek girilen model sunucusuna gider.
- Yerel model runtime’ı varsayılan olarak `127.0.0.1` üzerinde dinler. Üretim model çağrıları Vercel üzerinden doğrulanmış sağlayıcıya gider. Hesaplar çalışma alanına üyelik ve davet üzerinden erişir.
- Node runtime'ı ana bilgisayar üzerinde çalıştırın. Sandbox, dosya sistemi aracı ve shell aracı henüz yoktur. OAuth bağlantıları aşağıdaki Composio yapılandırmasıyla açılır; dış araçlar aşağıdaki onay akışıyla çalışır.

## Kullanım, bütçe ve ürün kapsamı

İçerik ekranında görev çıktısından yayın taslağı oluşturabilir, kampanya ile ilişkilendirebilir ve yerel saatle takvime ekleyebilirsiniz. Facebook için uygun sağlayıcı aracı ileri tarihli yayın kabul edebilir. Diğer kanallarda planlanan saat geldiğinde bağlı hesap üzerinden yayın işlemini hazırlayıp onaylayın. Yayın ve rapor sonuçları sağlayıcıdan alınan kayıtlara dayanır. Kullanılabilir araçlar hesaba, izinlere ve sağlayıcıya bağlıdır.

Yerel masaüstü/mobil paketler, yalıtılmış depoda kod derleme ve büyük dosyalar için nesne deposu geliştirme kapsamındadır.

Sahip veya yönetici günlük, haftalık ve işlem başına USD sınırı ayarlayabilir. Sınırlı çalışma alanlarında doğrudan OpenAI üzerinden desteklenen GPT-5.5, GPT-5.4 mini ve GPT-5.4 nano için giriş tokenları sayılır, çıkış üst sınırı veritabanında ayrılır ve uygun sağlayıcı yanıtıyla tutar güncellenir. Belirsiz sonuçta ayrılan tutar hesaba katılmaya devam eder. Cihazdaki yerel çıkarım ayrıca çalışır. Maliyeti sınırlandırılamayan diğer ücretli modeller, bağlı uygulama işlemleri ve otomatik web araması sınır etkinken bekler. Araştırmaya kendi URL'lerinizi verebilirsiniz. Kullanım ekranındaki ücretler desteklenen model fiyatlarına göre hesaplanır. Sağlayıcı faturası ayrı kaynaktır.

Üretim model çağrıları için `20261204023220_workspace_model_budgets.sql` uygulanmalı, sunucuda `CODLY_BUDGET_RPC_SECRET` tanımlanmalı ve bu değerin küçük harfli SHA-256 hex özeti `private.model_budget_runtime(singleton, secret_hash)` tablosunda `singleton = true` satırına kaydedilmelidir. Aynı gizli değerin aslına yalnızca sunucu erişmelidir.

## Composio kurulumu

Vercel Studio projesinin Production ortamına yalnızca sunucuda kullanılan `COMPOSIO_API_KEY` ekleyin ve yeniden dağıtın. Anahtarın kapsamı: Tools read, Session management read/write, Session tool execution write, Connected accounts read/write, Auth configs read, Toolkits read. Tarayıcıya veya kaynak koda koymayın.

`supabase/migrations/20261102012555_external_actions.sql` migrasyonunu uygulayın. İşlem kayıtları Supabase RLS ile kullanıcıya özeldir; API ayrıca çalışma alanı sahipliğini doğrular. Her müşterinin Composio kimliği sunucuda Supabase kullanıcı kimliği + çalışma alanından türetilir. Müşteriler Codlyio sahibinin bağlantılarını kullanmaz; Entegrasyonlar bölümünden kendi hesaplarına OAuth izni verir. OAuth token'ları istemciye dönmez.

Entegrasyonlar sayfası yönetilen OAuth desteğini ve proje yapılandırmalarını güncel Composio kataloğundan okur. Kendi TikTok veya Meta OAuth uygulamanız gibi özel yapılandırmalar için Composio'da sağlayıcının onaylarını ve yönlendirmelerini tamamlayın. Tek etkin özel OAuth yapılandırması otomatik seçilebilir. Birden çok yapılandırma varsa sunucuda `COMPOSIO_AUTH_CONFIGS` ile Codlyio için kullanılacak kimliği belirtin. Örnek değer `{"Meta Ads":"ac_...","TikTok":"ac_..."}`. TikTok Ads ayrı bir bağlantıdır. Pinterest, Bluesky ve Tumblr dahil her uygulamanın düğmesi o sırada doğrulanan kullanılabilirliğe göre açılır. Sosyal ağların yayın ve reklam izinleri sağlayıcının incelemesine bağlıdır.

Yönetici sohbetinde **Bağlı uygulamalarla işlem yap** seçeneğini açın, hedefi yazın ve ekip planını çalıştırın. Çalışan bağlantılar içinden uygun aracı bulur; araç, hesap ve tam parametrelerini onay kartında gösterir. **Onayla ve çalıştır** yalnızca bu kayıtlı işlemi yürütür. Sonraki araç işlemi yeniden onay bekler. Sonuçlar görev kartında ve Onaylar sayfasında görülebilir. DM konuşmaları metin yanıtlarıdır; araç akışı Yönetici planlarından başlar.

İşlem önerileri sunucu anahtarıyla imzalanır ve sonradan değiştirilemez. Eşzamanlı iki onay tek çağrı yapar. Zaman aşımı veya kesin olmayan sonuç otomatik tekrarlanmaz; bağlı uygulamada kontrol gerektirir. Her görev en fazla 8 adım yürütür. Acil durdurma yeni işlemleri engeller; sağlayıcıya gönderilmiş işlem geri alınamaz. API anahtarı değişince bekleyen öneriler iptal edilip yeniden hazırlanmalıdır. Model anahtarları mevcut BYOK akışındadır; Composio anahtarının eklenmesi model sağlayıcı anahtarını sağlamaz.

Resmi API: [Sessions](https://docs.composio.dev/docs/configuring-sessions), [araç arama](https://docs.composio.dev/reference/api-reference/tool-router/postToolRouterSessionBySessionIdSearch), [araç yürütme](https://docs.composio.dev/reference/api-reference/tool-router/postToolRouterSessionBySessionIdExecute). Test fixture'ı gerçek bir uygulamaya mesaj göndermez; canlı OAuth turu ve servis işlemi ayrıca doğrulanmalıdır.

## Testler

- `npm test`: çalışma alanı/hesap izolasyonu, durdurma, bağımlılıklar, kayıt kurtarma, Composio sözleşmeleri, yetkilendirme, bütçe engeli, model protokolleri ve hesap kurtarma adaptörü.
- `npm run check:office`: mevcut ofis yerleşimi ve yürüme rotaları. Ofis tasarım dosyaları bu düzeltmelerde değiştirilmedi.
- `npm run build`: dağıtım çıktısı.
- `npm run test:ui`: 14329 portunda yerel, deterministik test arayüzü. Gerçek model çağrısı veya e-posta göndermez. Bu fixture üretime kopyalanmaz.

Supabase redirect listesinde `https://studio.codlyio.com/office` bulunmalıdır; giriş ekranı şifre sıfırlama ve doğrulama e-postasını yeniden gönderme akışlarını destekler.

Onaylanan kapsam ve mimari kararlar için [PRODUCT_REQUIREMENTS.md](../PRODUCT_REQUIREMENTS.md), geliştirme sırası ve tamamlanma ölçütleri için [IMPLEMENTATION_ROADMAP.md](../IMPLEMENTATION_ROADMAP.md), gözlemsel ürün araştırması için [LYNGL_RESEARCH.md](../LYNGL_RESEARCH.md) dosyasına bakın.

### Optional workspace subscriptions

BYOK cloud routes and device models work independently of subscription billing. To offer a recurring subscription, create an active, flat, recurring price for your product in Stripe and configure the Stripe customer portal. The Plan tab displays that price and its billing interval. Only the signed-in workspace owner can start Checkout or open the portal. This integration records a subscription and exposes its Stripe status. Map any future product entitlements to a separately defined plan policy.

1. Apply `supabase/migrations/20261204023259_studio_subscription_accounts.sql`. Generate a dedicated random server secret for `CODLY_BILLING_RPC_SECRET`. Insert its lowercase SHA-256 hex digest into `private.studio_subscription_runtime` using an administrative database session. Keep the original secret in the server environment.

   ```sql
   insert into private.studio_subscription_runtime(singleton, proof_hash)
   values (true, '<64-character lowercase SHA-256 digest>')
   on conflict(singleton) do update set proof_hash=excluded.proof_hash;
   ```

2. Register `https://studio.codlyio.com/api/billing?webhook=1` in Stripe for `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, and `customer.subscription.deleted`. Set `STRIPE_WEBHOOK_SECRET` to that endpoint's signing secret. Store `STRIPE_SECRET_KEY` and `STRIPE_PRICE_ID` for the same Stripe account and mode server-side. The API key needs price, product and subscription read access and permission to create customers, Checkout Sessions and Billing Portal Sessions. `CODLY_APP_URL` sets the canonical Studio return origin.
3. Use Stripe test mode and a test price to exercise **Settings → Plan** before configuring live mode. Checkout collects payment at Stripe. Subscription status comes directly from Stripe and signed webhook receipts are stored once per provider event for the matching workspace/customer.
