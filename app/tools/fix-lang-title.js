// 修正各语言包的 title / meta description（原文件里这些条目是机器翻译的乱码，
// 例如 ja 出现 "Deo監視、Andastem"，ko 出现 "DEO 모니터링"、en 里混入中文）。
// 有把握的语言给出本地化文案；其余语言统一回退英语——语义正确，只是未本地化。
const fs = require('fs'), path = require('path'), vm = require('vm');
const dir = path.join(__dirname, '..', 'static/lang');

const T = {
  'en':       ['E2E-Chat — Secure P2P chat in your browser', 'End-to-end encrypted P2P text and video chat in the browser. No signup, no download, no server-side message storage.'],
  'zh-CN':    ['E2E-Chat — 浏览器里的端到端加密聊天', '浏览器内的端到端加密 P2P 文字与视频聊天，无需注册、无需下载，消息不落服务器。'],
  'zh-TW':    ['E2E-Chat — 瀏覽器內的端對端加密聊天', '瀏覽器內的端對端加密 P2P 文字與視訊聊天，免註冊、免下載，訊息不存伺服器。'],
  'ja':       ['E2E-Chat — ブラウザで動く安全なP2Pチャット', 'ブラウザだけで使えるエンドツーエンド暗号化のP2Pチャット。登録もダウンロードも不要、メッセージはサーバーに保存されません。'],
  'ko':       ['E2E-Chat — 브라우저에서 쓰는 안전한 P2P 채팅', '브라우저에서 바로 쓰는 종단간 암호화 P2P 채팅. 가입과 다운로드가 필요 없고 메시지는 서버에 저장되지 않습니다.'],
  'ru':       ['E2E-Chat — безопасный P2P-чат в браузере', 'Сквозное шифрование, текстовый и видечат прямо в браузере. Без регистрации и загрузки, сообщения не хранятся на сервере.'],
  'uk':       ['E2E-Chat — безпечний P2P-чат у браузері', 'Наскрізне шифрування, текстовий і відеочат просто в браузері. Без реєстрації та завантажень, повідомлення не зберігаються на сервері.'],
  'de':       ['E2E-Chat — sicherer P2P-Chat im Browser', 'Ende-zu-Ende-verschlüsselter Text- und Videochat direkt im Browser. Keine Anmeldung, kein Download, keine Speicherung auf dem Server.'],
  'fr':       ['E2E-Chat — chat P2P sécurisé dans le navigateur', 'Chat texte et vidéo P2P chiffré de bout en bout dans le navigateur. Sans inscription ni téléchargement, messages non stockés sur le serveur.'],
  'es':       ['E2E-Chat — chat P2P seguro en el navegador', 'Chat de texto y vídeo P2P cifrado de extremo a extremo en el navegador. Sin registro ni descargas, los mensajes no se guardan en el servidor.'],
  'pt':       ['E2E-Chat — chat P2P seguro no navegador', 'Chat de texto e vídeo P2P com cifra de ponta a ponta no navegador. Sem cadastro nem download, mensagens não ficam no servidor.'],
  'it':       ['E2E-Chat — chat P2P sicura nel browser', 'Chat di testo e video P2P cifrata end-to-end nel browser. Nessuna registrazione o download, i messaggi non vengono salvati sul server.'],
  'nl':       ['E2E-Chat — veilige P2P-chat in de browser', 'End-tot-end versleutelde tekst- en videochat in de browser. Geen registratie of download, berichten worden niet op de server opgeslagen.'],
  'pl':       ['E2E-Chat — bezpieczny czat P2P w przeglądarce', 'Szyfrowany end-to-end czat tekstowy i wideo w przeglądarce. Bez rejestracji i pobierania, wiadomości nie są przechowywane na serwerze.'],
  'cs':       ['E2E-Chat — bezpečný P2P chat v prohlížeči', 'End-to-end šifrovaný textový a video chat v prohlížeči. Bez registrace a stahování, zprávy se neukládají na server.'],
  'sk':       ['E2E-Chat — bezpečný P2P chat v prehliadači', 'End-to-end šifrovaný textový a video chat v prehliadači. Bez registrácie a sťahovania, správy sa neukladajú na server.'],
  'sv':       ['E2E-Chat — säker P2P-chatt i webbläsaren', 'End-to-end-krypterad text- och videochatt i webbläsaren. Ingen registrering eller nedladdning, meddelanden lagras inte på servern.'],
  'no':       ['E2E-Chat — sikker P2P-chat i nettleseren', 'Ende-til-ende-kryptert tekst- og videochat i nettleseren. Ingen registrering eller nedlasting, meldinger lagres ikke på serveren.'],
  'da':       ['E2E-Chat — sikker P2P-chat i browseren', 'End-to-end-krypteret tekst- og videochat i browseren. Ingen tilmelding eller download, beskeder gemmes ikke på serveren.'],
  'fi':       ['E2E-Chat — turvallinen P2P-keskustelu selaimessa', 'Päästä päähän salattu teksti- ja videokeskustelu selaimessa. Ei rekisteröitymistä tai latauksia, viestejä ei tallenneta palvelimelle.'],
  'tr':       ['E2E-Chat — tarayıcıda güvenli P2P sohbet', 'Tarayıcıda uçtan uca şifreli metin ve görüntülü P2P sohbet. Kayıt ve indirme yok, mesajlar sunucuda saklanmaz.'],
  'el':       ['E2E-Chat — ασφαλής συνομιλία P2P στο πρόγραμμα περιήγησης', 'Κρυπτογραφημένη από άκρο σε άκρο συνομιλία κειμένου και βίντεο P2P στο πρόγραμμα περιήγησης. Χωρίς εγγραφή ή λήψη, τα μηνύματα δεν αποθηκεύονται στον διακομιστή.'],
  'hu':       ['E2E-Chat — biztonságos P2P csevegés a böngészőben', 'Végpontok közötti titkosított szöveges és videós P2P csevegés a böngészőben. Regisztráció és letöltés nélkül, az üzenetek nem tárolódnak a szerveren.'],
  'ro':       ['E2E-Chat — chat P2P sigur în browser', 'Chat text și video P2P criptat end-to-end în browser. Fără înregistrare sau descărcare, mesajele nu sunt stocate pe server.'],
  'bg':       ['E2E-Chat — сигурен P2P чат в браузъра', 'Криптиран от край до край текстов и видео P2P чат в браузъра. Без регистрация и изтегляне, съобщенията не се съхраняват на сървъра.'],
  'hr':       ['E2E-Chat — siguran P2P razgovor u pregledniku', 'End-to-end šifriran tekstualni i video P2P razgovor u pregledniku. Bez registracije i preuzimanja, poruke se ne pohranjuju na poslužitelju.'],
  'sr':       ['E2E-Chat — безбедан P2P чет у прегледачу', 'Енд-то-енд шифровани текстуални и видео P2P чет у прегледачу. Без регистрације и преузимања, поруке се не чувају на серверу.'],
  'sl':       ['E2E-Chat — varen klepet P2P v brskalniku', 'Od konca do konca šifriran besedilni in video klepet P2P v brskalniku. Brez registracije in prenosa, sporočila se ne shranjujejo na strežniku.'],
  'lt':       ['E2E-Chat — saugus P2P pokalbis naršyklėje', 'Ištisai šifruotas teksto ir vaizdo P2P pokalbis naršyklėje. Be registracijos ir atsisiuntimo, žinutės nesaugomos serveryje.'],
  'lv':       ['E2E-Chat — droša P2P tērzēšana pārlūkā', 'No gala līdz galam šifrēta teksta un video P2P tērzēšana pārlūkā. Bez reģistrācijas un lejupielādes, ziņas netiek glabātas serverī.'],
  'et':       ['E2E-Chat — turvaline P2P vestlus brauseris', 'Otsast-otsani krüpteeritud teksti- ja videovestlus brauseris. Ilma registreerimise ja allalaadimiseta, sõnumid ei salvestu serverisse.'],
  'ar':       ['E2E-Chat — محادثة P2P آمنة داخل المتصفح', 'محادثة نصية ومرئية مشفرة من طرف إلى طرف داخل المتصفح، دون تسجيل أو تنزيل، والرسائل لا تُخزَّن على الخادم.'],
  'he':       ['E2E-Chat — צ׳אט P2P מאובטח בדפדפן', 'צ׳אט טקסט ווידאו P2P מוצפן מקצה לקצה בדפדפן. בלי הרשמה ובלי הורדה, ההודעות אינן נשמרות בשרת.'],
  'fa':       ['E2E-Chat — چت امن P2P در مرورگر', 'چت متنی و تصویری P2P با رمزنگاری سرتاسری در مرورگر. بدون ثبت‌نام و دانلود، پیام‌ها روی سرور ذخیره نمی‌شوند.'],
  'ur':       ['E2E-Chat — براؤزر میں محفوظ P2P چیٹ', 'براؤزر میں اینڈ ٹو اینڈ انکرپٹڈ متنی اور ویڈیو P2P چیٹ۔ نہ رجسٹریشن نہ ڈاؤن لوڈ، پیغامات سرور پر محفوظ نہیں ہوتے۔'],
  'hi':       ['E2E-Chat — ब्राउज़र में सुरक्षित P2P चैट', 'ब्राउज़र में एंड-टू-एंड एन्क्रिप्टेड टेक्स्ट और वीडियो P2P चैट। कोई साइनअप या डाउनलोड नहीं, संदेश सर्वर पर संग्रहीत नहीं होते।'],
  'bn':       ['E2E-Chat — ব্রাউজারে নিরাপদ P2P চ্যাট', 'ব্রাউজারে এন্ড-টু-এন্ড এনক্রিপ্টেড টেক্সট ও ভিডিও P2P চ্যাট। সাইনআপ বা ডাউনলোড নেই, বার্তা সার্ভারে সংরক্ষিত হয় না।'],
  'th':       ['E2E-Chat — แชท P2P ที่ปลอดภัยในเบราว์เซอร์', 'แชทข้อความและวิดีโอ P2P แบบเข้ารหัสตั้งแต่ต้นทางถึงปลายทางในเบราว์เซอร์ ไม่ต้องสมัครหรือดาวน์โหลด ข้อความไม่ถูกเก็บบนเซิร์ฟเวอร์'],
  'vi':       ['E2E-Chat — trò chuyện P2P an toàn trên trình duyệt', 'Trò chuyện văn bản và video P2P mã hóa đầu cuối ngay trên trình duyệt. Không cần đăng ký hay tải về, tin nhắn không lưu trên máy chủ.'],
  'id':       ['E2E-Chat — obrolan P2P aman di peramban', 'Obrolan teks dan video P2P terenkripsi ujung ke ujung di peramban. Tanpa pendaftaran atau unduhan, pesan tidak disimpan di server.'],
  'ms':       ['E2E-Chat — sembang P2P selamat dalam pelayar', 'Sembang teks dan video P2P disulitkan hujung ke hujung dalam pelayar. Tanpa pendaftaran atau muat turun, mesej tidak disimpan di pelayan.'],
  'tl':       ['E2E-Chat — secure na P2P chat sa browser', 'End-to-end encrypted na text at video P2P chat sa browser. Walang signup o download, hindi naka-save sa server ang mga mensahe.'],
  'sw':       ['E2E-Chat — gumzo salama la P2P kwenye kivinjari', 'Gumzo la maandishi na video la P2P lililosimbwa mwanzo hadi mwisho kwenye kivinjari. Hakuna usajili au upakuaji, ujumbe hauhifadhiwi kwenye seva.'],
  'af':       ['E2E-Chat — veilige P2P-gesprek in die blaaier', 'End-tot-end versleutelde teks- en videogesprek in die blaaier. Geen registrasie of aflaai nie, boodskappe word nie op die bediener gestoor nie.'],
  'ca':       ['E2E-Chat — xat P2P segur al navegador', 'Xat de text i vídeo P2P xifrat d’extrem a extrem al navegador. Sense registre ni descàrrega, els missatges no es guarden al servidor.'],
  'gl':       ['E2E-Chat — chat P2P seguro no navegador', 'Chat de texto e vídeo P2P cifrado de extremo a extremo no navegador. Sen rexistro nin descarga, as mensaxes non se gardan no servidor.'],
  'eu':       ['E2E-Chat — P2P txat segurua nabigatzailean', 'Muturretik muturrera zifratutako testu eta bideo P2P txata nabigatzailean. Erregistrorik eta deskargarik gabe, mezuak ez dira zerbitzarian gordetzen.'],
  'is':       ['E2E-Chat — öruggt P2P spjall í vafranum', 'Dulritað texta- og myndbandsspjall P2P í vafranum. Engin skráning eða niðurhal, skilaboð eru ekki geymd á þjóninum.'],
  'sq':       ['E2E-Chat — bisedë e sigurt P2P në shfletues', 'Bisedë teksti dhe video P2P e kriptuar skaj më skaj në shfletues. Pa regjistrim ose shkarkim, mesazhet nuk ruhen në server.'],
  'mk':       ['E2E-Chat — безбеден P2P разговор во прелистувач', 'Енд-то-енд шифриран текстуален и видео P2P разговор во прелистувач. Без регистрација и преземање, пораките не се чуваат на серверот.'],
  'bs':       ['E2E-Chat — siguran P2P razgovor u pregledniku', 'End-to-end šifrovan tekstualni i video P2P razgovor u pregledniku. Bez registracije i preuzimanja, poruke se ne pohranjuju na serveru.'],
  'be':       ['E2E-Chat — бяспечны P2P чат у браўзеры', 'Наскразь шыфраваны тэкставы і відэачат P2P у браўзеры. Без рэгістрацыі і спампоўкі, паведамленні не захоўваюцца на серверы.'],
  'ka':       ['E2E-Chat — უსაფრთხო P2P ჩატი ბრაუზერში', 'ბოლოდან ბოლომდე დაშიფრული ტექსტური და ვიდეო P2P ჩატი ბრაუზერში. რეგისტრაციისა და ჩამოტვირთვის გარეშე, შეტყობინებები სერვერზე არ ინახება.'],
  'hy':       ['E2E-Chat — անվտանգ P2P չաթ բրաուզերում', 'Ծայրից ծայր գաղտնագրված տեքստային և վիդեո P2P չաթ բրաուզերում։ Առանց գրանցման և ներբեռնման, հաղորդագրությունները սերվերում չեն պահվում։'],
  'az':       ['E2E-Chat — brauzerdə təhlükəsiz P2P söhbət', 'Brauzerdə uçdan-uca şifrələnmiş mətn və video P2P söhbət. Qeydiyyat və yükləmə yoxdur, mesajlar serverdə saxlanmır.'],
  'kk':       ['E2E-Chat — браузердегі қауіпсіз P2P чат', 'Браузерде ұшынан ұшына шифрленген мәтіндік және бейне P2P чат. Тіркелу мен жүктеусіз, хабарламалар серверде сақталмайды.'],
  'uz':       ['E2E-Chat — brauzerda xavfsiz P2P chat', 'Brauzerda uchdan-uchga shifrlangan matn va video P2P chat. Ro‘yxatdan o‘tish va yuklab olish shart emas, xabarlar serverda saqlanmaydi.'],
  'mn':       ['E2E-Chat — хөтч дээрх аюулгүй P2P чат', 'Хөтч дээр төгсгөлээс төгсгөл хүртэл шифрлэгдсэн текст болон видео P2P чат. Бүртгэл, татан авалт шаардлагагүй, мессеж серверт хадгалагдахгүй.'],
  'ne':       ['E2E-Chat — ब्राउजरमा सुरक्षित P2P च्याट', 'ब्राउजरमै एन्ड-टु-एन्ड इन्क्रिप्टेड टेक्स्ट र भिडियो P2P च्याट। दर्ता वा डाउनलोड आवश्यक छैन, सन्देश सर्भरमा भण्डारण हुँदैन।'],
  'si':       ['E2E-Chat — බ්‍රව්සරයේ ආරක්ෂිත P2P කතාබහ', 'බ්‍රව්සරයේ කෙළවරේ සිට කෙළවර දක්වා සංකේතනය කළ පෙළ සහ වීඩියෝ P2P කතාබහ. ලියාපදිංචිය හෝ බාගැනීමක් නැත, පණිවිඩ සේවාදායකයේ ගබඩා නොවේ.'],
  'km':       ['E2E-Chat — ការជជែក P2P ដែលមានសុវត្ថិភាពក្នុងកម្មវិធីរុករក', 'ការជជែកអត្ថបទ និងវីដេអូ P2P ដែលបានអ៊ិនគ្រីបពីចុងដល់ចុងក្នុងកម្មវិធីរុករក។ មិនត្រូវការចុះឈ្មោះ ឬទាញយកទេ សារមិនត្រូវបានរក្សាទុកលើម៉ាស៊ីនមេឡើយ។'],
  'lo':       ['E2E-Chat — ການສົນທະນາ P2P ທີ່ປອດໄພໃນເບຣົາເຊີ', 'ການສົນທະນາແບບຂໍ້ຄວາມ ແລະ ວິດີໂອ P2P ທີ່ເຂົ້າລະຫັດຕັ້ງແຕ່ຕົ້ນທາງຮອດປາຍທາງໃນເບຣົາເຊີ. ບໍ່ຕ້ອງລົງທະບຽນ ຫຼື ດາວໂຫຼດ, ຂໍ້ຄວາມບໍ່ຖືກເກັບໄວ້ໃນເຊີບເວີ.'],
  'my':       ['E2E-Chat — ဘရောက်ဇာတွင် လုံခြုံသော P2P ချတ်', 'ဘရောက်ဇာတွင် အစမှအဆုံး ကုဒ်ဝှက်ထားသော စာသားနှင့် ဗီဒီယို P2P ချတ်။ မှတ်ပုံတင်ခြင်း သို့မဟုတ် ဒေါင်းလုဒ် မလိုအပ်ဘဲ မက်ဆေ့ချ်များကို ဆာဗာတွင် မသိမ်းဆည်းပါ။']
};

const EN = T.en;
const files = fs.readdirSync(dir).filter(f => f.endsWith('.js'));
let fixed = 0, fallback = 0;
for (const f of files) {
  const code = f.replace(/\.js$/, '');
  const [title, desc] = T[code] || (fallback++, EN);
  const src = fs.readFileSync(path.join(dir, f), 'utf8');
  const s = {}; vm.runInNewContext(src, s);
  const arr = s.language;
  if (!Array.isArray(arr)) continue;
  const idx = arr.findIndex(it => (it.obj || []).some(o => o.id === 'dscc' || o.tag === 'title'));
  if (idx < 0) continue;
  // 拆成两条：<title> 短标题 + meta description
  arr[idx] = { obj: [{ tag: 'title' }], des: title };
  arr.splice(idx + 1, 0, { obj: [{ id: 'dscc', attr: 'content' }], des: desc });
  const out = 'var language=' + JSON.stringify(arr, null, 4) + ';\n';
  fs.writeFileSync(path.join(dir, f), out);
  fixed++;
}
console.log('已修正 ' + fixed + ' 个语言包（其中 ' + fallback + ' 个回退英语）');
