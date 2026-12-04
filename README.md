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

Tarayıcıdan bağımsız metin görevleri Supabase `workspace_background_jobs` kuyruğuna yazılır. Vercel `waitUntil` her çalışan adımından sonra sıradaki worker isteğini başlatır; iş tarayıcı kapansa da sürer ve her adım `workspace_runs` tablosuna kaydedilir. `CRON_SECRET` (worker isteklerini imzalayan rastgele bearer sırrı), `CODLY_SUPABASE_SECRET_KEY`, `CODLY_MODEL_KEY_ENCRYPTION_KEY` ve `20261106230000_background_run_queue.sql` migration'ı olmadan özellik sağlık yanıtında kapalı görünür. `CODLY_APP_URL` isteğe bağlıdır (varsayılan `https://studio.codlyio.com`). Rastgele sırlar için `openssl rand -hex 32` kullanılabilir; üretim değerlerini yalnızca Vercel server-side environment variables'a ekleyin. Bağlı uygulama yazma adımları arka plan kuyruğuna alınmaz; Studio'daki etkileşimli akışta kalır ve kullanıcı onayı ister. Bütçe sınırı açıksa kesin sağlayıcı maliyeti doğrulanamadığından metin adımları durur. Model hataları güvenli biçimde “Needs attention” durumuna alınır.

`/api/audit`, Development sayfasındaki site QA denetimini sağlar. Oturum ve çalışma alanı üyeliği doğrulanır; yalnızca standart porttaki herkese açık HTTPS hostname'leri alınır. DNS yanıtları özel/yerel IP'lere karşı kontrol edilir ve istek doğrulanan genel IP'ye sabitlenir; her yönlendirme yeniden doğrulanır. İstek 12 saniyede ve gövde 1.5 MB'ta kesilir. Bu, alınan HTML'nin teknik kontrolüdür; tarayıcı etkileşim testi, giriş arkasındaki sayfalar ve ödeme akışı doğrulaması değildir.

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
3. Migration dosyalarını tarih sırasıyla uygulayın: `20261016000000_workspace_snapshots.sql`, `20261102012555_external_actions.sql`, `20261105194202_workspace_memberships.sql`, `20261105194310_workspace_run_ledger.sql`, ardından `20261105194330_workspace_member_management.sql`. Üyelik migration'ı eski hesap snapshot tablosunu `private` şemasında saklar, her eski çalışma alanını ayrı tenant olarak taşır ve üyelik/davet RLS kurallarını açar. Run ledger migration'ı run snapshot/event tablosu ile 90 saniyelik yenilenebilir çalışma kilidini ekler. Üye yönetimi migration'ı bekleyen davetleri listeleme/iptal etme, üye çıkarma ve süresi dolmuş daveti yeniden oluşturma yetkisini ekler. Canlı Supabase projesine bu migration'lar henüz uygulanmadıysa bu özellikler kullanılamaz; mevcut sürüm eski tek kullanıcılı tabloya güvenli uyumluluk modu ile bağlanır.
4. Proje URL'sini ve **publishable key** değerini `.env.local` dosyasına yazın. Sunucu bu dosyayı başlangıçta okur; dosya Git tarafından yok sayılır. Bunlar tarayıcı uygulamasına sunulmak üzere tasarlanmış istemci ayarlarıdır:

   `.env.local`:

   ```dotenv
   CODLY_SUPABASE_URL=https://<project-ref>.supabase.co
   CODLY_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   ```

   Ardından `npm start` çalıştırın. İşletim sistemi ortam değişkenleri varsa `.env.local` değerlerinden önce gelir. `service_role` veya başka bir gizli sunucu anahtarını bu değişkenlere koymayın. Anahtarları kaynak koda eklemeyin.
5. Sayfayı yenileyip hesap oluşturun veya giriş yapın. İlk girişte bu tarayıcıdaki mevcut Office kaydı hesabın workspace'ine aktarılır; başka cihazda aynı hesapla girince bulut snapshot'ı yüklenir.

Eşitlenen kayıtta çalışan adları, model/endpoint tercihleri, görevler, hedefler, DM geçmişi ve workspace ayarları bulunur. Açık hesaplarda gelen değişiklikler Supabase Realtime ile ekrana yansır; sürüm numarası eski bir cihazın yeni veriyi sessizce ezmesini önler ve çakışmada yerel taslağı kullanıcıya özel kurtarma kaydında korur. “İki sürümü de koruyarak eşitle” eylemi uzaktaki veriyi korur, farklı yerel değişiklikleri yeni kurtarılan çalışma alanına kopyalar. Model sağlayıcı anahtarları eşitlenmez; açık sekmede yeniden tanımlanır. Workspace menüsündeki **Invite teammate** daveti belirli bir e-posta adresine bağlar; davet yedi gün geçerlidir, tek sefer kabul edilir ve katılan kullanıcı yalnızca üye olduğu alanı görebilir. Sahip `admin` veya `member`, yöneticiler yalnızca `member` davet edebilir. Davet alıcısının aynı e-posta ile hesap açıp e-postasını doğrulaması gerekir.

