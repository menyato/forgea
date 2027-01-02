import type { Dictionary } from './translator';

/**
 * What the server and the shared rules say: statuses, choices, and why something was refused. A
 * refusal with values in it ("At most 12 characters") is found by its text with places.
 */
export const messages: Dictionary = {
  // Where an order or a request is
  'Order received': 'وصلنا طلبك',
  'We have your order and will confirm it shortly.':
    'استلمنا طلبك وسنؤكّده قريبًا.',
  'Waiting for deposit': 'بانتظار الدفعة الأولى',
  'Custom items start once the 50% deposit arrives.':
    'نبدأ بالقطع الخاصة عند وصول الدفعة الأولى (50%).',
  Confirmed: 'مؤكَّد',
  'Your order is confirmed and scheduled for production.':
    'طلبك مؤكَّد وله دور في الإنتاج.',
  'In production': 'قيد الإنتاج',
  'Your order is being printed and finished.': 'نطبع طلبك ونجهّزه.',
  Ready: 'جاهز',
  'Your order is ready for delivery or pickup.':
    'طلبك جاهز للتوصيل أو الاستلام.',
  'Out for delivery': 'في الطريق إليك',
  'Our courier is on the way.': 'موظّف التوصيل في الطريق.',
  Delivered: 'تمّ التسليم',
  'Enjoy it — thank you for ordering from Forgea.':
    'بالهنا! شكرًا لطلبك من Forgea.',
  Cancelled: 'مُلغى',
  'This order was cancelled.': 'أُلغي هذا الطلب.',
  'Waiting for a quote': 'بانتظار السعر',
  'We are looking at your request and will send you a price.':
    'ندرس طلبك وسنرسل لك السعر.',
  'Quote ready': 'السعر جاهز',
  'Accept the price to place the order, or decline it.':
    'وافق على السعر لإتمام الطلب، أو ارفضه.',
  Accepted: 'مقبول',
  'Your order was created; it starts once the deposit arrives.':
    'أُنشئ طلبك، ونبدأ به عند وصول الدفعة الأولى.',
  Declined: 'مرفوض',
  'You turned this quote down.': 'رفضت هذا السعر.',
  'This request was closed.': 'أُغلق هذا الطلب.',
  'Quote expired': 'انتهت صلاحية السعر',
  'Ask us on WhatsApp and we will send a new one.':
    'راسلنا على واتساب ونرسل لك سعرًا جديدًا.',
  All: 'الكل',
  Closed: 'مغلق',
  'Cash on delivery': 'الدفع نقدًا عند التسليم',
  'Money transfer to our number': 'تحويل مالي إلى رقمنا',
  Invoice: 'فاتورة',
  Receipt: 'إيصال',
  'Delivery note': 'إشعار تسليم',
  'Parcel label': 'ملصق الطرد',

  // Shared choices
  Auto: 'تلقائي',
  Dark: 'داكن',
  Hearts: 'قلوب',
  'Flowers and a heart': 'أزهار وقلب',
  'A moon and stars': 'قمر ونجوم',
  'A crown and stars': 'تاج ونجوم',
  Butterflies: 'فراشات',
  'Follows the letters': 'يتبع شكل الأحرف',
  'Rounded tag': 'مستطيل بزوايا ناعمة',
  'White only': 'أبيض فقط',
  'Blended colours': 'ألوان ممزوجة',
  'Logo in flat colours': 'شعار بألوان صافية',
  'One white filament: lit, your picture shows in light and shade, like a lithophane.':
    'خيط أبيض واحد: عند الإضاءة تظهر صورتك بالضوء والظل.',
  'White mixed finely with two colours of your picture: lit, it shows in colour.':
    'أبيض ممزوج بدقّة مع لونين من صورتك: عند الإضاءة تظهر ملوّنة.',
  'Crisp shapes inlaid in the panel, in your logo’s own colours or any you choose.':
    'أشكال واضحة داخل اللوح، بألوان شعارك أو بأي ألوان تختارها.',
  'We print with the filament closest to each colour. How it glows is a close estimate.':
    'نطبع بأقرب لون متوفّر لكل لون. شكل التوهّج هنا تقديري.',
  Looks: 'إطلالات',
  Shape: 'الشكل',
  Colours: 'الألوان',
  Draw: 'الرسم',
  'Name & logo': 'الاسم والشعار',
  Line: 'خط',
  'Draw on the model. Start beside it to turn it.':
    'ارسم على المجسّم. ابدأ من جانبه لتدويره.',
  'Draw on the flat faces with the writing. Start beside it to turn it.':
    'ارسم على الأسطح المستوية حيث الكتابة. ابدأ من جانبها لتدوير المجسّم.',
  Stickers: 'ملصقات',
  'Press where the sticker goes, and drag to move it.':
    'اضغط حيث تريد الملصق، واسحبه لتحريكه.',
  'Press on a flat face with the writing, and drag to move it.':
    'اضغط على سطح مستوٍ حيث الكتابة، واسحب الملصق لتحريكه.',
  Erase: 'ممحاة',
  'Press a line or a sticker to remove it.': 'اضغط على خط أو ملصق لحذفه.',
  Turn: 'تدوير',
  'Drag to turn the model, pinch or scroll to zoom.':
    'اسحب لتدوير المجسّم، وقرّب بإصبعين أو بعجلة الفأرة.',
  'It stays on the panel, inside its rim.': 'يبقى على اللوح، داخل إطاره.',
  'It stays on its place, clear of the parts in front of it (grey); in a tight spot it is made smaller.':
    'يبقى في مكانه بعيدًا عن الأجزاء التي أمامه (بالرمادي)، ويصغر إن ضاق المكان.',
  'It stays inside its place.': 'يبقى داخل مكانه.',
  "The 3D view isn't available on this device.":
    'العرض الثلاثي الأبعاد غير متاح على هذا الجهاز.',
  'Under $100': 'أقل من 100$',
  '$100 – $500': '100$ – 500$',
  '$500 – $2,500': '500$ – 2,500$',
  'Over $2,500': 'أكثر من 2,500$',
  'Arrange (drag)': 'رتّب (بالسحب)',
  'See it in 3D': 'شاهده ثلاثي الأبعاد',
  'Baby girl': 'مولودة',
  'Baby boy': 'مولود',
  'Little prince(ss)': 'أمير أو أميرة',
  'Flower garden': 'حديقة أزهار',
  'Little princess': 'أميرة صغيرة',
  'Little prince': 'أمير صغير',
  'Little star': 'نجم صغير',
  'Name below': 'الاسم في الأسفل',
  'Name and year': 'الاسم والسنة',
  'The logo alone': 'الشعار وحده',
  'Best teacher': 'أفضل معلّم',
  Champion: 'البطل',
  'Thank you, doctor': 'شكرًا دكتور',
  'Initial and decorations colour': 'لون الحرف والزينة',
  'Heart colour': 'لون القلب',
  'Your name & Their name': 'اسمك & اسم الحبيب',
  'What we were given': 'ما أُعطي لنا',
  'What we modelled': 'ما صمّمناه',
  'What came off the printer': 'ما خرج من الطابعة',
  'Drag to turn it': 'اسحب لتدويره',
  'Place order': 'أرسل الطلب',

  // A page that can't be shown
  'Something went wrong': 'حدث خطأ ما',
  'Please try again in a moment.': 'حاول مرّة أخرى بعد قليل.',
  'Something went wrong. Please try again.': 'حدث خطأ ما. حاول مرّة أخرى.',
  'Page not found': 'الصفحة غير موجودة',
  "That page doesn't exist, or it has moved.":
    'هذه الصفحة غير موجودة أو نُقلت.',
  'Not allowed': 'غير مسموح',
  'This request was refused.': 'رُفض هذا الطلب.',
  'One moment': 'لحظة من فضلك',
  'We are getting a lot of requests right now. Please wait a few seconds and reload.':
    'تصلنا طلبات كثيرة الآن. انتظر ثواني ثم أعد تحميل الصفحة.',
  'Too many requests. Please wait a moment and try again.':
    'طلبات كثيرة جدًا. انتظر قليلًا ثم حاول مرّة أخرى.',
  'Back to the home page': 'العودة إلى الصفحة الرئيسية',

  // What a form asks for
  'Check this field': 'راجع هذه الخانة',
  'Check your choices': 'راجع اختياراتك',
  'Enter a valid email address': 'اكتب بريدًا إلكترونيًا صحيحًا',
  'Check the address: did you mean {0}?': 'راجع العنوان: هل تقصد {0}؟',
  'Use at least {0} characters': 'استخدم {0} أحرف على الأقل',
  'Enter the 6-digit code from the email':
    'اكتب الرمز المكوّن من 6 أرقام من البريد',
  'Enter your current password': 'اكتب كلمة السر الحالية',
  'Your current password is not right': 'كلمة السر الحالية غير صحيحة',
  'Enter your name': 'اكتب اسمك',
  'Enter your city or area': 'اكتب مدينتك أو منطقتك',
  'Enter a street, building and floor': 'اكتب الشارع والمبنى والطابق',
  'Give it a short title': 'اكتب عنوانًا قصيرًا',
  'Describe what you need in a sentence or two': 'صف ما تحتاجه بجملة أو جملتين',
  'Tell us a little more (at least 10 characters)':
    'أخبرنا أكثر قليلًا (10 أحرف على الأقل)',
  'The note is too long': 'الملاحظة طويلة جدًا',
  'Add a photo of the person first': 'أضف صورة الشخص أولًا',
  'Tick that you may send us this photo': 'أكّد أنه يحق لك إرسال هذه الصورة',
  'Choose a quantity from 1 to 999': 'اختر كمية من 1 إلى 999',
  'This product can’t be added': 'لا يمكن إضافة هذا المنتج',
  'Unknown action': 'إجراء غير معروف',
  'Check your logo on the panel': 'راجع شعارك على اللوح',

  // Files and pictures
  'Choose a file': 'اختر ملفًا',
  'Choose a file to upload': 'اختر ملفًا لرفعه',
  'File refused': 'رُفض الملف',
  'This picture could not be read: try a PNG or a JPEG':
    'تعذّرت قراءة الصورة: جرّب PNG أو JPEG',
  'Use a PNG, a JPEG or an SVG': 'استخدم PNG أو JPEG أو SVG',
  'Use a PNG, a JPEG or a WebP picture': 'استخدم صورة PNG أو JPEG أو WebP',
  'This panel is made from pictures: use a PNG or a JPEG':
    'هذا اللوح يُصنع من الصور: استخدم PNG أو JPEG',
  'This SVG has no shapes to print': 'لا أشكال للطباعة في ملف SVG هذا',
  'This SVG is too detailed: simplify it and upload it again':
    'ملف SVG هذا كثير التفاصيل: بسّطه وارفعه من جديد',
  'Sign in again, then send the file.': 'سجّل الدخول من جديد، ثم أرسل الملف.',
  'Busy receiving other files. Try again in a moment.':
    'نستقبل ملفات أخرى الآن. حاول بعد قليل.',
  'Files can be up to {0} MB. For bigger ones, send us a link on WhatsApp.':
    'حجم الملف حتى {0} ميغابايت. للأكبر أرسل لنا رابطًا على واتساب.',
  'You have sent {0} MB of files today. Try again tomorrow, or send us a link on WhatsApp.':
    'أرسلت اليوم {0} ميغابايت من الملفات. حاول غدًا أو أرسل لنا رابطًا على واتساب.',
  'Upload the file again, then send it': 'ارفع الملف من جديد ثم أرسله',
  'That file is no longer here (files not sent within a day are removed): upload it again':
    'لم يعد الملف موجودًا (نحذف ما لا يُرسل خلال يوم): ارفعه من جديد',
  'A file was not uploaded here; upload it again':
    'هناك ملف لم يُرفع هنا؛ ارفعه من جديد',

  // Designs
  'Type the text': 'اكتب النص',
  'Type both names': 'اكتب الاسمين',
  'At most {0} characters in each name': '{0} حرفًا على الأكثر لكل اسم',
  'At most {0} characters': '{0} حرفًا على الأكثر',
  'Use Arabic or English letters, not both in one text':
    'استخدم أحرفًا عربية أو إنكليزية، لا الاثنين معًا',
  'Up to {0} initials, no spaces': 'حتى {0} أحرف، بلا مسافات',
  'The line under the name: up to {0} characters':
    'السطر تحت الاسم: حتى {0} حرفًا',
  'The line under the name: use letters, numbers, spaces and . , : / - only':
    'السطر تحت الاسم: أحرف وأرقام ومسافات و . , : / - فقط',
  'The line under the name: Arabic or English letters, not both':
    'السطر تحت الاسم: أحرف عربية أو إنكليزية، لا الاثنان معًا',
  'At most {0} things on one piece': '{0} عنصرًا على الأكثر على القطعة',
  'Sizes from {0} to {1} mm': 'القياسات من {0} إلى {1} مم',
  'Keep everything on the piece': 'أبقِ كل شيء داخل القطعة',
  'Type the text, or remove the empty line': 'اكتب النص أو احذف السطر الفارغ',
  'Up to {0} characters in a line': 'حتى {0} حرفًا في السطر',
  'Use letters, numbers, spaces and . , : / - only':
    'أحرف وأرقام ومسافات و . , : / - فقط',
  'Arabic or English letters in a line, not both':
    'أحرف عربية أو إنكليزية في السطر، لا الاثنان معًا',
  'Choose a decoration': 'اختر زينة',
  'Choose a logo': 'اختر شعارًا',
  'That is a lot of lines: erase some, or draw longer ones':
    'خطوط كثيرة: امحُ بعضها أو ارسم خطوطًا أطول',
  'A line can’t be read: erase it and draw it again':
    'هناك خط لا يمكن قراءته: امحه وارسمه من جديد',
  'Part of the drawing is off the faces with the writing: erase it':
    'جزء من الرسم خارج أسطح الكتابة: امحه',
  'The drawing is full: erase something to draw more':
    'اكتمل الرسم: امحُ شيئًا لترسم المزيد',
  'Type one letter': 'اكتب حرفًا واحدًا',
  'This font has no {0}: choose another font':
    'هذا الخط لا يحتوي على {0}: اختر خطًا آخر',
  'Curved initials take up to 3 letters': 'الأحرف المنحنية حتى 3 أحرف',
  'This product changed: reload the page': 'تغيّر هذا المنتج: أعد تحميل الصفحة',
  '{0}: choose one of the fonts offered': '{0}: اختر أحد الخطوط المعروضة',
  '{0}: choose one of the colours offered': '{0}: اختر أحد الألوان المعروضة',
  '{0}: add your logo again': '{0}: أضف شعارك من جديد',
  "{0}: choose a colour for each of the logo's colours":
    '{0}: اختر لونًا لكل لون في الشعار',
  'Choose a colour for each part of your logo': 'اختر لونًا لكل جزء من شعارك',
  'Choose the colours of your panel': 'اختر ألوان لوحك',
  'Choose a picture first': 'اختر صورة أولًا',
  'Make your panel again': 'اصنع لوحك من جديد',
  'Bring your logo again': 'أضف شعارك من جديد',
  'Place the panel on the model again': 'ضع اللوح على المجسّم من جديد',
  'This panel can’t be made right now: its filament is missing':
    'لا يمكن صنع هذا اللوح الآن: لونه غير متوفّر',
  'This light box isn’t made that way; choose another':
    'هذه اللوحة لا تُصنع بهذه الطريقة؛ اختر غيرها',
  'The light panel is incomplete': 'اللوح المضيء غير مكتمل',
  'This is not a light panel': 'هذا ليس لوحًا مضيئًا',

  // Cart and orders
  Items: 'القطع',
  'Bulk discount': 'خصم الكمية',
  'Rush fee ({0}%)': 'أجرة الاستعجال ({0}%)',
  'This offer ended': 'انتهى هذا العرض',
  'This offer has not started yet': 'لم يبدأ هذا العرض بعد',
  'Your cart changed meanwhile (another tab?). Check it and order again.':
    'تغيّرت سلّتك في هذه الأثناء (صفحة أخرى مفتوحة؟). راجعها واطلب من جديد.',
  'This item is not in your cart': 'هذه القطعة ليست في سلّتك',
  'This product is not available': 'هذا المنتج غير متوفّر',
  'Product not found': 'المنتج غير موجود',
  'This size is not available': 'هذا القياس غير متوفّر',
  'One of these options is not available': 'أحد هذه الخيارات غير متوفّر',
  'Choose a size from the list': 'اختر قياسًا من القائمة',
  'That material is not available': 'هذه المادة غير متوفّرة',
  'This {0} is not available': '{0}: هذا الخيار غير متوفّر',
  'Choose a {0} from the list': '{0}: اختر من القائمة',
  'Choose a {0}': 'اختر: {0}',
  'Choose the {0}': 'اختر: {0}',
  'Type the {0}': 'اكتب: {0}',
  '{0}: remove it from your cart': '{0}: احذفها من سلّتك',
  '{0} is no longer offered': '{0} لم يعد متوفّرًا',
  'This checkout was already used': 'استُخدم هذا الطلب من قبل',
  'The cart is unavailable right now': 'السلة غير متاحة الآن',
  'Checkout is unavailable right now': 'إتمام الطلب غير متاح الآن',
  'Someone else just changed this order. Reload and try again.':
    'تغيّر هذا الطلب للتو. أعد تحميل الصفحة وحاول من جديد.',
  'This order is already being prepared. Message us on WhatsApp to change it.':
    'بدأنا بتحضير هذا الطلب. راسلنا على واتساب لتغييره.',
  'Order not found': 'الطلب غير موجود',
  'Request not found': 'الطلب غير موجود',
  'No such offer': 'العرض غير موجود',
  'All the free pieces were claimed': 'انتهت القطع المجانية',
  'You already claimed this free piece': 'سبق أن حصلت على هذه القطعة المجانية',
  'This offer is not for this piece': 'هذا العرض ليس لهذه القطعة',
  'The studio updated this quote. Check the new price, then accept again.':
    'عدّلنا هذا السعر. راجع السعر الجديد ثم وافق من جديد.',
  'This quote has expired. Ask us on WhatsApp for a new one.':
    'انتهت صلاحية هذا السعر. اطلب منا سعرًا جديدًا على واتساب.',
  'This request has no quote to accept': 'لا سعر في هذا الطلب للموافقة عليه',
  'Only a quote can be declined': 'يمكن رفض السعر فقط',
  'Once quoted, decline the quote instead': 'بعد وصول السعر، ارفض السعر نفسه',
  'This quotation has expired; ask the studio for a new date':
    'انتهت صلاحية عرض السعر؛ اطلب منا تاريخًا جديدًا',
  'This quotation can no longer be declined': 'لم يعد ممكنًا رفض عرض السعر هذا',
  'This quotation was cancelled': 'أُلغي عرض السعر هذا',
  'You already declined this quotation': 'سبق أن رفضت عرض السعر هذا',
  'This link is not valid any more. Ask the studio to send the quotation again.':
    'لم يعد هذا الرابط صالحًا. اطلب منا إرسال عرض السعر من جديد.',
  'The studio changed this quotation since you opened it. Check the new version, then accept it.':
    'عدّلنا عرض السعر منذ فتحته. راجع النسخة الجديدة ثم وافق عليها.',
  'This quotation was sent to {0}: sign in with that address to accept it':
    'أُرسل عرض السعر هذا إلى {0}: سجّل الدخول بهذا العنوان للموافقة عليه',
  'To accept, you will sign in or create a free account with {0}; you come straight back here.':
    'للموافقة، سجّل الدخول أو أنشئ حسابًا مجانيًا بالعنوان {0}، وستعود إلى هنا مباشرة.',

  // Accounts
  'Please sign in again': 'سجّل الدخول من جديد',
  'Google sign-in failed': 'تعذّر الدخول بحساب Google',
  'Google sign-in is not configured': 'الدخول بحساب Google غير متاح',
  'Your Google account has no verified email address':
    'لا يوجد بريد مؤكَّد في حساب Google هذا',
  'This email is linked to a different Google account':
    'هذا البريد مرتبط بحساب Google آخر',
  'An account with this email already exists. Sign in instead.':
    'هناك حساب بهذا البريد. سجّل الدخول.',
  'Email or password is incorrect': 'البريد أو كلمة السر غير صحيحة',
  'Too many wrong passwords for this account. Try again in an hour, or continue with Google.':
    'محاولات كثيرة بكلمة سر خاطئة. حاول بعد ساعة أو تابع بحساب Google.',
  'This account signs in with Google. To add a password, use "Forgot your password?".':
    'هذا الحساب يدخل عبر Google. لإضافة كلمة سر استخدم «نسيت كلمة السر؟».',
  'This customer account is switched off': 'هذا الحساب موقوف',
  'This page has expired. Sign in again to get a new code.':
    'انتهت صلاحية الصفحة. سجّل الدخول من جديد لتحصل على رمز جديد.',
  'This link has expired or was already used. Ask for a new one.':
    'انتهت صلاحية الرابط أو استُخدم من قبل. اطلب رابطًا جديدًا.',
};
