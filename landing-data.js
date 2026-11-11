// Deterministic examples for the public tour. These never call a model or a connected account.
export const examples = [
  {
    id: 'research', number: '01',
    label: ['Pazar araştırması', 'Market research'],
    brief: ['Amerika pazarındaki rakiplerimizi araştır. Fiyatlarını, güçlü yanlarını ve bizim için fırsatları bir raporda topla.', 'Research our competitors in the US market. Bring their pricing, strengths, and opportunities for us into one report.'],
    title: ['Bir sorudan, araştırma dosyasına.', 'From one question to a research file.'],
    team: [['Oliver', 'Araştırma', 'Research'], ['Daniel', 'Veri analizi', 'Data analysis'], ['Emma', 'Ürün', 'Product']],
    tasks: [
      ['Pazarı ve rakip listesini tanımla', 'Define the market and competitor list', 'Oliver'],
      ['Kaynakları karşılaştır, bulguları ayır', 'Compare sources and separate findings', 'Oliver'],
      ['Fiyat ve konumlandırma tablosu hazırla', 'Prepare a pricing and positioning table', 'Daniel'],
      ['Fırsatları ve açık soruları özetle', 'Summarize opportunities and open questions', 'Emma']
    ],
    output: ['Rakip araştırması', 'Competitor research'],
    format: ['Kaynaklı rapor · karşılaştırma tablosu', 'Sourced report · comparison table'],
    bullets: [['Hangi veri, hangi kaynaktan?', 'Which source supports each finding?'], ['Nerede farklılaşabiliriz?', 'Where can we stand out?'], ['Neyi hâlâ doğrulamalıyız?', 'What still needs verification?']]
  },
  {
    id: 'launch', number: '02',
    label: ['Lansman planı', 'Launch planning'],
    brief: ['Yeni markamız için bir haftalık lansman planı hazırla. İçerik fikirleri, sosyal medya metinleri ve kontrol listesi birlikte olsun.', 'Prepare a one-week launch plan for our new brand, including content ideas, social copy, and a launch checklist.'],
    title: ['Bir fikirden, ortak bir plana.', 'From an idea to a shared plan.'],
    team: [['Maya', 'Büyüme', 'Growth'], ['Chloe', 'Tasarım', 'Design'], ['Noah', 'İçerik', 'Content']],
    tasks: [
      ['Hedef kitleyi ve ana mesajı netleştir', 'Clarify the audience and core message', 'Maya'],
      ['Görsel yön ve içerik çerçevesini kur', 'Define the visual direction and content outline', 'Chloe'],
      ['Bir haftalık paylaşım metinlerini hazırla', 'Draft one week of social copy', 'Noah'],
      ['Yayın öncesi onay listesini oluştur', 'Build the pre-publication approval checklist', 'Maya']
    ],
    output: ['Lansman çalışma dosyası', 'Launch working file'],
    format: ['İçerik taslakları · yayın planı', 'Content drafts · publishing plan'],
    bullets: [['Ortak bir mesaj ve görsel yön', 'One message and visual direction'], ['Kanala göre içerik taslakları', 'Content drafts for each channel'], ['Yayınlamadan önce senin onayın', 'Your approval before publishing']]
  },
  {
    id: 'review', number: '03',
    label: ['Web sitesi incelemesi', 'Website review'],
    brief: ['Web sitemizin herkese açık sayfalarını incele. İçerik tutarsızlıklarını, eksik bilgileri ve iyileştirme önerilerini önceliklendir.', 'Review the public pages of our website. Prioritize content inconsistencies, missing information, and improvement suggestions.'],
    title: ['Bir bağlantıdan, net bir iş listesine.', 'From a link to a clear to-do list.'],
    team: [['Oliver', 'Araştırma', 'Research'], ['Grace', 'Kalite', 'Quality'], ['Ethan', 'Geliştirme', 'Engineering']],
    tasks: [
      ['Herkese açık sayfalardan kanıt topla', 'Gather evidence from public pages', 'Oliver'],
      ['İçeriği ve tutarlılığı değerlendir', 'Review content and consistency', 'Grace'],
      ['Teknik inceleme gerektirenleri ayır', 'Flag issues needing technical verification', 'Ethan'],
      ['Öncelikli iyileştirme listesini hazırla', 'Prepare a prioritized improvement list', 'Grace']
    ],
    output: ['Site inceleme notları', 'Website review notes'],
    format: ['Bulgular · kaynaklar · sonraki adımlar', 'Findings · sources · next steps'],
    bullets: [['Gözlenen bulgular ve bağlantıları', 'Observed findings and source links'], ['Doğrulama gerektiren varsayımlar', 'Assumptions that need verification'], ['Öncelik sırasıyla sonraki adımlar', 'Next steps in priority order']]
  }
];