Depolama için `workspace-store.js` arayüzü kullanılır; Supabase erişimi bu adapter içinde tutulur. Workspace verisi PostgreSQL `jsonb` snapshot'ında saklanır. Hetzner'a geçerken aynı tabloyu PostgreSQL üzerinde taşıyıp adapter'ı oturum doğrulayan kendi API'nize yönlendirebiliriz. Geliştirme sunucusu yalnızca localhost üzerinde dinler; canlı runtime Vercel API işlevlerinde çalışır.

## Veri ve güvenlik sınırı

- API key değerleri yalnızca sekmenin belleğinde bulunur; kalıcı tarayıcı depolaması ve workspace snapshot'ına yazılmaz. Oturumdan çıkınca temizlenir. Çalışma alanları ve kullanıcılar aynı anahtar belleğini paylaşmaz.
- Supabase etkin değilse provider/model/endpoint ayarları, görev kayıtları ve DM geçmişleri tarayıcının `localStorage` alanında kalır. Supabase etkinse hassas anahtar alanları çıkarılmış workspace snapshot'ı kullanıcı hesabına eşitlenir; localStorage çevrimdışı önbellek görevi görür.
- Bulut provider seçildiğinde görev prompt'u, çalışan talimatları ve önceki ekip çıktıları seçilen provider'a gönderilir. İstek oturumu doğrulayan runtime üzerinden sağlayıcıya gider.
- Ollama/LM Studio seçildiğinde istek girilen model sunucusuna gider.
- Yerel model runtime API'si `127.0.0.1` üzerinde dinler; canlı model runtime Vercel'dedir. Kalıcı şifreli anahtar kasası, ekip üyeliği/davetleri ve Hetzner dağıtımı henüz yoktur.
- Node runtime'ı ana bilgisayar üzerinde çalıştırın. Sandbox, dosya sistemi aracı ve shell aracı henüz yoktur. OAuth bağlantıları aşağıdaki Composio yapılandırmasıyla açılır; dış araçlar aşağıdaki onay akışıyla çalışır.

## Henüz uygulanmayan ürün kapsamı

macOS/Windows paketleri, kalıcı şifreli anahtar kasası, eşzamanlı ajanlar, onaysız otomasyon, izole kod çalıştırma, büyük dosyalar için nesne deposu, sunucuda kalıcı zamanlayıcı ve parasal maliyet muhasebesi henüz yoktur. Ekip üyeliği kodu ve migration dosyası hazırdır; canlı davet akışının açılması için `20261105194202_workspace_memberships.sql` migration'ı hedef Supabase projesine uygulanmalıdır. İş akışları zamanlama taslağıdır; kapalı tarayıcıda çalışmaz. Composio anahtarı olmadan dış hesap bağlantısı yapılamaz.

Plan onayı gerçek hedefleri başlatır. Çıktılar tamamlanan görevlerden listelenir ve indirilebilir. Kullanım başarılı sağlayıcı yanıtlarındaki token sayılarını gösterir; başarısız isteklerin sağlayıcıda maliyeti olabilir. USD sınırları kaydedilir; kesin maliyet doğrulanamadığı için herhangi bir parasal sınır varken model istekleri hem istemcide hem sunucuda engellenir. Sınırsız kullanım için bütçe alanlarını boş bırakın.

## Composio kurulumu

Vercel Studio projesinin Production ortamına yalnızca sunucuda kullanılan `COMPOSIO_API_KEY` ekleyin ve yeniden dağıtın. Anahtarın kapsamı: Tools read, Session management read/write, Session tool execution write, Connected accounts read/write, Auth configs read, Toolkits read. Tarayıcıya veya kaynak koda koymayın.

`supabase/migrations/20261102012555_external_actions.sql` migrasyonunu uygulayın. İşlem kayıtları Supabase RLS ile kullanıcıya özeldir; API ayrıca çalışma alanı sahipliğini doğrular. Her müşterinin Composio kimliği sunucuda Supabase kullanıcı kimliği + çalışma alanından türetilir. Müşteriler Codlyio sahibinin bağlantılarını kullanmaz; Entegrasyonlar bölümünden kendi hesaplarına OAuth izni verir. OAuth token'ları istemciye dönmez.

Desteklenen uygulamalar Composio'nun yönetilen bağlantı akışını kullanır. Kendi OAuth uygulamanız veya özel yapılandırma gerekiyorsa isteğe bağlı `COMPOSIO_AUTH_CONFIGS` JSON eşlemesi ekleyin: `{"Gmail":"ac_...","GitHub":"ac_..."}`. Uygulama sağlayıcısının izin/onay şartları ayrıca geçerlidir. Meta Ads (`metaads`) yönetilen OAuth sağlamaz; `COMPOSIO_AUTH_CONFIGS` içinde `"Meta Ads"` yapılandırması gerekir. Pinterest Composio'nun yönetilen OAuth bağlantısını kullanır. TikTok araçları mevcuttur fakat Composio yönetilen OAuth sunmaz; kendi TikTok geliştirici uygulamanızı ve TikTok auth config'ini `COMPOSIO_AUTH_CONFIGS` içine eklemeniz gerekir. TikTok herkese açık içerik yayınlama, TikTok'un kendi uygulama denetimine/iznine bağlı olabilir. Bluesky ve Tumblr, 5 Kasım 2026 tarihinde kontrol edilen resmi Composio toolkit kataloğunda yer almadığı için bağlantı listesine eklenmedi.

Yönetici sohbetinde **Bağlı uygulamalarla işlem yap** seçeneğini açın, hedefi yazın ve ekip planını çalıştırın. Çalışan bağlantılar içinden uygun aracı bulur; araç, hesap ve tam parametrelerini onay kartında gösterir. **Onayla ve çalıştır** yalnızca bu kayıtlı işlemi yürütür. Sonraki araç işlemi yeniden onay bekler. Sonuçlar görev kartında ve Onaylar sayfasında görülebilir. DM konuşmaları metin yanıtlarıdır; araç akışı Yönetici planlarından başlar.

İşlem önerileri sunucu anahtarıyla imzalanır ve sonradan değiştirilemez. Eşzamanlı iki onay tek çağrı yapar. Zaman aşımı veya kesin olmayan sonuç otomatik tekrarlanmaz; bağlı uygulamada kontrol gerektirir. Her görev en fazla 8 adım yürütür. Acil durdurma yeni işlemleri engeller; sağlayıcıya gönderilmiş işlem geri alınamaz. API anahtarı değişince bekleyen öneriler iptal edilip yeniden hazırlanmalıdır. Model anahtarları mevcut BYOK akışındadır; Composio anahtarının eklenmesi model sağlayıcı anahtarını sağlamaz.

Resmi API: [Sessions](https://docs.composio.dev/docs/configuring-sessions), [araç arama](https://docs.composio.dev/reference/api-reference/tool-router/postToolRouterSessionBySessionIdSearch), [araç yürütme](https://docs.composio.dev/reference/api-reference/tool-router/postToolRouterSessionBySessionIdExecute). Test fixture'ı gerçek bir uygulamaya mesaj göndermez; canlı OAuth turu ve servis işlemi ayrıca doğrulanmalıdır.

## Testler

- `npm test`: çalışma alanı/hesap izolasyonu, durdurma, bağımlılıklar, kayıt kurtarma, Composio sözleşmeleri, yetkilendirme, bütçe engeli, model protokolleri ve hesap kurtarma adaptörü.
- `npm run check:office`: mevcut ofis yerleşimi ve yürüme rotaları. Ofis tasarım dosyaları bu düzeltmelerde değiştirilmedi.
- `npm run build`: dağıtım çıktısı.
- `npm run test:ui`: 14329 portunda yerel, deterministik test arayüzü. Gerçek model çağrısı veya e-posta göndermez. Bu fixture üretime kopyalanmaz.

Supabase redirect listesinde `https://studio.codlyio.com/office` bulunmalıdır; giriş ekranı şifre sıfırlama ve doğrulama e-postasını yeniden gönderme akışlarını destekler.

Onaylanan kapsam ve mimari kararlar için [PRODUCT_REQUIREMENTS.md](PRODUCT_REQUIREMENTS.md), geliştirme sırası ve tamamlanma ölçütleri için [IMPLEMENTATION_ROADMAP.md](IMPLEMENTATION_ROADMAP.md), LyngL ekran incelemesi için [LYNGL_RESEARCH.md](LYNGL_RESEARCH.md) dosyasına bakın.
